import { Router } from 'express';
import multer from 'multer';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  deleteFile,
  getAlbumContext,
  getFile,
  getMyEntitlements,
  getOrderItemImage,
  getPrintOrder,
  getPrintOrders,
  patchOrderStatus,
  postCancelOrder,
  postCreatePrintOrder,
  postOrderNote,
  postQuote,
  postReconcileOrder,
  postRefundOrder,
  uploadFiles,
} from './printOrders.controller';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 20 },
});

/** Khởi tạo router xử lý các endpoint đặt hàng và quản lý đơn in ảnh. */
export function sqlPrintOrderRoutes() {
  const router = Router();
  router.use(sqlProtect);

  router.post('/files', roles(1, 6, 7), upload.array('photos', 20), uploadFiles);
  router.get('/files/:fileId', roles(1, 6, 7), getFile);
  router.delete('/files/:fileId', roles(1, 6, 7), deleteFile);
  router.get('/entitlements/me', roles(1, 6, 7), getMyEntitlements);
  router.get('/albums/:sourceType/:sourceOrderId/context', roles(1, 6, 7), getAlbumContext);
  router.post('/quote', roles(1, 6, 7), postQuote);
  router.post('/', roles(1, 6, 7), postCreatePrintOrder);
  router.get('/', roles(1, 6, 7), getPrintOrders);
  router.get('/:id', roles(1, 6, 7), getPrintOrder);
  router.get('/:id/items/:itemId/image', roles(1, 6, 7), getOrderItemImage);
  router.patch('/:id/status', roles(1, 7), patchOrderStatus);
  router.post('/:id/cancel', roles(1, 6), postCancelOrder);
  router.post('/:id/reconcile', roles(1), postReconcileOrder);
  router.post('/:id/refund', roles(1), postRefundOrder);
  router.post('/:id/note', roles(1, 7), postOrderNote);

  return router;
}
