import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  checkoutConceptSql,
  conceptCommandSql,
  getConceptAvailability,
  getConceptOrderById,
  getConceptPhotographerPortfolio,
  listConceptAvailableCostumes,
  listConceptCalendarHolds,
  listConceptOrders,
  listConceptStaffPhotographers,
} from './conceptOrders.service';

/** Lấy danh sách đơn chụp concept phân trang theo phân quyền và query filter. */
export const getConceptOrders = handle(async (req: SqlRequest, res: Response) => {
  const result = await listConceptOrders(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Tạo đơn đặt lịch chụp concept mới và giữ chỗ trong 15 phút. */
export const createConceptOrder = handle(async (req: SqlRequest, res: Response) => {
  const result = await checkoutConceptSql(actor(req), req.body, req.get('Idempotency-Key'));
  sendResponse(res, result.replay ? 200 : 201, true, 'Đang giữ chỗ 15 phút.', result.data);
});

/** Lấy danh sách thợ chụp đang hoạt động cho nhân viên điều phối. */
export const getConceptStaff = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listConceptStaffPhotographers());
});

/** Lấy danh sách các lịch giữ chỗ đơn concept đang còn hiệu lực. */
export const getConceptCalendarHolds = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listConceptCalendarHolds(actor(req)));
});

/** Lấy chi tiết một đơn chụp concept theo mã đơn. */
export const getConceptOrder = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getConceptOrderById(actor(req), String(req.params.id)));
});

/** Thực thi thao tác cập nhật trạng thái hoặc xử lý nghiệp vụ trên đơn concept. */
export const postConceptCommand = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'Đã cập nhật.',
    await conceptCommandSql(
      String(req.params.id),
      actor(req),
      String(req.params.operation),
      req.body,
      req.get('Idempotency-Key'),
    ),
  );
});

/** Lấy portfolio công khai của thợ chụp theo ID (không cache). */
export const getDiscoveryPhotographerPortfolio = handle(async (req: SqlRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  sendResponse(res, 200, true, 'OK', await getConceptPhotographerPortfolio(String(req.params.id)));
});

/** Kiểm tra các khung giờ và thợ chụp còn trống theo gói và ngày. */
export const getDiscoveryAvailability = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await getConceptAvailability(req.query.packageId, req.query.day),
  );
});

/** Lấy danh sách trang phục khả dụng theo gói concept và thời điểm bắt đầu. */
export const getDiscoveryCostumes = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await listConceptAvailableCostumes(req.query.packageId, req.query.startAt),
  );
});
