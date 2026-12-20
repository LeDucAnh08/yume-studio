import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import { roles } from '../../mysql/http';
import type { AlbumService } from '../albums/albumStore';
import {
  getJobsHealth,
  getLatestOperation,
  getOperation,
  queueAlbumOperation,
} from './jobs.controller';

export function queuedAlbumRoutes(service: AlbumService) {
  const router = Router({ mergeParams: true });
  router.use(sqlProtect);
  router.post('/:operation', queueAlbumOperation(service));
  return router;
}

export function backgroundRoutes() {
  const router = Router();
  router.use(sqlProtect);
  router.get('/operations/latest', getLatestOperation);
  router.get('/operations/:id', getOperation);
  router.get('/health', roles(1), getJobsHealth);
  return router;
}
