import type { Response } from 'express';
import { commandKey } from '../../mysql/commands';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { runYearbookAction } from './yearbookActions';
import {
  createYearbookBooking,
  getMemberIntakeContext,
  getYearbookBookingById,
  getYearbookWorkflowById,
  listYearbookBookings,
  listYearbookNotifications,
  listYearbookWorkflows,
  markYearbookNotificationsRead,
  releaseYearbookCostumeHold,
  replaceYearbookMembers,
  reviewYearbookBooking,
  submitMemberIntake,
} from './yearbook.service';

export const listWorkflow = handle(async (req: SqlRequest, res: Response) => {
  const result = await listYearbookWorkflows(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const getNotifications = handle(async (req: SqlRequest, res: Response) => {
  const rows = await listYearbookNotifications(actor(req));
  sendResponse(res, 200, true, 'OK', rows);
});

export const markNotificationsRead = handle(async (req: SqlRequest, res: Response) => {
  await markYearbookNotificationsRead(actor(req), req.body.at);
  sendResponse(res, 200, true, 'Đã đánh dấu đã đọc');
});

export const listBookings = handle(async (req: SqlRequest, res: Response) => {
  const result = await listYearbookBookings(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const createBooking = handle(async (req: SqlRequest, res: Response) => {
  const result = await createYearbookBooking(actor(req), req.body, req.get('Idempotency-Key'));
  sendResponse(
    res,
    result.created ? 201 : 200,
    true,
    result.created ? 'Đã gửi yêu cầu' : 'Yêu cầu đã được ghi nhận trước đó',
    { _id: result.id },
  );
});

export const getWorkflow = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'OK',
    await getYearbookWorkflowById(actor(req), req.params.id),
  );
});

export const postWorkflowAction = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'Đã cập nhật workflow.',
    await runYearbookAction(
      req.params.id,
      actor(req),
      req.body,
      req.get('Idempotency-Key') || '',
    ),
  );
});

export const postWorkflowMembers = handle(async (req: SqlRequest, res: Response) => {
  const dto = await replaceYearbookMembers(
    actor(req),
    req.params.id,
    req.body,
    req.get('Idempotency-Key'),
  );
  sendResponse(res, 200, true, 'Đã cập nhật danh sách học sinh.', dto);
});

export const patchBookingReview = handle(async (req: SqlRequest, res: Response) => {
  const result = await reviewYearbookBooking(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, result.message, result.data);
});

export const patchCostumeHoldRelease = handle(async (req: SqlRequest, res: Response) => {
  const data = await releaseYearbookCostumeHold(actor(req), req.params.id, req.body.note);
  sendResponse(res, 200, true, 'Đã bỏ giữ trang phục', data);
});

export const getBooking = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getYearbookBookingById(actor(req), req.params.id));
});

export const getMemberIntake = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getMemberIntakeContext(req.params.token));
});

export const postMemberIntake = handle(async (req: SqlRequest, res: Response) => {
  await submitMemberIntake(actor(req), req.params.token, req.body);
  sendResponse(res, 201, true, 'Đã nhận thông tin học sinh', { accepted: true });
});

export { commandKey };
