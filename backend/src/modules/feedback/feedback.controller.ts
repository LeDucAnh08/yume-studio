import type { Response } from 'express';
import { integer, SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { deleteFeedback, listFeedbacks, markFeedbackRead } from './feedback.service';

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
  const result = await markFeedbackRead(actor(req), req.params.id, req.body?.isRead);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

/** Xóa một đánh giá độc lập theo ID từ route param. */
export const removeFeedback = handle(async (req: SqlRequest, res: Response) => {
  await deleteFeedback(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa feedback');
});
