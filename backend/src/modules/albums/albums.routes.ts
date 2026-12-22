import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import type { AlbumService } from './albums.dto';
import { createRateLimit } from '../../middleware/authRateLimit';
import {
  downloadAlbumZip,
  exportAlbumNames,
  getAlbum,
  getAlbumPhoto,
  getPublicSharedAlbum,
  getPublicSharedAlbumPhoto,
  postAlbumOperation,
  postSharedAlbumOperation,
} from './albums.controller';

/** Khởi tạo router quản lý và thao tác album gắn với đơn hàng. */
export function albumRoutes(service: AlbumService) {
  const router = Router({ mergeParams: true });
  router.use(sqlProtect);
  router.get('/', getAlbum(service));
  router.post('/:operation', postAlbumOperation(service));
  router.get('/photos/:photoId', getAlbumPhoto(service));
  router.get('/export/names', exportAlbumNames(service));
  router.get('/zip', downloadAlbumZip(service));
  return router;
}

/** Khởi tạo router truy cập album chia sẻ công khai (yearbook cho phép xem/tải ảnh không cần đăng nhập qua X-Album-Token). */
export function sharedAlbumRoutes(service: AlbumService) {
  const router = Router({ mergeParams: true });
  router.use(
    createRateLimit({
      limit: service === 'yearbook' ? 3000 : 300,
      windowMs: 60000,
      message: 'Quá nhiều yêu cầu album. Thử lại sau.',
    }),
  );
  if (service === 'yearbook') {
    router.get('/', getPublicSharedAlbum(service));
    router.get('/photos/:photoId', getPublicSharedAlbumPhoto(service));
    router.post('/:operation', sqlProtect, postSharedAlbumOperation(service));
  } else {
    router.use(sqlProtect);
    router.get('/', getPublicSharedAlbum(service));
    router.get('/photos/:photoId', getPublicSharedAlbumPhoto(service));
    router.post('/:operation', postSharedAlbumOperation(service));
  }
  return router;
}
