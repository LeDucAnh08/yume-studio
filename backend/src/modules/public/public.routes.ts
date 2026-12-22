import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  getAvailability,
  getPublicCostumes,
  getPublicCostumeTypes,
  getPublicCustomer,
  getPublicPackageCostumes,
  getPublicPackageDetail,
  getPublicPackages,
  getPublicScheduleByCustomer,
  getPublicStudents,
  getRentalPolicy,
  portfolioStats,
  postPublicFeedback,
  postPublicStudent,
} from './public.controller';

/** Khai báo các route public API và cổng tra cứu lớp học (các route sau /portfolio-stats dùng middleware sqlProtect). */
export function publicRoutes() {
  const router = Router();
  router.get('/portfolio-stats', portfolioStats);
  router.use(sqlProtect);
  router.get('/rental-policy', getRentalPolicy);
  router.get('/costume-types', getPublicCostumeTypes);
  router.get('/costumes', getPublicCostumes);
  router.get('/packages', getPublicPackages);
  router.get('/packages/:id', getPublicPackageDetail);
  router.get('/packages/:id/costumes', getPublicPackageCostumes);
  router.get('/customers/:id', getPublicCustomer);
  router.get('/students', getPublicStudents);
  router.post('/students', postPublicStudent);
  router.get('/schedules/customer/:customer', getPublicScheduleByCustomer);
  router.post('/feedback', postPublicFeedback);
  return router;
}

/** Khai báo route kiểm tra lịch rảnh thợ chụp dành cho Admin và Sale (role 1, 7). */
export function availabilityRoutes() {
  const router = Router();
  router.use(sqlProtect, roles(1, 7));
  router.get('/availability', getAvailability);
  return router;
}
