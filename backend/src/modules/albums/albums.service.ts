import { createHash, createHmac, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Response } from 'express';
import { claimCommand, commandKey, digest } from '../../mysql/commands';
import {
  integer,
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { authenticate, lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
import { enqueueServiceEmail } from '../notifications/email.service';
import { createPaymentRequest } from '../payments/payments.service';
import { albumDto, driveFolderUrl } from './albums.dto';
import {
  type AlbumAccess,
  type AlbumService,
  albumEvent,
  countSelectedAvailablePhotos,
  deleteUnavailableAlbumPhotos,
  ensureAlbum,
  externalAlbumPhotoId,
  externalOrderId,
  findActiveOrderCrew,
  findAlbumByOrderId,
  findAlbumFolders,
  findAlbumFoldersByOrder,
  findAlbumPhotoByDriveId,
  findAlbumPhotoByDriveIdAvailable,
  findAlbumPhotoByIdAndAlbum,
  findCommandReceiptFingerprint,
  findExtraAndRefundPaidTotal,
  findLatestSelectionRound,
  findNextSelectionRoundNo,
  findOrderForAlbumAccess,
  findOrderForSharedAccess,
  findPaidRevisionRequestForStart,
  findRevisionItems,
  findRevisionRequestByIdAndOrder,
  findRevisionRequestsByOrder,
  findSelectedDraftPhotosForExport,
  findSelectedPhotosForFinalize,
  findSelectionExportNamesByRound,
  findSelectionNamesByRound,
  findSelectionRoundByNumber,
  findSharedAlbumRow,
  findStagedAlbumPhotos,
  findVisibleAlbumPhotos,
  hasAvailableDraftPhoto,
  hasOpenPaidRevisions,
  hasPaidBalancePaymentRequest,
  hasUnresolvedRevisionItems,
  incrementAlbumVersion,
  insertAlbumPhoto,
  insertAlbumSelection,
  insertRevisionItem,
  insertRevisionRequest,
  insertSelectionRound,
  markAlbumPhotosUnavailable,
  replaceAlbumFolders,
  resolveAlbumPhotoId,
  resolveOrderIdForAlbum,
  resolveProcessingPaidRevisions,
  resolveRevision,
  updateAlbumById,
  updateAlbumPhoto,
  updateConceptOrderFields,
  updateRevisionItemResolved,
  updateRevisionRequest,
  voidPendingExtraPaymentRequests,
} from './albums.repository';
import {
  deliveryFile,
  type DriveImage,
  driveMetadata,
  listDriveFolders,
  readDriveImage,
  sendDeliveryPhoto,
} from './albumTransport';
import {
  externalUploadedDeliveryFileId,
  findActiveUploadedFileForOrder,
  findDeliveryItemsByOrderAndVersion,
  hasDeliveryItemForAlbumPhoto,
  insertDelivery,
  insertDeliveryItem,
  isAlbumPhotoInDeliveryVersion,
  isUploadedFileInDeliveryVersion,
  markDeliveryAccepted,
  publishedVersions,
  resolveUploadedDeliveryFileId,
} from './deliveries.repository';
import { preflightDeliveryPhotos, publishLocalDelivery } from './deliveries.service';

/** Tạo chuỗi hash SHA-256 (hex) từ chuỗi đầu vào. */
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
type Source = Awaited<ReturnType<typeof listDriveFolders>>;

/** Kiểm tra người dùng hiện tại có vai trò quản trị viên hay không. */
export const isAdmin = (user: SqlActor) => user.roles.some((r) => r === 1);

/** Kiểm tra quyền staff/owner và trạng thái mở album của đơn hàng (ném 404 nếu không hợp lệ). */
export async function albumAccess(
  unit: SqlUnit,
  service: AlbumService,
  id: string,
  user: SqlActor,
  write = false,
): Promise<AlbumAccess> {
  const orderId = await resolveOrderIdForAlbum(unit, service, id);
  const order = await findOrderForAlbumAccess(unit, service, orderId, write);
  if (!order) throw new SqlProblem(404, 'Không tìm thấy hồ sơ bàn giao.');
  const crew = await findActiveOrderCrew(unit, orderId, user.sqlId);
  const staff = isAdmin(user) || (user.roles.includes(3) && !!crew);
  const owner = user.roles.includes(6) && String(order.client_id) === user.sqlId;
  if (!staff && !owner) throw new SqlProblem(404, 'Không tìm thấy hồ sơ bàn giao.');
  const paid = await hasPaidBalancePaymentRequest(unit, orderId);
  const open =
    service === 'yearbook'
      ? order.intake_status === 'approved' && order.lifecycle !== 'cancelled'
      : ['shot', 'completed'].includes(order.status) && paid;
  if (service === 'concept' && !staff && !open) throw new SqlProblem(404, 'Album chưa mở.');
  return { orderId, order, staff, owner, open, paid };
}

const staffOperations = [
  'configure',
  'sync',
  'delivery-sync',
  'cover',
  'publish',
  'close',
  'reopen',
  'start',
  'deliver',
  'resolve',
  'quote',
  'share',
  'revoke',
  'download-policy',
];
const conceptOperations = [
  ...staffOperations.filter((op) => !['configure', 'close'].includes(op)),
  'photo',
  'finalize',
  'feedback',
  'request-extra',
  'accept-quote',
  'decline-quote',
  'accept',
];

/** Xác thực publicId, token hash và hạn chia sẻ của album công khai (ném 404 nếu không khả dụng). */
async function sharedAccess(
  unit: SqlUnit,
  service: AlbumService,
  publicId: string,
  token: string,
  _user?: SqlActor,
  write = false,
) {
  if (!/^[\w-]{24,64}$/.test(publicId) || !/^[\w-]{43}$/.test(token))
    throw new SqlProblem(404, 'Link album không còn khả dụng.');
  const a = await findSharedAlbumRow(unit, publicId, hash(token), service, write);
  if (!a || (a.share_expires_at && +new Date(a.share_expires_at) <= Date.now()))
    throw new SqlProblem(404, 'Link album không còn khả dụng.');
  const order = await findOrderForSharedAccess(unit, service, a.order_id);
  const paid = await hasPaidBalancePaymentRequest(unit, a.order_id);
  const open =
    order &&
    (service === 'yearbook'
      ? order.intake_status === 'approved' && order.lifecycle !== 'cancelled'
      : ['shot', 'completed'].includes(order.status) && paid);
  if (!open) throw new SqlProblem(404, 'Link album không còn khả dụng.');
  return {
    a,
    access: {
      orderId: String(a.order_id),
      order: order!,
      staff: false,
      owner: false,
      open: true,
      paid,
    } as AlbumAccess,
  };
}

export interface SyncSaveProgress {
  photosDone: number;
  photosTotal: number;
}

/** Đồng bộ ảnh và thư mục từ Drive vào album_photos theo version (chặn ghi đè ảnh concept đang chọn nếu đổi checksum). */
async function syncPhotos(
  unit: SqlUnit,
  a: Record<string, any>,
  source: Source,
  version: number,
  service: AlbumService,
  onProgress?: (progress: SyncSaveProgress) => void,
) {
  if (
    version === 0 &&
    ((service === 'yearbook' && a.status === 'closed') ||
      (service === 'concept' && !['draft', 'selecting'].includes(a.status)))
  )
    throw new SqlProblem(409, 'Mở lại lựa chọn trước khi cập nhật ảnh.');
  if (version === 0 && a.status !== 'draft') {
    const existingFolders = await findAlbumFolders(unit, a.id);
    const folderKey = (id: string, resourceKey?: string | null) => `${id}:${resourceKey || ''}`;
    const currentSet = existingFolders
      .map((f) => folderKey(String(f.drive_folder_id), f.resource_key))
      .sort();
    const nextSet = source.folders.map((f) => folderKey(f.id, f.resourceKey)).sort();
    if (
      currentSet.length !== nextSet.length ||
      currentSet.some((value, index) => value !== nextSet[index])
    )
      throw new SqlProblem(409, 'Chỉ được đổi nguồn ảnh khi album chưa xuất bản.');
  }
  await markAlbumPhotosUnavailable(unit, a.id, version);
  const photosTotal = source.images.length;
  onProgress?.({ photosDone: 0, photosTotal });
  for (const [position, image] of source.images.entries()) {
    const p = await findAlbumPhotoByDriveId(unit, a.id, version, image.id);
    const old = p && readJson<Record<string, any>>(p.drive_metadata, {});
    if (
      service === 'concept' &&
      version === 0 &&
      p?.selected &&
      (old!.checksum || old!.version) !== (image.checksum || image.version)
    )
      throw new SqlProblem(
        409,
        'Ảnh đang chọn đã đổi nội dung; giữ nguyên nguồn hoặc mở album mới.',
      );
    if (p)
      await updateAlbumPhoto(unit, p.id, {
        drive_metadata: json(image),
        available: true,
        position,
        updated_at: new Date(),
      });
    else
      await insertAlbumPhoto(unit, {
        album_id: a.id,
        version,
        drive_id: image.id,
        drive_metadata: json(image),
        position,
        available: true,
        selected: false,
        note: '',
        created_at: new Date(),
        updated_at: new Date(),
      });
    onProgress?.({ photosDone: position + 1, photosTotal });
  }
  await deleteUnavailableAlbumPhotos(unit, a.id, version);
  if (version === 0) {
    await replaceAlbumFolders(unit, a.id, source.folders);
    if (!source.images.some((p) => p.id === a.cover_drive_id))
      a.cover_drive_id = source.images[0]?.id || null;
  }
  a.skipped = json(source.skipped);
}

/** Finalize danh sách ảnh đã chọn, lưu round snapshot, tính phí chọn thêm và cập nhật trạng thái album/payment. */
async function finalize(
  unit: SqlUnit,
  a: Record<string, any>,
  access: AlbumAccess,
  service: AlbumService,
  b: any,
) {
  if (
    a.status !== (service === 'yearbook' ? 'open' : 'selecting') ||
    (service === 'yearbook' && access.order.lifecycle !== 'editing')
  )
    throw new SqlProblem(409, 'Lựa chọn đã khóa.');
  if (service === 'concept' && b.accepted !== true)
    throw new SqlProblem(409, 'Đồng ý phí phát sinh trước khi chốt.');
  const photos = await findSelectedPhotosForFinalize(unit, a.id);
  if (!photos.length || photos.some((p) => !p.available))
    throw new SqlProblem(409, 'Chọn ít nhất một ảnh còn khả dụng trước khi chốt.');
  if (service === 'yearbook' && a.selection_limit && photos.length > a.selection_limit)
    throw new SqlProblem(409, 'Danh sách vượt giới hạn chọn ảnh.');
  const snapshot = readJson<Record<string, any>>(access.order.snapshot, {});
  const extra =
    service === 'concept'
      ? Math.max(0, photos.length - Number(snapshot.retouchQuota || 0)) *
        Number(snapshot.extraPhotoPrice || 0)
      : 0;
  if (!Number.isSafeInteger(extra) || extra < 0)
    throw new SqlProblem(409, 'Thông tin phí trong hợp đồng không hợp lệ.');
  const round = await findNextSelectionRoundNo(unit, a.id);
  const now = new Date();
  const roundId = await insertSelectionRound(unit, {
    album_id: a.id,
    round_no: round,
    extra_amount: extra,
    finalized_at: now,
    snapshot: json({ count: photos.length }),
  });
  for (const [position, p] of photos.entries()) {
    const drive = readJson<Record<string, any>>(p.drive_metadata, {});
    await insertAlbumSelection(unit, {
      round_id: roundId,
      photo_id: p.id,
      drive_id_snapshot: p.drive_id,
      name_snapshot: drive.name,
      note: p.note,
      checksum_snapshot: drive.checksum || drive.version,
      position,
    });
  }
  a.selection_round = round;
  a.extra_amount = extra;
  a.finalized_at = now;
  const history = readJson<any[]>(a.selection_history, []);
  history.push({ at: now, round, count: photos.length });
  a.selection_history = json(history);
  if (service === 'yearbook') {
    a.status = 'closed';
    return;
  }
  await voidPendingExtraPaymentRequests(unit, access.orderId);
  const paid = await findExtraAndRefundPaidTotal(unit, access.orderId);
  if (extra > paid) {
    await createPaymentRequest(unit, {
      orderId: access.orderId,
      kind: 'extra',
      amount: extra - paid,
      expiresAt: new Date(Date.now() + 7 * 86400000),
    });
    a.status = 'awaiting_extra';
  } else {
    a.status = 'queued';
    await updateConceptOrderFields(unit, access.orderId, {
      refund_due: Math.max(0, paid - extra),
    });
  }
}

/** Tạo bản bàn giao (deliveries) từ nguồn Google Drive, kiểm tra số lượng 1–500 ảnh và khớp tên ảnh đã finalize nếu cần. */
export async function publishDriveDelivery(
  unit: SqlUnit,
  orderId: string,
  albumVersion: unknown,
  version: number,
  userId: string,
  requireNames = false,
  source?: Source,
) {
  const a = await findAlbumByOrderId(unit, orderId);
  if (
    !a ||
    (a.service_type === 'yearbook' && a.status === 'draft') ||
    (albumVersion !== undefined && a.version !== albumVersion)
  )
    throw new SqlProblem(409, 'Album thay đổi hoặc chưa xuất bản. Tải lại trước khi giao ảnh.');
  const staged = source
    ? source.images.map((p, position) => ({ drive_id: p.id, drive_metadata: p, position }))
    : await findStagedAlbumPhotos(unit, a.id);
  if (!staged.length || staged.length > 500)
    throw new SqlProblem(400, 'Bản bàn giao cần từ 1 đến 500 ảnh.');
  if (requireNames) {
    const round = await findLatestSelectionRound(unit, a.id);
    const chosen = round ? await findSelectionNamesByRound(unit, round.id) : [];
    const stem = (v: string) => v.replace(/\.[^.]+$/, '').toLowerCase();
    const names = staged.map((p) => stem(readJson<Record<string, any>>(p.drive_metadata, {}).name));
    if (
      (source && !chosen.length) ||
      (chosen.length &&
        (names.length !== chosen.length ||
          new Set(names).size !== names.length ||
          chosen.some((p) => !names.includes(stem(p.name_snapshot)))))
    )
      throw new SqlProblem(
        409,
        'Ảnh retouch cần đủ danh sách đã chốt và giữ tên file gốc (có thể đổi đuôi).',
      );
  }
  const deliveryId = await insertDelivery(unit, orderId, version, 'drive', userId);
  const ids = [];
  for (const [position, p] of staged.entries()) {
    const id = await insertAlbumPhoto(unit, {
      album_id: a.id,
      version,
      drive_id: p.drive_id,
      drive_metadata: json(readJson(p.drive_metadata, {})),
      position,
      available: true,
      selected: false,
      note: '',
      created_at: new Date(),
      updated_at: new Date(),
    });
    await insertDeliveryItem(unit, {
      delivery_id: deliveryId,
      album_photo_id: id,
      uploaded_file_id: null,
      position,
    });
    ids.push(id);
  }
  if (a.service_type === 'yearbook') await incrementAlbumVersion(unit, a.id, a.version);
  return ids;
}

/** Kiểm tra album version và metadata thực tế trên Google Drive của các ảnh staged trước khi bàn giao. */
export async function preflightDriveDelivery(orderId: string, expectedVersion: unknown) {
  const photos = await readSql(async (unit) => {
    const a = await findAlbumByOrderId(unit, orderId);
    if (!a || a.version !== expectedVersion)
      throw new SqlProblem(409, 'Album đã thay đổi. Tải lại trước khi giao ảnh.');
    return findStagedAlbumPhotos(unit, a.id);
  });
  if (!photos.length || photos.length > 500)
    throw new SqlProblem(400, 'Bản bàn giao cần từ 1 đến 500 ảnh.');
  for (const p of photos) {
    const image = readJson<DriveImage>(p.drive_metadata, {} as DriveImage);
    const meta = await driveMetadata(image.id, image.resourceKey);
    if (
      meta.trashed ||
      meta.capabilities?.canDownload === false ||
      meta.mimeType !== image.mimeType ||
      (image.checksum ? meta.md5Checksum !== image.checksum : meta.version !== image.version)
    )
      throw new SqlProblem(
        409,
        'Ảnh nguồn đã thay đổi hoặc không tải được. Lấy lại ảnh đã chỉnh trước khi giao.',
      );
  }
}

/** Xử lý các thao tác revision concept: feedback, request-extra, resolve, quote, accept-quote và decline-quote. */
async function conceptRevision(
  unit: SqlUnit,
  a: Record<string, any>,
  access: AlbumAccess,
  user: SqlActor,
  op: string,
  b: any,
) {
  if (op === 'feedback' || op === 'request-extra') {
    if (!['delivered', 'completed'].includes(a.status) || b.deliveryVersion !== a.delivery_version)
      throw new SqlProblem(409, 'Chỉ phản hồi bản bàn giao mới nhất.');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 500)
      throw new SqlProblem(400, 'Cần ít nhất một góp ý.');
    const existing = await findRevisionRequestsByOrder(unit, access.orderId);
    const free = existing.filter((r) => r.kind === 'free');
    if (op === 'feedback' && (a.status !== 'delivered' || free.length >= 2))
      throw new SqlProblem(409, 'Đã hết vòng miễn phí; gửi yêu cầu có phí.');
    if (op === 'request-extra' && free.length < 2 && a.status !== 'completed')
      throw new SqlProblem(409, 'Bạn vẫn còn vòng feedback miễn phí.');
    if (
      op === 'request-extra' &&
      existing.some((r) => r.kind === 'paid' && !['resolved', 'declined'].includes(r.status))
    )
      throw new SqlProblem(409, 'Đang có yêu cầu phát sinh chưa xong.');
    const revision = await insertRevisionRequest(unit, {
      order_id: access.orderId,
      delivery_version: a.delivery_version,
      kind: op === 'feedback' ? 'free' : 'paid',
      round_no: op === 'feedback' ? free.length + 1 : null,
      status: 'requested',
      requested_by: user.sqlId,
      requested_at: new Date(),
    });
    const seen = new Set<string>();
    for (const [position, item] of b.items.entries()) {
      let photo: string | null = null,
        upload: string | null = null;
      const general = !item.photoId || item.photoId === 'general';
      if (!general) {
        try {
          const id = await resolveAlbumPhotoId(unit, item.photoId);
          if (
            await isAlbumPhotoInDeliveryVersion(unit, id, a.id, access.orderId, a.delivery_version)
          )
            photo = id;
        } catch (e) {
          if (!(e instanceof SqlProblem) || e.status !== 404) throw e;
        }
        if (!photo) {
          const id = await resolveUploadedDeliveryFileId(unit, item.photoId);
          if (await isUploadedFileInDeliveryVersion(unit, id, access.orderId, a.delivery_version))
            upload = id;
        }
        if (!photo && !upload) throw new SqlProblem(400, 'Ảnh góp ý không đúng phiên bản.');
      }
      const key = general ? 'general' : `${photo ? 'drive' : 'local'}:${photo || upload}`;
      if (seen.has(key)) throw new SqlProblem(400, 'Ảnh góp ý bị trùng.');
      seen.add(key);
      await insertRevisionItem(unit, {
        revision_id: revision,
        album_photo_id: photo,
        uploaded_file_id: upload,
        is_general: general,
        note: text(item.note, 2000),
        resolved: false,
        position,
      });
    }
    if (op === 'feedback') a.status = 'revising';
    return;
  }
  const requestId = await resolveRevision(unit, b.requestId || b.roundId, access.orderId);
  const request = await findRevisionRequestByIdAndOrder(unit, requestId, access.orderId);
  if (!request) throw new SqlProblem(409, 'Không tìm thấy yêu cầu chỉnh sửa.');
  if (op === 'resolve') {
    if (
      request.delivery_version !== a.delivery_version ||
      !['revising', 'retouching'].includes(a.status)
    )
      throw new SqlProblem(409, 'Góp ý không còn được xử lý.');
    const items = await findRevisionItems(unit, requestId);
    let selected;
    for (const item of items) {
      const id = item.is_general
        ? 'general'
        : item.album_photo_id
          ? await externalAlbumPhotoId(unit, item.album_photo_id)
          : await externalUploadedDeliveryFileId(unit, item.uploaded_file_id);
      if (id === b.photoId) selected = item;
    }
    if (!selected) throw new SqlProblem(409, 'Không tìm thấy góp ý.');
    await updateRevisionItemResolved(unit, selected.id, b.resolved === true);
    return;
  }
  if (request.kind !== 'paid') throw new SqlProblem(409, 'Yêu cầu không phải chỉnh sửa có phí.');
  if (op === 'quote') {
    if (!isAdmin(user)) throw new SqlProblem(403, 'Chỉ admin được báo phí.');
    if (!['requested', 'quoted'].includes(request.status))
      throw new SqlProblem(409, 'Không thể báo giá yêu cầu này.');
    await updateRevisionRequest(unit, requestId, {
      status: 'quoted',
      amount: integer(b.amount, 'Giá chỉnh sửa', 1, 100000000),
      terms: text(b.terms, 2000),
    });
  } else if (op === 'accept-quote') {
    if (request.status !== 'quoted' || b.accepted !== true || b.amount !== Number(request.amount))
      throw new SqlProblem(409, 'Đồng ý báo giá hiện tại.');
    const payment = await createPaymentRequest(unit, {
      orderId: access.orderId,
      kind: 'revision',
      amount: Number(request.amount),
      expiresAt: new Date(Date.now() + 7 * 86400000),
    });
    await updateRevisionRequest(unit, requestId, {
      payment_request_id: payment.id,
      status: 'awaiting_payment',
      accepted_at: new Date(),
    });
    if (access.order.status === 'completed')
      await updateConceptOrderFields(unit, access.orderId, { status: 'shot' });
  } else if (op === 'decline-quote') {
    if (!['requested', 'quoted'].includes(request.status))
      throw new SqlProblem(409, 'Không thể hủy yêu cầu này.');
    await updateRevisionRequest(unit, requestId, { status: 'declined' });
  }
}

/** Thực thi các command trên album có idempotency (command_receipts), optimistic locking (expectedVersion) và transaction. */
export async function executeAlbumCommand(
  service: AlbumService,
  id: string,
  user: SqlActor,
  operation: string,
  b: any,
  key: string,
  suppliedSource?: Source,
  beforeCommit?: (unit: SqlUnit) => Promise<void>,
  shared?: { publicId: string; token: string },
  onProgress?: (progress: SyncSaveProgress) => void,
) {
  commandKey(key);
  if (
    !(
      service === 'concept'
        ? conceptOperations
        : [
            'configure',
            'sync',
            'delivery-sync',
            'publish',
            'close',
            'reopen',
            'share',
            'revoke',
            'cover',
            'photo',
            'finalize',
          ]
    ).includes(operation)
  )
    throw new SqlProblem(404, 'Không tìm thấy thao tác album.');
  const initial = await readSql((unit) =>
    shared
      ? sharedAccess(unit, service, shared.publicId, shared.token, user).then((v) => v.access)
      : albumAccess(unit, service, id, user),
  );
  const externalOrder = await readSql((unit) => externalOrderId(unit, initial.orderId));
  const dedupeKey =
    service === 'yearbook'
      ? `${externalOrder}:${shared ? hash(shared.token) : user._id}:${key}`
      : `${externalOrder}:${key}`;
  const fingerprint =
    service === 'yearbook'
      ? hash(JSON.stringify([operation, b]))
      : digest({ actor: String(user._id), operation, ...b });
  const previous = await readSql((unit) =>
    findCommandReceiptFingerprint(unit, service + '_album', dedupeKey),
  );
  let source = suppliedSource;
  const needsSource =
    ['configure', 'sync', 'delivery-sync'].includes(operation) ||
    (service === 'concept' &&
      operation === 'deliver' &&
      !Array.isArray(b.deliveryPhotoIds) &&
      !b.driveAlbum);
  if (!previous && needsSource) {
    if (!initial.staff) throw new SqlProblem(403, 'Chỉ ekip phụ trách được thao tác.');
    if (!source) {
      let folders = b.folders;
      if (operation === 'sync' && !folders)
        folders = await readSql(async (unit) =>
          (await findAlbumFoldersByOrder(unit, initial.orderId)).map(driveFolderUrl),
        );
      source = await listDriveFolders(folders);
    }
    if (service === 'concept' && (!source.images.length || source.images.length > 500))
      throw new SqlProblem(400, 'Mỗi bộ ảnh cần từ 1 đến 500 ảnh.');
  }
  if (!previous && operation === 'deliver' && Array.isArray(b.deliveryPhotoIds))
    await preflightDeliveryPhotos(initial.orderId, b.deliveryPhotoIds);
  if (!previous && operation === 'deliver' && b.driveAlbum === true)
    await preflightDriveDelivery(initial.orderId, b.expectedVersion);
  let token: string | undefined;
  if (operation === 'share') {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16)
      throw new SqlProblem(503, 'Chưa cấu hình bí mật server.');
    token = createHmac('sha256', process.env.JWT_SECRET)
      .update(
        service === 'yearbook'
          ? JSON.stringify(['album-share', id, String(user._id), key])
          : `concept-share:${id}:${user._id}:${key}`,
      )
      .digest('base64url');
  }
  return transaction(async (unit) => {
    const fresh = await lockActor(unit, user);
    const found = shared
      ? await sharedAccess(unit, service, shared.publicId, shared.token, fresh, true)
      : null;
    const access = found?.access || (await albumAccess(unit, service, id, fresh, true));
    let a: Record<string, any> | null =
      found?.a || (await findAlbumByOrderId(unit, access.orderId, true));
    if (!a) {
      if (
        !access.staff ||
        (service === 'yearbook'
          ? !['configure', 'delivery-sync'].includes(operation)
          : !(
              (operation === 'sync' ||
                (operation === 'deliver' && Array.isArray(b.deliveryPhotoIds))) &&
              b.expectedVersion === 0
            ))
      )
        throw new SqlProblem(404, 'Đồng bộ ảnh để tạo album.');
      const defaultTitle =
        service === 'yearbook'
          ? access.order.class_name ||
            readJson<Record<string, any>>(access.order.package_snapshot, {}).name ||
            'Album bàn giao'
          : readJson<Record<string, any>>(access.order.snapshot, {}).name || 'Album';
      a = await ensureAlbum(unit, service, access.orderId, defaultTitle);
    }
    await beforeCommit?.(unit);
    if (
      !(await claimCommand(unit, {
        scope: service + '_album',
        dedupeKey,
        fingerprint,
        actorId: user.sqlId,
        orderId: access.orderId,
        action: operation,
      }))
    )
      return {
        ...(await albumDto(unit, a, access, !!shared)),
        ...(token && a.token_hash === hash(token) ? { token } : {}),
      };
    if (b.expectedVersion !== a.version)
      throw new SqlProblem(
        409,
        'Album đã thay đổi. Tải lại trước khi lưu; nội dung đang viết được giữ nguyên.',
      );
    if (shared && (service !== 'yearbook' || !['photo', 'finalize'].includes(operation)))
      throw new SqlProblem(403, 'Link album chỉ cho phép thao tác được chia sẻ.');
    if (staffOperations.includes(operation)) {
      if (!access.staff) throw new SqlProblem(403, 'Chỉ ekip phụ trách được thao tác.');
    } else if (!shared && (!access.owner || !access.open))
      throw new SqlProblem(403, 'Chỉ chủ đơn đã đủ điều kiện được thao tác.');
    if (service === 'concept' && !['shot', 'completed'].includes(access.order.status))
      throw new SqlProblem(409, 'Buổi chụp chưa hoàn tất.');
    if (service === 'yearbook' && staffOperations.includes(operation) && !access.open)
      throw new SqlProblem(409, 'Đơn hiện không cho phép quản lý album.');
    if (
      service === 'yearbook' &&
      ['configure', 'sync', 'publish', 'reopen'].includes(operation) &&
      access.order.lifecycle !== 'editing'
    )
      throw new SqlProblem(409, 'Chỉ mở/cập nhật lựa chọn khi đơn đang hậu kỳ.');
    if (operation === 'configure') {
      a.title = text(b.title, 160);
      a.selection_limit = integer(b.limit, 'Giới hạn chọn', 0, 10000);
      if (a.status === 'closed') throw new SqlProblem(409, 'Mở lại lựa chọn trước khi sửa album.');
    }
    if (['configure', 'sync', 'delivery-sync'].includes(operation)) {
      if (
        service === 'yearbook' &&
        operation === 'delivery-sync' &&
        !['editing', 'revision_requested'].includes(access.order.lifecycle)
      )
        throw new SqlProblem(409, 'Chỉ chuẩn bị ảnh bàn giao khi đang hậu kỳ/cần chỉnh sửa.');
      if (service === 'yearbook' && operation === 'delivery-sync' && a.status === 'draft') {
        a.status = 'closed';
      }
      if (service === 'concept' && operation === 'sync') {
        a.title = text(b.title || a.title, 160);
        if (b.limit !== undefined) a.selection_limit = integer(b.limit, 'Giới hạn chọn', 0, 10000);
      }
      await syncPhotos(
        unit,
        a,
        source!,
        operation === 'delivery-sync' ? -1 : 0,
        service,
        onProgress,
      );
      const count = await countSelectedAvailablePhotos(unit, a.id);
      if (service === 'yearbook' && a.selection_limit && count > a.selection_limit)
        throw new SqlProblem(409, 'Số ảnh đã chọn vượt giới hạn album.');
    } else if (operation === 'publish' || operation === 'close' || operation === 'reopen') {
      if (operation === 'close') {
        if (a.status !== 'open') throw new SqlProblem(409, 'Album chưa mở chọn.');
        a.status = 'closed';
      } else {
        if (
          service === 'concept' &&
          (operation === 'publish'
            ? !access.open || a.status !== 'draft'
            : !isAdmin(fresh) ||
              !['queued', 'awaiting_extra'].includes(a.status) ||
              a.delivery_version > 0)
        )
          throw new SqlProblem(409, 'Chưa đủ điều kiện mở lựa chọn.');
        if (!(await hasAvailableDraftPhoto(unit, a.id)))
          throw new SqlProblem(400, 'Album cần có ảnh trước khi mở chọn.');
        a.status = service === 'yearbook' ? 'open' : 'selecting';
        a.finalized_at = null;
        if (service === 'concept' && operation === 'reopen')
          await voidPendingExtraPaymentRequests(unit, access.orderId);
      }
    } else if (operation === 'cover') {
      const cover = text(b.coverId, 200);
      if (!(await findAlbumPhotoByDriveIdAvailable(unit, a.id, cover)))
        throw new SqlProblem(400, 'Chọn ảnh bìa thuộc album.');
      a.cover_drive_id = cover;
    } else if (operation === 'photo') {
      const photoSqlId = await resolveAlbumPhotoId(unit, b.photoId);
      const p = await findAlbumPhotoByIdAndAlbum(unit, photoSqlId, a.id);
      if (!p || p.version < 0) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
      if (p.version === 0) {
        if (
          a.status !== (service === 'yearbook' ? 'open' : 'selecting') ||
          (service === 'yearbook' && access.order.lifecycle !== 'editing')
        )
          throw new SqlProblem(409, 'Lựa chọn đã khóa.');
        if (!p.available && b.selected !== false)
          throw new SqlProblem(409, 'Ảnh nguồn không còn khả dụng.');
        if (b.selected !== undefined) {
          if (typeof b.selected !== 'boolean') throw new SqlProblem(400, 'Lựa chọn không hợp lệ.');
          if (service === 'yearbook' && b.selected && !p.selected && a.selection_limit) {
            const count = await countSelectedAvailablePhotos(unit, a.id);
            if (count >= a.selection_limit)
              throw new SqlProblem(409, 'Đã chọn đủ số ảnh của album.');
          }
          p.selected = b.selected;
        }
      } else
        throw new SqlProblem(
          409,
          service === 'yearbook'
            ? 'Hãy gửi phản hồi chung cho toàn album tại trang bàn giao ảnh.'
            : 'Chỉ góp ý bản bàn giao mới nhất đang chờ nghiệm thu.',
        );
      await updateAlbumPhoto(unit, photoSqlId, {
        selected: p.selected,
        note: b.note === undefined ? p.note : text(b.note, 2000, false),
        updated_at: new Date(),
      });
    } else if (operation === 'finalize') await finalize(unit, a, access, service, b);
    else if (operation === 'share') {
      if (service === 'concept' && (!isAdmin(fresh) || !access.open || a.status === 'draft'))
        throw new SqlProblem(403, 'Chưa thể chia sẻ.');
      a.token_hash = hash(token!);
      a.shared = true;
      if (service === 'yearbook' && a.status === 'draft' && Number(a.delivery_version || 0) > 0) {
        a.status = 'open';
      }
      if (service === 'concept') {
        a.public_id = randomBytes(16).toString('hex');
        a.share_expires_at = new Date(Date.now() + 7 * 86400000);
      }
    } else if (operation === 'revoke') {
      if (service === 'concept' && !isAdmin(fresh))
        throw new SqlProblem(403, 'Chỉ admin thu hồi link.');
      a.shared = false;
      a.token_hash = null;
      a.share_expires_at = null;
    } else if (operation === 'download-policy') {
      if (!isAdmin(fresh) || typeof b.allowed !== 'boolean')
        throw new SqlProblem(403, 'Chỉ admin cấu hình tải ảnh.');
      a.allow_download = b.allowed;
    } else if (operation === 'start') {
      let revision = null;
      if (b.requestId) {
        const reqId = await resolveRevision(unit, b.requestId, access.orderId);
        revision = await findPaidRevisionRequestForStart(unit, reqId, access.orderId);
      }
      if (revision) {
        await updateRevisionRequest(unit, revision.id, { status: 'processing' });
        a.status = 'revising';
        await updateConceptOrderFields(unit, access.orderId, { status: 'shot' });
      } else if (b.revision === true && a.status === 'delivered') a.status = 'revising';
      else if (a.status === 'queued') a.status = 'retouching';
      else if (a.status !== 'revising')
        throw new SqlProblem(409, 'Chưa đủ điều kiện bắt đầu retouch.');
    } else if (operation === 'deliver') {
      if (Number(access.order.refund_due) > 0 || a.status === 'awaiting_extra')
        throw new SqlProblem(
          409,
          'Hoàn tất thanh toán và đối soát khoản cần hoàn trước khi bàn giao.',
        );
      if (await hasUnresolvedRevisionItems(unit, access.orderId, a.delivery_version))
        throw new SqlProblem(409, 'Đánh dấu xử lý tất cả góp ý trước khi giao.');
      if (
        !Array.isArray(b.deliveryPhotoIds) &&
        !b.driveAlbum &&
        !['retouching', 'revising'].includes(a.status)
      )
        throw new SqlProblem(409, 'Chỉ giao khi đang retouch.');
      const version = Number(a.delivery_version || 0) + 1;
      if (Array.isArray(b.deliveryPhotoIds))
        await publishLocalDelivery(unit, access.orderId, version, b.deliveryPhotoIds, user.sqlId);
      else
        await publishDriveDelivery(
          unit,
          access.orderId,
          undefined,
          version,
          user.sqlId,
          true,
          b.driveAlbum ? undefined : source,
        );
      a.delivery_version = version;
      a.status = 'delivered';
      await enqueueServiceEmail(unit, access.orderId, 'photos_delivered', version);
      await resolveProcessingPaidRevisions(unit, access.orderId);
    } else if (operation === 'accept') {
      if (
        a.status !== 'delivered' ||
        b.deliveryVersion !== a.delivery_version ||
        (await hasOpenPaidRevisions(unit, access.orderId))
      )
        throw new SqlProblem(409, 'Bản giao/yêu cầu phát sinh chưa hoàn tất.');
      a.status = 'completed';
      await updateConceptOrderFields(unit, access.orderId, { status: 'completed' });
      await markDeliveryAccepted(unit, access.orderId, a.delivery_version);
    } else await conceptRevision(unit, a, access, fresh, operation, b);
    a.version++;
    a.updated_at = new Date();
    const {
      id: albumId,
      order_id: _orderId,
      service_type: _serviceType,
      created_at: _createdAt,
      ...changes
    } = a;
    for (const field of ['skipped', 'selection_history'])
      if (changes[field] !== null && typeof changes[field] !== 'string')
        changes[field] = json(changes[field]);
    await updateAlbumById(unit, albumId, changes);
    await albumEvent(
      unit,
      access,
      service,
      operation,
      fresh,
      operation === 'accept'
        ? 'Khách hàng đã xác nhận nghiệm thu bộ ảnh — đơn đã hoàn thành.'
        : 'Album đã được cập nhật.',
    );
    access.order.version++;
    return { ...(await albumDto(unit, a, access, !!shared)), ...(token ? { token } : {}) };
  }, true);
}

/** Xác định nguồn ảnh Drive hoặc file local đã upload, kiểm tra quyền xem/tải (allow_download, guest, version). */
async function photoFor(
  unit: SqlUnit,
  a: Record<string, any>,
  access: AlbumAccess,
  input: string,
  download = false,
  guest = false,
) {
  if (download && (guest || !a.allow_download))
    throw new SqlProblem(403, 'Studio chưa cho tải ảnh.');
  const local = input.startsWith('local-');
  const raw = local ? input.slice(6) : input;
  if (!local) {
    try {
      const id = await resolveAlbumPhotoId(unit, raw);
      const p = await findAlbumPhotoByIdAndAlbum(unit, id, a.id);
      if (p) {
        if (!p.available || (!access.staff && p.version < 0) || (download && p.version === 0))
          throw new SqlProblem(404, 'Không tìm thấy ảnh bàn giao.');
        if (p.version > 0 && !(await hasDeliveryItemForAlbumPhoto(unit, id)))
          throw new SqlProblem(404, 'Không tìm thấy ảnh bàn giao.');
        return {
          drive: readJson<DriveImage>(p.drive_metadata, {} as DriveImage),
          name: readJson<Record<string, any>>(p.drive_metadata, {}).name,
        };
      }
    } catch (e) {
      if (!(e instanceof SqlProblem) || e.status !== 404) throw e;
    }
  }
  const id = await resolveUploadedDeliveryFileId(unit, raw);
  const p = await findActiveUploadedFileForOrder(unit, id, access.orderId);
  if (
    !p ||
    ((!access.staff || guest) && !(await publishedVersions(unit, id)).length) ||
    (a.service_type === 'yearbook' && (!local || !p.original_photo_id))
  )
    throw new SqlProblem(404, 'Không tìm thấy ảnh.');
  return { file: await externalUploadedDeliveryFileId(unit, id), name: p.name };
}

/** Stream ảnh gốc hoặc thumbnail từ Drive hoặc thư mục bàn giao về client (kèm header no-store). */
export async function sendAlbumPhoto(
  res: Response,
  found: Awaited<ReturnType<typeof photoFor>>,
  thumb: boolean,
  download = false,
) {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  if (download) res.attachment(found.name.replace(/[\r\n/\\]/g, '_'));
  if (found.drive) {
    const image = await readDriveImage(found.drive, thumb);
    res.type(image.type).send(image.bytes);
  } else await sendDeliveryPhoto(res, found.file!, thumb);
}

/** Lấy albumDto của đơn hàng theo quyền truy cập (trả null với yearbook nháp, ném 404 với concept chưa mở). */
export async function getAlbumForOrder(service: AlbumService, orderId: string, user: SqlActor) {
  return readSql(async (unit) => {
    const access = await albumAccess(unit, service, orderId, user);
    const a = await findAlbumByOrderId(unit, access.orderId);
    if (!a || (!access.staff && (a.status === 'draft' || !access.open))) {
      if (service === 'concept') throw new SqlProblem(404, 'Album chưa được xuất bản.');
      return null;
    }
    return albumDto(unit, a, access);
  });
}

type PreviewPhotoEntry = { drive: DriveImage; name: string };
const PHOTO_PREVIEW_CACHE_TTL_MS = 30_000;
const PHOTO_PREVIEW_CACHE_LIMIT = 30;
const photoPreviewCache = new Map<
  string,
  { photos: Map<string, PreviewPhotoEntry>; expiresAt: number }
>();
const photoPreviewInFlight = new Map<string, Promise<Map<string, PreviewPhotoEntry>>>();

function loadAlbumPreviewMap(
  key: string,
  service: AlbumService,
  orderId: string,
  user: SqlActor,
): Promise<Map<string, PreviewPhotoEntry>> {
  const now = Date.now();
  const cached = photoPreviewCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.photos);
  }
  const existing = photoPreviewInFlight.get(key);
  if (existing) return existing;
  const pending = readSql(async (unit) => {
    const access = await albumAccess(unit, service, orderId, user);
    const a = await findAlbumByOrderId(unit, access.orderId);
    if (!a || (!access.staff && (a.status === 'draft' || !access.open)))
      throw new SqlProblem(404, 'Album chưa mở.');
    const rows = await findVisibleAlbumPhotos(unit, a.id, access.orderId, access.staff);
    const availableRows = rows.filter((p) => Boolean(p.available));
    const extMap = await unit.externalMany(
      'album_photos',
      availableRows.map((p) => String(p.id)),
    );
    const map = new Map<string, PreviewPhotoEntry>();
    for (const p of availableRows) {
      const meta = readJson<Record<string, any>>(p.drive_metadata, {});
      const entry: PreviewPhotoEntry = {
        drive: meta as DriveImage,
        name: String(meta.name || ''),
      };
      const internal = String(p.id);
      const external = extMap.get(internal) || internal;
      map.set(internal, entry);
      if (external !== internal) map.set(external, entry);
    }
    if (photoPreviewCache.size >= PHOTO_PREVIEW_CACHE_LIMIT) {
      const oldest = photoPreviewCache.keys().next().value;
      if (oldest !== undefined) photoPreviewCache.delete(oldest);
    }
    photoPreviewCache.set(key, { photos: map, expiresAt: Date.now() + PHOTO_PREVIEW_CACHE_TTL_MS });
    return map;
  }).finally(() => {
    photoPreviewInFlight.delete(key);
  });
  photoPreviewInFlight.set(key, pending);
  return pending;
}

/** Truy xuất thông tin ảnh trong album đơn hàng để xem hoặc tải xuống. */
export async function getOrderAlbumPhoto(
  service: AlbumService,
  orderId: string,
  photoId: string,
  user: SqlActor,
  download: boolean,
) {
  if (!download && !photoId.startsWith('local-') && process.env.NODE_ENV !== 'test') {
    const cacheKey = `${user.sqlId}:${user.roles.join(',')}:${service}:${orderId}`;
    const previewMap = await loadAlbumPreviewMap(cacheKey, service, orderId, user);
    const hit = previewMap.get(photoId);
    if (hit) return hit;
  }
  return readSql(async (unit) => {
    const access = await albumAccess(unit, service, orderId, user);
    const a = await findAlbumByOrderId(unit, access.orderId);
    if (!a || (!access.staff && (a.status === 'draft' || !access.open)))
      throw new SqlProblem(404, 'Album chưa mở.');
    return photoFor(unit, a, access, photoId, download);
  });
}

/** Xuất danh sách tên ảnh đã chọn theo số round đã finalize hoặc từ bản nháp hiện tại (chỉ staff). */
export async function exportSelectedAlbumNames(
  service: AlbumService,
  orderId: string,
  user: SqlActor,
  rawRound: unknown,
  includeExtension: boolean,
) {
  return readSql(async (unit) => {
    const access = await albumAccess(unit, service, orderId, user);
    if (!access.staff) throw new SqlProblem(403, 'Chỉ ekip xuất danh sách.');
    const a = await findAlbumByOrderId(unit, access.orderId);
    if (!a) throw new SqlProblem(404, 'Chưa tạo album.');
    const round = integer(rawRound || 0, 'Lần chốt', 0);
    let rows;
    if (round) {
      const r = await findSelectionRoundByNumber(unit, a.id, round);
      if (!r) throw new SqlProblem(400, 'Lần chốt không hợp lệ.');
      rows = await findSelectionExportNamesByRound(unit, r.id);
    } else rows = await findSelectedDraftPhotosForExport(unit, a.id);
    return rows.map((p) => (includeExtension ? p.name : p.name.replace(/\.[^.]+$/, '')));
  });
}

/** Đóng gói và stream file ZIP ảnh bàn giao của đơn concept (kiểm tra allow_download và xác thực lại JWT mỗi ảnh). */
export async function streamConceptAlbumZip(
  service: AlbumService,
  orderId: string,
  user: SqlActor,
  rawVersion: unknown,
  authHeader: string | undefined,
  res: Response,
) {
  if (service !== 'concept') throw new SqlProblem(404, 'Không tìm thấy thao tác.');
  const entries = await readSql(async (unit) => {
    const access = await albumAccess(unit, service, orderId, user);
    const a = await findAlbumByOrderId(unit, access.orderId);
    if (!a || !a.allow_download || (!access.staff && a.status === 'draft'))
      throw new SqlProblem(403, 'Studio chưa cho tải ảnh.');
    const version = integer(rawVersion || a.delivery_version, 'Phiên bản', 1, a.delivery_version);
    const items = await findDeliveryItemsByOrderAndVersion(unit, access.orderId, version);
    if (!items.length) throw new SqlProblem(404, 'Chưa có ảnh bàn giao.');
    return Promise.all(
      items.map(async (p) => ({
        id: p.album_photo_id
          ? await externalAlbumPhotoId(unit, p.album_photo_id)
          : await externalUploadedDeliveryFileId(unit, p.uploaded_file_id),
        local: !!p.uploaded_file_id,
      })),
    );
  });
  const archive = require('archiver')('zip', { store: true });
  res.attachment('concept-photos.zip').set('Cache-Control', 'no-store');
  archive.on('error', () => res.destroy());
  res.on('close', () => archive.abort());
  archive.pipe(res);
  try {
    for (const [index, entry] of entries.entries()) {
      if (res.destroyed) break;
      const fresh = await authenticate(authHeader);
      const found = await readSql(async (unit) => {
        const access = await albumAccess(unit, service, orderId, fresh);
        const a = await findAlbumByOrderId(unit, access.orderId);
        if (!a) throw new SqlProblem(404, 'Không tìm thấy album.');
        return photoFor(unit, a, access, (entry.local ? 'local-' : '') + entry.id, true);
      });
      const bytes = found.drive
        ? (await readDriveImage(found.drive, false)).bytes
        : await readFile(deliveryFile(found.file!));
      await new Promise<void>((resolve, reject) => {
        const clean = () => {
          archive.off('entry', done);
          archive.off('error', fail);
          res.off('close', closed);
        };
        const done = () => {
          clean();
          resolve();
        };
        const fail = (e: Error) => {
          clean();
          reject(e);
        };
        const closed = () => fail(new Error('Download closed'));
        archive.once('entry', done);
        archive.once('error', fail);
        res.once('close', closed);
        archive.append(bytes, {
          name: `${index + 1}-${found.name.replace(/[\r\n/\\]/g, '_')}`,
        });
      });
    }
    await archive.finalize();
  } catch {
    archive.abort();
    res.destroy();
  }
}

/** Lấy thông tin DTO của album chia sẻ công khai cho khách xem. */
export async function getSharedAlbum(
  service: AlbumService,
  publicId: string,
  token: string,
  user?: SqlActor,
) {
  return readSql(async (unit) => {
    const { a, access } = await sharedAccess(unit, service, publicId, token, user);
    return albumDto(unit, a, access, true);
  });
}

function loadSharedPreviewMap(
  key: string,
  service: AlbumService,
  publicId: string,
  token: string,
  user?: SqlActor,
): Promise<Map<string, PreviewPhotoEntry>> {
  const now = Date.now();
  const cached = photoPreviewCache.get(key);
  if (cached && cached.expiresAt > now) {
    return Promise.resolve(cached.photos);
  }
  const existing = photoPreviewInFlight.get(key);
  if (existing) return existing;
  const pending = readSql(async (unit) => {
    const { a, access } = await sharedAccess(unit, service, publicId, token, user);
    const rows = await findVisibleAlbumPhotos(unit, a.id, access.orderId, false);
    const availableRows = rows.filter((p) => Boolean(p.available));
    const extMap = await unit.externalMany(
      'album_photos',
      availableRows.map((p) => String(p.id)),
    );
    const map = new Map<string, PreviewPhotoEntry>();
    for (const p of availableRows) {
      const meta = readJson<Record<string, any>>(p.drive_metadata, {});
      const entry: PreviewPhotoEntry = {
        drive: meta as DriveImage,
        name: String(meta.name || ''),
      };
      const internal = String(p.id);
      const external = extMap.get(internal) || internal;
      map.set(internal, entry);
      if (external !== internal) map.set(external, entry);
    }
    if (photoPreviewCache.size >= PHOTO_PREVIEW_CACHE_LIMIT) {
      const oldest = photoPreviewCache.keys().next().value;
      if (oldest !== undefined) photoPreviewCache.delete(oldest);
    }
    photoPreviewCache.set(key, { photos: map, expiresAt: Date.now() + PHOTO_PREVIEW_CACHE_TTL_MS });
    return map;
  }).finally(() => {
    photoPreviewInFlight.delete(key);
  });
  photoPreviewInFlight.set(key, pending);
  return pending;
}

/** Truy xuất thông tin ảnh thuộc album chia sẻ công khai theo token hợp lệ. */
export async function getSharedAlbumPhoto(
  service: AlbumService,
  publicId: string,
  token: string,
  photoId: string,
  user: SqlActor | undefined,
  downloadFlag: boolean,
  hasDownloadQuery: boolean,
) {
  if (service === 'concept' && hasDownloadQuery)
    throw new SqlProblem(403, 'Link chia sẻ chỉ cho xem.');
  if (!downloadFlag && !photoId.startsWith('local-') && process.env.NODE_ENV !== 'test') {
    const cacheKey = `shared:${service}:${publicId}:${hash(token)}`;
    const previewMap = await loadSharedPreviewMap(cacheKey, service, publicId, token, user);
    const hit = previewMap.get(photoId);
    if (hit) return hit;
  }
  return readSql(async (unit) => {
    const { a, access } = await sharedAccess(unit, service, publicId, token, user);
    return photoFor(unit, a, access, photoId, downloadFlag, true);
  });
}
