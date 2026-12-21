import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import type { AlbumService } from '../albums/albums.dto';
import {
  getJobsHealth,
  getLatestOperation,
  getOperation,
  queueAlbumOperation,
} from './jobs.controller';

/** Khởi tạo router Express nhận request đồng bộ album chạy nền (POST /:operation) theo từng service. */
export function queuedAlbumRoutes(service: AlbumService) {
  const router = Router({ mergeParams: true });
  router.use(sqlProtect);
  router.post('/:operation', queueAlbumOperation(service));
  return router;
}

/** Khởi tạo router Express tra cứu trạng thái background operation và endpoint /health cho admin (role 1). */
export function backgroundRoutes() {
  const router = Router();
  router.use(sqlProtect);
  router.get('/operations/latest', getLatestOperation);
  router.get('/operations/:id', getOperation);
  router.get('/health', roles(1), getJobsHealth);
  return router;
}
