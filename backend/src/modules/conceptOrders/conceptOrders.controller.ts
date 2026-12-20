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

export const getConceptOrders = handle(async (req: SqlRequest, res: Response) => {
  const result = await listConceptOrders(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const createConceptOrder = handle(async (req: SqlRequest, res: Response) => {
  const result = await checkoutConceptSql(actor(req), req.body, req.get('Idempotency-Key'));
  sendResponse(res, result.replay ? 200 : 201, true, 'Đang giữ chỗ 15 phút.', result.data);
});

export const getConceptStaff = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listConceptStaffPhotographers());
});

export const getConceptCalendarHolds = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listConceptCalendarHolds(actor(req)));
});

export const getConceptOrder = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await getConceptOrderById(actor(req), String(req.params.id)),
  );
});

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

export const getDiscoveryPhotographerPortfolio = handle(async (req: SqlRequest, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  sendResponse(
    res,
    200,
    true,
    'OK',
    await getConceptPhotographerPortfolio(String(req.params.id)),
  );
});

export const getDiscoveryAvailability = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await getConceptAvailability(req.query.packageId, req.query.day),
  );
});

export const getDiscoveryCostumes = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await listConceptAvailableCostumes(req.query.packageId, req.query.startAt),
  );
});
