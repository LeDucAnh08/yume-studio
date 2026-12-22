import type { NextFunction, Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import type { AlbumService } from '../albums/albums.dto';
import { sendResponse } from '../../utils/response';
import {
  getBackgroundJobsHealth,
  getBackgroundOperationById,
  getLatestBackgroundOperation,
  sqlJobConfig,
  submitSqlAlbumOperation,
} from './jobs.service';

/** Tạo middleware đẩy thao tác album (configure, sync, delivery-sync) vào BullMQ khi bật mode bullmq. */
export const queueAlbumOperation =
  (service: AlbumService) => (req: SqlRequest, res: Response, next: NextFunction) => {
    if (
      sqlJobConfig().mode !== 'bullmq' ||
      !['configure', 'sync', 'delivery-sync'].includes(req.params.operation) ||
      (service === 'concept' && req.params.operation !== 'sync')
    )
      return next();
    return handle(async (req, res) => {
      const result = await submitSqlAlbumOperation(
        service,
        req.params.id,
        actor(req),
        req.params.operation,
        req.body,
        req.get('Idempotency-Key') || '',
      );
      sendResponse(res, 202, true, 'Đã nhận yêu cầu đồng bộ.', { backgroundOperation: result });
    })(req, res, next);
  };

/** Lấy background operation đồng bộ album gần nhất của một đơn hàng theo service và orderId. */
export const getLatestOperation = handle(async (req: SqlRequest, res: Response) => {
  const result = await getLatestBackgroundOperation(
    actor(req),
    String(req.query.service),
    String(req.query.orderId || ''),
  );
  sendResponse(res, 200, true, 'OK', result);
});

/** Lấy chi tiết một background operation theo ID từ route param. */
export const getOperation = handle(async (req: SqlRequest, res: Response) => {
  const result = await getBackgroundOperationById(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

/** Trả về trạng thái mode job, worker heartbeat và số lượng job trong các queue BullMQ. */
export const getJobsHealth = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getBackgroundJobsHealth());
});
