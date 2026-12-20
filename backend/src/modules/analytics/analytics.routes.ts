import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import { roles } from '../../mysql/http';
import {
  getDashboard,
  getFinanceAnalytics,
  getInventoryAnalytics,
  getPhotographerDashboard,
} from './analytics.controller';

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
