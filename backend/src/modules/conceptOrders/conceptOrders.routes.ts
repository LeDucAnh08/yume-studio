import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { createRateLimit } from '../../middleware/authRateLimit';
import {
  createConceptOrder,
  getConceptCalendarHolds,
  getConceptOrder,
  getConceptOrders,
  getConceptStaff,
  getDiscoveryAvailability,
  getDiscoveryCostumes,
  getDiscoveryPhotographerPortfolio,
  postConceptCommand,
} from './conceptOrders.controller';

/** Khởi tạo router quản lý đơn hàng chụp concept và các thao tác nghiệp vụ. */
export function conceptOrderRoutes() {
  const router = Router();
  router.use(
    sqlProtect,
    createRateLimit({ limit: 180, windowMs: 60000, message: 'Thử lại sau một phút.' }),
  );
  router.get('/', getConceptOrders);
  router.post('/', roles(6), createConceptOrder);
  router.get('/staff', roles(1, 7), getConceptStaff);
  router.get('/calendar-holds', roles(1, 3, 7), getConceptCalendarHolds);
  router.get('/:id', getConceptOrder);
  router.post('/:id/:operation', postConceptCommand);
  return router;
}

/** Khởi tạo router tra cứu thông tin khả dụng, thợ chụp và trang phục cho concept. */
export function conceptDiscoveryRoutes() {
  const router = Router();
  router.use(sqlProtect);
  router.get('/photographers/:id', getDiscoveryPhotographerPortfolio);
  router.get('/availability', getDiscoveryAvailability);
  router.get('/costumes', getDiscoveryCostumes);
  return router;
}
