import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { rentalPolicy } from '../rentals/rentalStore';
import { sendResponse } from '../../utils/response';
import {
  countPublicStudents,
  createPublicStudent,
  getPortfolioStats,
  getPublicCustomerInfo,
  getPublicCustomerSchedule,
  getPublicPackage,
  listPhotographerAvailability,
  listPublicCostumes,
  listPublicCostumeTypes,
  listPublicPackageCostumes,
  listPublicPackages,
  submitPublicFeedback,
} from './public.service';

export const portfolioStats = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPortfolioStats());
});

export const getRentalPolicy = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', rentalPolicy());
});

export const getPublicCostumeTypes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublicCostumeTypes());
});

export const getPublicCostumes = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await listPublicCostumes(req.query as Record<string, any>),
  );
});

export const getPublicPackages = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublicPackages());
});

export const getPublicPackageDetail = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicPackage(req.params.id));
});

export const getPublicPackageCostumes = handle(async (req: SqlRequest, res: Response) => {
  const data = await listPublicPackageCostumes(req.params.id, req.query.startAt, req.query.endAt);
  sendResponse(res, 200, true, 'OK', data);
});

export const getPublicCustomer = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicCustomerInfo(req.params.id, req.query.access));
});

export const getPublicStudents = handle(async (req: SqlRequest, res: Response) => {
  const total = await countPublicStudents(req.query.customer, req.query.access);
  sendResponse(res, 200, true, 'OK', [], { total, page: 1, limit: 0 });
});

export const postPublicStudent = handle(async (req: SqlRequest, res: Response) => {
  const result = await createPublicStudent(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo học sinh thành công', result);
});

export const getPublicScheduleByCustomer = handle(async (req: SqlRequest, res: Response) => {
  const result = await getPublicCustomerSchedule(req.params.customer, req.query.access);
  sendResponse(res, 200, true, 'OK', result);
});

export const postPublicFeedback = handle(async (req: SqlRequest, res: Response) => {
  const id = await submitPublicFeedback(actor(req), req.body);
  sendResponse(res, 201, true, 'Đã nhận đánh giá.', { _id: id });
});

export const getAvailability = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPhotographerAvailability(
    req.query.startAt,
    req.query.endAt,
    req.query.bookingId,
  );
  sendResponse(res, 200, true, 'OK', result);
});
