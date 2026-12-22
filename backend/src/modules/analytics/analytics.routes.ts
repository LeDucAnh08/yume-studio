import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  getDashboard,
  getFinanceAnalytics,
  getInventoryAnalytics,
  getPhotographerDashboard,
} from './analytics.controller';

/** Khởi tạo các router Express cho dashboard (role 1, 3) và báo cáo tài chính, tồn kho (role 1). */
export function analyticsRoutes() {
  const dashboard = Router(),
    reports = Router();
  dashboard.use(sqlProtect);
  reports.use(sqlProtect, roles(1));

  dashboard.get('/photographer', roles(3), getPhotographerDashboard);
  dashboard.get('/', roles(1, 3), getDashboard);

  reports.get('/finance', getFinanceAnalytics);
  reports.get('/inventory', getInventoryAnalytics);

  return { dashboard, reports };
}
