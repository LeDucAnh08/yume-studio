import type { Response } from 'express';
import { SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import type { AlbumService } from './albums.dto';
import {
  executeAlbumCommand,
  exportSelectedAlbumNames,
  getAlbumForOrder,
  getOrderAlbumPhoto,
  getSharedAlbum,
  getSharedAlbumPhoto,
  sendAlbumPhoto,
  streamConceptAlbumZip,
} from './albums.service';

/** Trả về handler lấy thông tin album theo đơn hàng. */
export const getAlbum = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const data = await getAlbumForOrder(service, req.params.id, actor(req));
    res.json({ success: true, message: 'OK', data });
  });

/** Trả về handler thực thi command lên album (đọc Idempotency-Key từ header). */
export const postAlbumOperation = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const data = await executeAlbumCommand(
      service,
      req.params.id,
      actor(req),
      req.params.operation,
      req.body,
      req.get('Idempotency-Key') || '',
    );
    res.json({ success: true, message: 'Đã lưu album.', data });
  });

/** Trả về handler tải hoặc xem ảnh trong album của đơn hàng. */
export const getAlbumPhoto = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const found = await getOrderAlbumPhoto(
      service,
      req.params.id,
      req.params.photoId,
      actor(req),
      req.query.download === 'true',
    );
    await sendAlbumPhoto(res, found, req.query.size === 'thumb', req.query.download === 'true');
  });

/** Trả về handler xuất danh sách tên các ảnh đã chọn trong album. */
export const exportAlbumNames = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const names = await exportSelectedAlbumNames(
      service,
      req.params.id,
      actor(req),
      req.query.round,
      req.query.extension !== 'false',
    );
    res
      .set('Cache-Control', 'no-store')
      .json({ success: true, message: 'OK', data: { names, text: names.join('\n') } });
  });

/** Trả về handler stream file ZIP toàn bộ ảnh bàn giao của album concept. */
export const downloadAlbumZip = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    await streamConceptAlbumZip(
      service,
      req.params.id,
      actor(req),
      req.query.version,
      req.get('Authorization'),
      res,
    );
  });

/** Trả về handler lấy thông tin album chia sẻ công khai qua header X-Album-Token. */
export const getPublicSharedAlbum = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const data = await getSharedAlbum(
      service,
      req.params.publicId,
      req.get('X-Album-Token') || '',
      actor(req),
    );
    res
      .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .json({ success: true, message: 'OK', data });
  });

/** Trả về handler xem hoặc tải ảnh trong album chia sẻ qua X-Album-Token. */
export const getPublicSharedAlbumPhoto = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const found = await getSharedAlbumPhoto(
      service,
      req.params.publicId,
      req.get('X-Album-Token') || '',
      req.params.photoId,
      actor(req),
      req.query.download === 'true',
      req.query.download !== undefined,
    );
    await sendAlbumPhoto(res, found, req.query.size === 'thumb');
  });

/** Trả về handler xử lý operation photo/finalize trên album yearbook chia sẻ (chặn trường hợp khác bằng 404). */
export const postSharedAlbumOperation = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    if (service !== 'yearbook' || !['photo', 'finalize'].includes(req.params.operation))
      throw new SqlProblem(404, 'Không tìm thấy thao tác.');
    const data = await executeAlbumCommand(
      service,
      '',
      actor(req),
      req.params.operation,
      req.body,
      req.get('Idempotency-Key') || '',
      undefined,
      undefined,
      { publicId: req.params.publicId, token: req.get('X-Album-Token') || '' },
    );
    res.json({ success: true, message: 'Đã lưu.', data });
  });
