import { integer, readSql, transaction, SqlProblem } from '../../mysql/database';
import { text } from '../catalog/catalog.dto';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import { feedbackDto } from './feedback.dto';
import {
  countFeedbacks,
  deleteFeedbackById,
  findFeedbackByIdForUpdate,
  findFeedbackRows,
  resolveFeedbackId,
  updateFeedbackById,
} from './feedback.repository';

export { feedbackDto };

/** Lấy danh sách đánh giá phân trang cùng thống kê tổng số và số chưa đọc. */
export async function listFeedbacks(page: number, limit: number, read: 0 | 1 | null) {
  return readSql(async (unit) => {
    const rows = await findFeedbackRows(unit, read, limit, (page - 1) * limit);
    const counts = await countFeedbacks(unit);
    return {
      data: await Promise.all(rows.map((row) => feedbackDto(unit, row))),
      total: Number(counts!.total),
      unread: Number(counts!.unread || 0),
    };
  });
}

function feedbackAdminChanges(body: Record<string, any>, existing?: Record<string, any>) {
  const targetType = body.targetType ?? existing?.target_type ?? 'studio';
  if (!['studio', 'package', 'concept'].includes(targetType))
    throw new SqlProblem(400, 'Loại feedback không hợp lệ.');
  const rating =
    body.rating === undefined
      ? existing?.rating ?? null
      : body.rating === null
        ? null
        : integer(body.rating, 'Đánh giá', 1, 5);
  const comment = body.comment === undefined ? existing?.comment || '' : text(body.comment, 4000, false);
  const targetName =
    body.targetName === undefined ? existing?.target_name || '' : text(body.targetName, 255, false);
  const imageUrl =
    body.imageUrl === undefined ? existing?.image_url || '' : text(body.imageUrl, 2048, false);
  const displayOrder =
    body.displayOrder === undefined
      ? Number(existing?.display_order || 0)
      : integer(body.displayOrder, 'Thứ tự hiển thị', 0, 100000);
  return {
    target_type: targetType,
    target_name: targetName,
    target_id: body.targetId === undefined ? existing?.target_id || null : text(body.targetId, 64, false),
    rating,
    comment,
    content: body.content === undefined ? existing?.content || comment : text(body.content, 4000, false),
    suggestion: body.suggestion === undefined ? existing?.suggestion || null : text(body.suggestion, 4000, false),
    image_url: imageUrl || null,
    is_published:
      body.isPublished === undefined ? !!(existing?.is_published) : body.isPublished === true,
    display_order: displayOrder,
  };
}

/** Admin tạo feedback thủ công hoặc nhập feedback đã thu thập để hiển thị công khai. */
export async function createAdminFeedback(user: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const now = new Date();
    const changes = feedbackAdminChanges(body);
    const id = await unit.insert('feedback', {
      phone: body.phone ? text(body.phone, 40, false) : null,
      ...changes,
      is_read: true,
      submitted_at: now,
      created_at: now,
      updated_at: now,
    });
    const created = await findFeedbackByIdForUpdate(unit, id);
    if (!created) throw new SqlProblem(500, 'Không thể tải feedback vừa tạo.');
    return feedbackDto(unit, created);
  });
}

/** Admin sửa toàn bộ nội dung feedback, nguồn khách hoặc trạng thái xuất bản. */
export async function updateAdminFeedback(user: SqlActor, feedbackId: string, body: Record<string, any>) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await resolveFeedbackId(unit, feedbackId);
    const row = await findFeedbackByIdForUpdate(unit, id);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    const changes = feedbackAdminChanges(body, row);
    await updateFeedbackById(unit, id, { ...changes, updated_at: new Date() });
    return feedbackDto(unit, { ...row, ...changes });
  });
}

/** Đánh dấu trạng thái đã đọc cho một đánh giá trong transaction. */
export async function markFeedbackRead(
  user: SqlActor,
  feedbackId: string,
  isRead?: boolean,
  isPublished?: boolean,
  displayOrder?: number,
) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await resolveFeedbackId(unit, feedbackId);
    const row = await findFeedbackByIdForUpdate(unit, id);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    const changes: Record<string, unknown> = {
      is_read: isRead ?? !!row.is_read,
      updated_at: new Date(),
    };
    if (isPublished !== undefined) changes.is_published = isPublished;
    if (displayOrder !== undefined) changes.display_order = displayOrder;
    await updateFeedbackById(unit, id, changes);
    return feedbackDto(unit, { ...row, ...changes });
  });
}

/** Xóa đánh giá độc lập của admin (role 1), chặn lỗi 409 nếu đánh giá đã gắn với order_id. */
export async function deleteFeedback(user: SqlActor, feedbackId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await resolveFeedbackId(unit, feedbackId);
    const row = await findFeedbackByIdForUpdate(unit, id);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    await deleteFeedbackById(unit, id);
  });
}
