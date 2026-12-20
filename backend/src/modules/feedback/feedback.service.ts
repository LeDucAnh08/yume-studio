import { readSql, transaction, SqlProblem } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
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

export async function markFeedbackRead(user: SqlActor, feedbackId: string, isRead?: boolean) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await resolveFeedbackId(unit, feedbackId);
    const row = await findFeedbackByIdForUpdate(unit, id);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    await updateFeedbackById(unit, id, {
      is_read: isRead ?? true,
      updated_at: new Date(),
    });
    return feedbackDto(unit, { ...row, is_read: isRead ?? true });
  });
}

export async function deleteFeedback(user: SqlActor, feedbackId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await resolveFeedbackId(unit, feedbackId);
    const row = await findFeedbackByIdForUpdate(unit, id);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    if (row.order_id)
      throw new SqlProblem(409, 'Đánh giá liên kết đơn không thể xóa qua màn hình cũ.');
    await deleteFeedbackById(unit, id);
  });
}
