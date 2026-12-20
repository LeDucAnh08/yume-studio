import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  getAdminOrStaffDashboard,
  getFinanceReport,
  getInventoryReport,
  getPhotographerDashboardData,
} from './analytics.service';

export const getPhotographerDashboard = handle(async (req: SqlRequest, res: Response) => {
  const result = await getPhotographerDashboardData(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

export const getDashboard = handle(async (req: SqlRequest, res: Response) => {
  const result = await getAdminOrStaffDashboard(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

export const getFinanceAnalytics = handle(async (req: SqlRequest, res: Response) => {
  const result = await getFinanceReport(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const getInventoryAnalytics = handle(async (req: SqlRequest, res: Response) => {
  const result = await getInventoryReport(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});
