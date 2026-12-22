import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { Request, Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { commandKey } from '../../mysql/commands';
import { readSql, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import {
  type AlbumService,
  ensureAlbum,
  hasOrderSchedule,
  resolveAlbumPhotoId,
} from './albums.repository';
import { albumAccess } from './albums.service';
import { parseDrivePhotoMetadata, uploadDto } from './deliveries.dto';
import {
  countUndeliveredReplacementDrafts,
  externalUploadedDeliveryFileId,
  findActiveUploadedFileForOrder,
  findDeliveredDrivePhotoForOrder,
  findOrderUploadStorageUsage,
  findUndeliveredUploadedPhotos,
  findUploadedFileByIdAndOrder,
  findUploadedFileByOrderAndKey,
  findUploadedFileDeletedAtForUpdate,
  insertDelivery,
  insertDeliveryItem,
  insertUploadedDeliveryFile,
  isOriginalPhotoSelectedAndAvailable,
  publishedVersions,
  resolveUploadedDeliveryFileId,
  softDeleteUndeliveredReplacementsForOriginal,
  softDeleteUploadedDeliveryFile,
} from './deliveries.repository';
import {
  deliveryDirectory,
  deliveryFile,
  ensureDeliveryStorage,
  readDriveImage,
  removeDeliveryFiles,
  sendDeliveryPhoto,
} from './albumTransport';

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const dir = path.join(deliveryDirectory(), '.staging');
      mkdir(dir, { recursive: true }).then(
        () => cb(null, dir),
        (e) => cb(e, ''),
      );
    },
    filename: (_req, _file, cb) => cb(null, randomUUID()),
  }),
  limits: { files: 1, fileSize: 20 * 1024 * 1024, fields: 0, parts: 1 },
});

let active = 0;

/** Kiểm tra quyền staff (khi write=true) và trạng thái đơn hàng/lịch chụp hợp lệ để thao tác ảnh bàn giao. */
export async function requireUpload(
  unit: SqlUnit,
  service: AlbumService,
  id: string,
  user: SqlActor,
  write = false,
) {
  const access = await albumAccess(unit, service, id, user, write);
  if (write && !access.staff) throw new SqlProblem(403, 'Chỉ ekip phụ trách được tải ảnh.');
  if (service === 'yearbook') {
    if (
      write &&
      (!access.open ||
        !['editing', 'revision_requested'].includes(access.order.lifecycle) ||
        !(await hasOrderSchedule(unit, access.orderId)))
    )
      throw new SqlProblem(409, 'Chỉ tải ảnh khi đơn đang hậu kỳ hoặc cần chỉnh sửa.');
  } else if (!['shot', 'completed'].includes(access.order.status))
    throw new SqlProblem(409, 'Buổi chụp chưa hoàn tất.');
  return access;
}

/** Xác thực các ảnh gốc dùng để thay thế đều đang được chọn và khả dụng. */
export async function validateReplacementOriginals(unit: SqlUnit, orderId: string, ids: string[]) {
  for (const id of ids)
    if (!(await isOriginalPhotoSelectedAndAvailable(unit, orderId, id)))
      throw new SqlProblem(409, 'Ảnh gốc hoặc yêu cầu chỉnh sửa đã thay đổi. Tải lại album.');
}

/** Kiểm tra danh sách mã ảnh hậu kỳ hợp lệ, thuộc đơn hàng và không trùng ảnh gốc. */
export async function validateDeliveryPhotos(unit: SqlUnit, orderId: string, input: unknown) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > 500 ||
    new Set(input).size !== input.length
  )
    throw new SqlProblem(400, 'Chọn từ 1 đến 500 ảnh hợp lệ, không trùng lặp.');
  const rows = [];
  for (const id of input) {
    const resolved = await resolveUploadedDeliveryFileId(unit, id);
    const p = await findActiveUploadedFileForOrder(unit, resolved, orderId);
    if (!p) throw new SqlProblem(409, 'Có ảnh đã bị xóa hoặc không thuộc đơn này.');
    rows.push(p);
  }
  const originals = rows.flatMap((p) => (p.original_photo_id ? [String(p.original_photo_id)] : []));
  if (new Set(originals).size !== originals.length)
    throw new SqlProblem(400, 'Mỗi ảnh gốc chỉ nhận một bản chỉnh trong lần bàn giao.');
  await validateReplacementOriginals(unit, orderId, originals);
  return rows;
}

/** Kiểm tra tệp ảnh gốc và ảnh thu nhỏ trên đĩa đều sẵn sàng trước khi bàn giao. */
export async function preflightDeliveryPhotos(orderId: string, input: unknown) {
  const files = await readSql(async (unit) =>
    Promise.all(
      (await validateDeliveryPhotos(unit, orderId, input)).map((p) =>
        externalUploadedDeliveryFileId(unit, p.id),
      ),
    ),
  );
  for (const file of files)
    for (const thumb of [false, true])
      await stat(deliveryFile(file, thumb)).catch(() => {
        throw new SqlProblem(409, 'Có ảnh chưa sẵn sàng. Vui lòng tải lại ảnh trước khi bàn giao.');
      });
}

/** Kiểm tra danh sách ảnh upload hợp lệ và tạo bản ghi deliveries (source='local') kèm delivery_items. */
export async function publishLocalDelivery(
  unit: SqlUnit,
  orderId: string,
  version: number,
  input: unknown,
  userId: string,
) {
  const photos = await validateDeliveryPhotos(unit, orderId, input);
  const id = await insertDelivery(unit, orderId, version, 'local', userId);
  for (const [position, p] of photos.entries())
    await insertDeliveryItem(unit, {
      delivery_id: id,
      uploaded_file_id: p.id,
      album_photo_id: null,
      position,
    });
  return photos;
}

/** Dọn dẹp các tệp ảnh bàn giao đã xóa mềm và tệp tạm quá hạn trên đĩa. */
export async function cleanupSqlDeliveryPhotos(now = Date.now()) {
  await ensureDeliveryStorage();
  let removed = 0;
  const candidates = new Set(
    (await readdir(deliveryDirectory())).flatMap((name) => {
      const match = name.match(/^((?:[a-f0-9]{24}|[1-9]\d{0,19}))(?:-thumb\.webp|\.jpg)$/);
      return match ? [match[1]] : [];
    }),
  );
  for (const candidate of candidates) {
    const info = await stat(deliveryFile(candidate)).catch(() => null);
    if (!info || now - info.mtimeMs < 24 * 3600000) continue;
    const removable = await transaction(async (unit) => {
      let id: string;
      try {
        id = await resolveUploadedDeliveryFileId(unit, candidate);
      } catch (error) {
        if (error instanceof SqlProblem && error.status === 404) return true;
        throw error;
      }
      const row = await findUploadedFileDeletedAtForUpdate(unit, id);
      if (!row) return true;
      return !!row.deleted_at && !(await publishedVersions(unit, id)).length;
    }, true);
    if (removable) {
      await removeDeliveryFiles(candidate);
      removed++;
    }
  }
  const stage = path.join(deliveryDirectory(), '.staging');
  for (const name of await readdir(stage).catch(() => [])) {
    if (!/^[a-f0-9-]{36}$/.test(name)) continue;
    const file = path.join(stage, name),
      info = await stat(file).catch(() => null);
    if (info?.isFile() && now - info.mtimeMs >= 24 * 3600000) await unlink(file).catch(() => {});
  }
  return removed;
}

/** Lấy danh sách DTO ảnh hậu kỳ chưa bàn giao của đơn hàng cho ekip. */
export async function listUndeliveredPhotos(
  service: AlbumService,
  orderId: string,
  user: SqlActor,
) {
  return readSql(async (unit) => {
    const access = await requireUpload(unit, service, orderId, user);
    if (!access.staff) throw new SqlProblem(403, 'Chỉ ekip được xem ảnh chưa bàn giao.');
    const photos = await findUndeliveredUploadedPhotos(unit, access.orderId);
    return Promise.all(photos.map((p) => uploadDto(unit, p, service)));
  });
}

/** Nhận file upload, kiểm tra magic bytes/sharp, tạo ảnh JPEG + thumbnail WebP và lưu uploaded_delivery_files có idempotency. */
export async function uploadDeliveryPhoto(
  req: Request,
  res: Response,
  service: AlbumService,
  orderParamId: string,
  user: SqlActor,
) {
  const key = commandKey(req.get('Idempotency-Key'));
  await readSql((unit) => requireUpload(unit, service, orderParamId, user, true));
  const original = req.query.originalPhotoId;
  const originalId =
    original === undefined ? null : await readSql((unit) => resolveAlbumPhotoId(unit, original));
  await ensureDeliveryStorage();
  if (active >= 2) {
    res.set('Retry-After', '3');
    throw new SqlProblem(429, 'Máy chủ đang xử lý ảnh. Vui lòng thử lại sau vài giây.');
  }
  active++;
  const fileId = randomBytes(12).toString('hex');
  let stored = false,
    preserve = false;
  try {
    await new Promise<void>((resolve, reject) =>
      upload.single('photo')(req, res, (e) => (e ? reject(e) : resolve())),
    );
    const file = req.file;
    if (!file) throw new SqlProblem(400, 'Chọn một ảnh JPEG, PNG hoặc WebP, tối đa 20 MB.');
    const source = await open(file.path, 'r');
    const signature = Buffer.alloc(12);
    try {
      await source.read(signature, 0, 12, 0);
    } finally {
      await source.close();
    }
    if (
      !(
        signature.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
        signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
        (signature.toString('ascii', 0, 4) === 'RIFF' &&
          signature.toString('ascii', 8, 12) === 'WEBP')
      )
    )
      throw new SqlProblem(400, 'Chỉ nhận ảnh JPEG, PNG hoặc WebP hợp lệ.');
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file.path)) hash.update(chunk);
    const sha = hash.digest('hex');
    try {
      const image = sharp(file.path, { limitInputPixels: 60_000_000, animated: false });
      const info = await image.metadata();
      if (!['jpeg', 'png', 'webp'].includes(info.format || '') || (info.pages || 1) > 1)
        throw new Error('format');
      await image
        .rotate()
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 95, mozjpeg: true })
        .toFile(deliveryFile(fileId));
      await sharp(deliveryFile(fileId))
        .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80 })
        .toFile(deliveryFile(fileId, true));
    } catch {
      throw new SqlProblem(
        400,
        'Ảnh không hợp lệ. Chỉ nhận JPEG, PNG, WebP tĩnh, tối đa 60 megapixel.',
      );
    }
    const info = await sharp(deliveryFile(fileId)).metadata();
    const bytes =
      (await stat(deliveryFile(fileId))).size + (await stat(deliveryFile(fileId, true))).size;
    if (bytes > 40 * 1024 * 1024)
      throw new SqlProblem(400, 'Ảnh sau xử lý quá lớn. Vui lòng xuất ảnh dung lượng nhỏ hơn.');
    const result = await transaction(async (unit) => {
      const fresh = await lockActor(unit, user);
      const access = await requireUpload(unit, service, orderParamId, fresh, true);
      const prior = await findUploadedFileByOrderAndKey(unit, access.orderId, key);
      if (prior) {
        if (
          prior.deleted_at ||
          prior.sha256 !== sha ||
          String(prior.original_photo_id || '') !== String(originalId || '') ||
          String(prior.uploaded_by) !== user.sqlId
        )
          throw new SqlProblem(409, 'Mã tải ảnh đã được dùng cho ảnh khác hoặc ảnh đã bị xóa.');
        return { dto: await uploadDto(unit, prior, service), created: false };
      }
      if (originalId) {
        await validateReplacementOriginals(unit, access.orderId, [originalId]);
        await softDeleteUndeliveredReplacementsForOriginal(unit, access.orderId, originalId);
      }
      const used = await findOrderUploadStorageUsage(unit, access.orderId);
      if (Number(used!.count) >= 1000 || Number(used!.bytes) + bytes > 2 * 1024 ** 3)
        throw new SqlProblem(409, 'Đơn đã đạt giới hạn lưu trữ 1000 ảnh hoặc 2 GB.');
      if (originalId) {
        const draft = await countUndeliveredReplacementDrafts(unit, access.orderId);
        if (Number(draft!.count) >= 500)
          throw new SqlProblem(409, 'Mỗi bản bàn giao nhận tối đa 500 ảnh chỉnh sửa.');
      }
      await ensureAlbum(unit, service, access.orderId);
      const row = {
        order_id: access.orderId,
        original_photo_id: originalId,
        uploaded_by: user.sqlId,
        upload_key: key,
        sha256: sha,
        name: file.originalname.replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 160) || 'Ảnh hậu kỳ',
        width: info.width!,
        height: info.height!,
        bytes,
        created_at: new Date(),
        updated_at: new Date(),
      };
      const id = await insertUploadedDeliveryFile(unit, fileId, row);
      return { dto: await uploadDto(unit, { ...row, id }, service), created: true };
    }, true).catch((e) => {
      if (e?.code === 'COMMIT_UNKNOWN') preserve = true;
      throw e;
    });
    stored = result.created;
    return result;
  } catch (e) {
    if (e instanceof multer.MulterError)
      throw new SqlProblem(400, 'Mỗi lần tải một ảnh, tối đa 20 MB.');
    throw e;
  } finally {
    active--;
    if (req.file) await unlink(req.file.path).catch(() => {});
    if (!stored && !preserve) await removeDeliveryFiles(fileId).catch(() => {});
  }
}

/** Tìm nguồn ảnh Drive đã bàn giao (tiền tố drive-) hoặc file upload local theo quyền truy cập đơn hàng. */
export async function loadDeliveryPhoto(
  service: AlbumService,
  orderParamId: string,
  photoId: string,
  user: SqlActor,
) {
  return readSql(async (unit) => {
    const access = await requireUpload(unit, service, orderParamId, user);
    if (photoId.startsWith('drive-')) {
      const id = await resolveAlbumPhotoId(unit, photoId.slice(6));
      const p = await findDeliveredDrivePhotoForOrder(unit, id, access.orderId);
      if (!p) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
      return { drive: p };
    }
    const id = await resolveUploadedDeliveryFileId(unit, photoId);
    const p = await findActiveUploadedFileForOrder(unit, id, access.orderId);
    if (!p || (!access.staff && !(await publishedVersions(unit, id)).length))
      throw new SqlProblem(404, 'Không tìm thấy ảnh.');
    return { file: await externalUploadedDeliveryFileId(unit, id) };
  });
}

/** Stream ảnh bàn giao (bản gốc hoặc thumbnail) từ Drive hoặc thư mục local về HTTP response. */
export async function streamDeliveryPhoto(
  res: Response,
  found: Awaited<ReturnType<typeof loadDeliveryPhoto>>,
  thumb: boolean,
) {
  if (found.drive) {
    const image = await readDriveImage(parseDrivePhotoMetadata(found.drive.drive_metadata), thumb);
    res.set('Cache-Control', 'no-store').type(image.type).send(image.bytes);
  } else {
    await sendDeliveryPhoto(res, found.file!, thumb);
  }
}

/** Xóa mềm ảnh nháp hậu kỳ chưa bàn giao và gỡ bỏ tệp trên đĩa. */
export async function deleteDraftDeliveryPhoto(
  service: AlbumService,
  orderParamId: string,
  photoId: string,
  currentActor: SqlActor,
) {
  const file = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor);
    const access = await requireUpload(unit, service, orderParamId, user, true);
    const id = await resolveUploadedDeliveryFileId(unit, photoId);
    const p = await findUploadedFileByIdAndOrder(unit, id, access.orderId);
    if (!p) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
    if ((await publishedVersions(unit, id)).length)
      throw new SqlProblem(409, 'Không xóa ảnh đã bàn giao.');
    await softDeleteUploadedDeliveryFile(unit, id);
    return externalUploadedDeliveryFileId(unit, id);
  }, true);
  await removeDeliveryFiles(file);
}
