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

/** Trả về danh sách workflow kỷ yếu phân trang theo quyền actor và query filter. */
export const listWorkflow = handle(async (req: SqlRequest, res: Response) => {
  const result = await listYearbookWorkflows(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Trả về danh sách thông báo đơn kỷ yếu của actor hiện tại. */
export const getNotifications = handle(async (req: SqlRequest, res: Response) => {
  const rows = await listYearbookNotifications(actor(req));
  sendResponse(res, 200, true, 'OK', rows);
});

/** Đánh dấu đã đọc thông báo kỷ yếu đến mốc thời gian trong body.at. */
export const markNotificationsRead = handle(async (req: SqlRequest, res: Response) => {
  await markYearbookNotificationsRead(actor(req), req.body.at);
  sendResponse(res, 200, true, 'Đã đánh dấu đã đọc');
});

/** Trả về danh sách booking kỷ yếu chi tiết có phân trang theo query filter. */
export const listBookings = handle(async (req: SqlRequest, res: Response) => {
  const result = await listYearbookBookings(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Tạo booking kỷ yếu mới từ payload và Idempotency-Key (trả 201 hoặc 200 nếu trùng key). */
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

/** Lấy chi tiết workflow kỷ yếu theo req.params.id. */
export const getWorkflow = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getYearbookWorkflowById(actor(req), req.params.id));
});

/** Thực thi action chuyển trạng thái trên workflow kỷ yếu theo req.params.id và Idempotency-Key. */
export const postWorkflowAction = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'Đã cập nhật workflow.',
    await runYearbookAction(req.params.id, actor(req), req.body, req.get('Idempotency-Key') || ''),
  );
});

/** Thay thế toàn bộ danh sách học sinh của workflow kỷ yếu theo Idempotency-Key. */
export const postWorkflowMembers = handle(async (req: SqlRequest, res: Response) => {
  const dto = await replaceYearbookMembers(
    actor(req),
    req.params.id,
    req.body,
    req.get('Idempotency-Key'),
  );
  sendResponse(res, 200, true, 'Đã cập nhật danh sách học sinh.', dto);
});

/** Duyệt hoặc từ chối booking kỷ yếu theo req.params.id. */
export const patchBookingReview = handle(async (req: SqlRequest, res: Response) => {
  const result = await reviewYearbookBooking(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, result.message, result.data);
});

/** Giải phóng costume hold giai đoạn intake của booking kỷ yếu và lưu lý do. */
export const patchCostumeHoldRelease = handle(async (req: SqlRequest, res: Response) => {
  const data = await releaseYearbookCostumeHold(actor(req), req.params.id, req.body.note);
  sendResponse(res, 200, true, 'Đã bỏ giữ trang phục', data);
});

/** Lấy chi tiết booking kỷ yếu theo req.params.id. */
export const getBooking = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getYearbookBookingById(actor(req), req.params.id));
});

/** Lấy ngữ cảnh gói, lớp và trang phục cho form học sinh tự nhập qua token. */
export const getMemberIntake = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getMemberIntakeContext(req.params.token));
});

/** Tiếp nhận thông tin học sinh tự nộp qua token và trả về 201. */
export const postMemberIntake = handle(async (req: SqlRequest, res: Response) => {
  await submitMemberIntake(actor(req), req.params.token, req.body);
  sendResponse(res, 201, true, 'Đã nhận thông tin học sinh', { accepted: true });
});

export { commandKey };
