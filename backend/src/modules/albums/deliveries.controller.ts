import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import type { AlbumService } from './albums.dto';
import {
  deleteDraftDeliveryPhoto,
  listUndeliveredPhotos,
  loadDeliveryPhoto,
  streamDeliveryPhoto,
  uploadDeliveryPhoto,
} from './deliveries.service';

/** Trả về handler lấy danh sách ảnh hậu kỳ chưa bàn giao của đơn hàng. */
export const getDeliveryPhotos = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const data = await listUndeliveredPhotos(service, req.params.id, actor(req));
    res.json({ success: true, message: 'OK', data });
  });

/** Trả về handler tải lên một ảnh hậu kỳ phục vụ bàn giao. */
export const postDeliveryPhoto = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const result = await uploadDeliveryPhoto(req, res, service, req.params.id, actor(req));
    res
      .status(result.created ? 201 : 200)
      .json({ success: true, message: 'Đã tải ảnh hậu kỳ.', data: result.dto });
  });

/** Trả về handler xem ảnh hậu kỳ đã upload local hoặc ảnh Drive đã bàn giao. */
export const getDeliveryPhoto = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    const found = await loadDeliveryPhoto(service, req.params.id, req.params.photoId, actor(req));
    await streamDeliveryPhoto(res, found, req.query.size === 'thumb');
  });

/** Trả về handler xóa một ảnh nháp hậu kỳ chưa bàn giao. */
export const deleteDeliveryPhoto = (service: AlbumService) =>
  handle(async (req: SqlRequest, res: Response) => {
    await deleteDraftDeliveryPhoto(service, req.params.id, req.params.photoId, actor(req));
    res.json({ success: true, message: 'Đã xóa ảnh nháp.', data: null });
  });
