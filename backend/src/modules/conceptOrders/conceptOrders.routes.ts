import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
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

export function conceptDiscoveryRoutes() {
  const router = Router();
  router.use(sqlProtect);
  router.get('/photographers/:id', getDiscoveryPhotographerPortfolio);
  router.get('/availability', getDiscoveryAvailability);
  router.get('/costumes', getDiscoveryCostumes);
  return router;
}
