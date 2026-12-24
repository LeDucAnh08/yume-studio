import type { Response } from 'express';
import { integer, SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  createAdminFeedback,
  deleteFeedback,
  listFeedbacks,
  markFeedbackRead,
  updateAdminFeedback,
} from './feedback.service';

/** Lấy danh sách đánh giá phân trang kèm bộ lọc trạng thái đã đọc. */
export const getFeedbacks = handle(async (req: SqlRequest, res: Response) => {
  const page = integer(req.query.page ?? 1, 'Trang', 1, 100000);
  const limit = integer(req.query.limit ?? 20, 'Số dòng', 1, 100);
  const read = req.query.isRead === 'true' ? 1 : req.query.isRead === 'false' ? 0 : null;
  const result = await listFeedbacks(page, limit, read);
  sendResponse(res, 200, true, 'OK', result.data, {
    page,
    limit,
    total: result.total,
    totalRead: result.total - result.unread,
    totalUnread: result.unread,
  });
});

/** Cập nhật trạng thái đã đọc hoặc chưa đọc của một đánh giá. */
export const patchFeedbackRead = handle(async (req: SqlRequest, res: Response) => {
  if (req.body?.isRead !== undefined && typeof req.body.isRead !== 'boolean')
    throw new SqlProblem(400, 'Trạng thái đã đọc không hợp lệ.');
  if (req.body?.isPublished !== undefined && typeof req.body.isPublished !== 'boolean')
    throw new SqlProblem(400, 'Trạng thái xuất bản không hợp lệ.');
  if (
    req.body?.displayOrder !== undefined &&
    (!Number.isInteger(req.body.displayOrder) ||
      req.body.displayOrder < 0 ||
      req.body.displayOrder > 100000)
  )
    throw new SqlProblem(400, 'Thứ tự hiển thị không hợp lệ.');
  const result = await markFeedbackRead(
    actor(req),
    req.params.id,
    req.body?.isRead,
    req.body?.isPublished,
    req.body?.displayOrder,
  );
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

export const postFeedback = handle(async (req: SqlRequest, res: Response) => {
  const result = await createAdminFeedback(actor(req), req.body);
  sendResponse(res, 201, true, 'Đã thêm feedback', result);
});

export const putFeedback = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateAdminFeedback(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, 'Đã cập nhật feedback', result);
});

/** Xóa một đánh giá độc lập theo ID từ route param. */
export const removeFeedback = handle(async (req: SqlRequest, res: Response) => {
  await deleteFeedback(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa feedback');
});
