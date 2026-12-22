import { readJson, type SqlUnit } from '../../mysql/database';
import {
  type AlbumAccess,
  type AlbumService,
  externalAlbumPhotoId,
  externalRevisionRequestId,
  findAlbumFolders,
  findAlbumSelectionRounds,
  findAlbumSelectionsByRound,
  findRevisionItemsOrdered,
  findRevisionsWithPaymentByOrder,
  findVisibleAlbumPhotos,
} from './albums.repository';
import { uploadDto } from './deliveries.dto';
import {
  externalUploadedDeliveryFileId,
  findDeliveriesByOrder,
  findUploadedFilesByOrder,
  publishedVersions,
} from './deliveries.repository';

export type { AlbumAccess, AlbumService };

/** Tạo đường dẫn Google Drive đầy đủ cho thư mục album. */
export function driveFolderUrl(f: Record<string, any>) {
  return `https://drive.google.com/drive/folders/${f.drive_folder_id}${f.resource_key ? '?resourcekey=' + f.resource_key : ''}`;
}

/** Chuyển đổi bản ghi ảnh Google Drive sang DTO trả về cho client. */
export async function drivePhotoDto(
  unit: SqlUnit,
  p: Record<string, any>,
  service: AlbumService,
  guest = false,
  externalIds?: Map<string, string>,
) {
  const drive = readJson<Record<string, any>>(p.drive_metadata, {});
  const id = externalIds
    ? externalIds.get(String(p.id)) || String(p.id)
    : await externalAlbumPhotoId(unit, p.id);
  return {
    id,
    source: 'drive',
    name: drive.name,
    driveId: p.drive_id,
    sourceVersion: drive.checksum || drive.version,
    width: drive.width,
    height: drive.height,
    folderId: drive.folderId,
    [service === 'yearbook' ? 'deliveryVersion' : 'version']: p.version,
    available: !!p.available,
    ...(!guest ? { selected: !!p.selected, note: p.note || '' } : {}),
  };
}

/** Lấy và định dạng danh sách yêu cầu chỉnh sửa kèm thông tin thanh toán của đơn hàng. */
export async function revisionDtos(unit: SqlUnit, orderId: string) {
  const rows = await findRevisionsWithPaymentByOrder(unit, orderId);
  return Promise.all(
    rows.map(async (r) => ({
      id: await externalRevisionRequestId(unit, r.id),
      round: r.round_no,
      version: r.delivery_version,
      at: r.requested_at,
      status: r.status,
      amount: r.amount === null ? undefined : Number(r.amount),
      terms: r.terms,
      reference: r.reference,
      acceptedAt: r.accepted_at,
      items: await Promise.all(
        (await findRevisionItemsOrdered(unit, r.id)).map(async (i) => ({
          photoId: i.is_general
            ? 'general'
            : i.uploaded_file_id
              ? await externalUploadedDeliveryFileId(unit, i.uploaded_file_id)
              : await externalAlbumPhotoId(unit, i.album_photo_id),
          note: i.note,
          resolved: !!i.resolved,
        })),
      ),
      kind: r.kind,
    })),
  );
}

/** Tạo DTO tổng hợp toàn bộ thông tin album, ảnh, thư mục và lịch sử bàn giao. */
export async function albumDto(
  unit: SqlUnit,
  a: Record<string, any>,
  access: AlbumAccess,
  guest = false,
) {
  const service = a.service_type as AlbumService;
  const versions = await findDeliveriesByOrder(unit, access.orderId);
  const photos = await findVisibleAlbumPhotos(unit, a.id, access.orderId, access.staff);
  const uploads = await findUploadedFilesByOrder(unit, access.orderId);
  const replacements: any[] = [],
    locals: any[] = [],
    latest = new Map<string, any>();
  for (const p of uploads) {
    const pub = await publishedVersions(unit, p.id);
    const dto = await uploadDto(unit, p, service);
    for (const version of pub) locals.push({ ...dto, version, available: true });
    if (!p.original_photo_id || (!access.staff && !pub.length)) continue;
    const version = pub.at(-1) ?? -1;
    const replacement = {
      ...dto,
      [service === 'yearbook' ? 'deliveryVersion' : 'version']: version,
      available: true,
    };
    if (!pub.length) replacements.push(replacement);
    else if (
      (latest.get(String(p.original_photo_id))?.version ??
        latest.get(String(p.original_photo_id))?.deliveryVersion ??
        -1) < version
    )
      latest.set(String(p.original_photo_id), replacement);
  }
  replacements.unshift(...latest.values());
  const folders = await findAlbumFolders(unit, a.id);
  const rounds = await findAlbumSelectionRounds(unit, a.id);
  const selections = await Promise.all(
    rounds.map(async (r) => ({
      round: r.round_no,
      at: r.finalized_at,
      extra: Number(r.extra_amount || 0),
      photos: await Promise.all(
        (await findAlbumSelectionsByRound(unit, r.id)).map(async (p) => ({
          photoId: p.photo_id ? await externalAlbumPhotoId(unit, p.photo_id) : undefined,
          driveId: p.drive_id_snapshot,
          name: p.name_snapshot,
          note: p.note,
          checksum: p.checksum_snapshot,
        })),
      ),
    })),
  );
  const revisions = service === 'concept' ? await revisionDtos(unit, access.orderId) : [];
  const photoExternalIds = await unit.externalMany(
    'album_photos',
    photos.map((p) => p.id),
  );
  const common = {
    publicId: a.public_id,
    title: a.title,
    status: a.status,
    version: a.version,
    limit: a.selection_limit || 0,
    coverId: a.cover_drive_id,
    photos: await Promise.all(
      photos.map((p) => drivePhotoDto(unit, p, service, guest, photoExternalIds)),
    ),
    ...(replacements.length ? { replacements } : {}),
  };
  if (service === 'yearbook')
    return {
      ...common,
      folders: folders.map((f) => ({
        id: f.drive_folder_id,
        name: f.name,
        ...(access.staff ? { url: driveFolderUrl(f) } : {}),
      })),
      finalizedAt: a.finalized_at,
      latestDeliveryVersion: Number(access.order.delivery_version || 0),
      canCommentDelivery: false,
      canSelect: a.status === 'open' && access.order.lifecycle === 'editing',
      deliveryVersions: versions
        .filter((d) => d.source === 'drive' || photos.some((p) => p.version === d.version))
        .map((d) => d.version),
      ...(access.staff
        ? {
            shared: !!a.shared,
            skipped: readJson(a.skipped, []),
            workflowVersion: access.order.version,
            lifecycle: access.order.lifecycle,
            selectionHistory: readJson(
              a.selection_history,
              selections.map((s) => ({ round: s.round, at: s.at, count: s.photos.length })),
            ),
          }
        : {}),
    };
  return {
    ...common,
    photos: [...common.photos, ...locals],
    selectionRound: a.selection_round || 0,
    deliveryVersion: a.delivery_version || 0,
    allowDownload: !guest && !!a.allow_download,
    ...(!guest
      ? {
          extraAmount: Number(a.extra_amount || 0),
          selections,
          feedbackRounds: revisions.filter((r) => r.kind === 'free'),
          paidRequests: revisions.filter((r) => r.kind === 'paid'),
        }
      : {}),
    freeRoundsUsed: revisions.filter((r) => r.kind === 'free').length,
    deliveries: versions.map((d) => ({
      version: d.version,
      at: d.delivered_at,
      ...(d.source ? { source: d.source } : {}),
    })),
    ...(access.staff
      ? {
          folders: folders.map((f) => driveFolderUrl(f)),
          share: { publicId: a.shared ? a.public_id : undefined, expiresAt: a.share_expires_at },
        }
      : {}),
  };
}
