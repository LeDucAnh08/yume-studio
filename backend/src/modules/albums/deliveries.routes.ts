import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import type { AlbumService } from './albums.dto';
import {
  deleteDeliveryPhoto,
  getDeliveryPhoto,
  getDeliveryPhotos,
  postDeliveryPhoto,
} from './deliveries.controller';

export function deliveryRoutes(service: AlbumService) {
  const router = Router({ mergeParams: true });
  router.use(sqlProtect);
  router.get('/photos', getDeliveryPhotos(service));
  router.post('/photos', postDeliveryPhoto(service));
  router.get('/photos/:photoId', getDeliveryPhoto(service));
  router.delete('/photos/:photoId', deleteDeliveryPhoto(service));
  return router;
}
