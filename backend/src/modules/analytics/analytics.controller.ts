import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  getAdminOrStaffDashboard,
  getFinanceReport,
  getInventoryReport,
  getPhotographerDashboardData,
} from './analytics.service';

/** Trả về dữ liệu dashboard công việc và lịch chụp cho photographer theo query filter. */
export const getPhotographerDashboard = handle(async (req: SqlRequest, res: Response) => {
  const result = await getPhotographerDashboardData(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

/** Trả về dữ liệu dashboard thu chi, lớp học và lịch chụp cho admin hoặc staff. */
export const getDashboard = handle(async (req: SqlRequest, res: Response) => {
  const result = await getAdminOrStaffDashboard(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

/** Trả về báo cáo tài chính phân trang theo query filter. */
export const getFinanceAnalytics = handle(async (req: SqlRequest, res: Response) => {
  const result = await getFinanceReport(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Trả về báo cáo công suất và tồn kho trang phục phân trang theo query filter. */
export const getInventoryAnalytics = handle(async (req: SqlRequest, res: Response) => {
  const result = await getInventoryReport(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});
