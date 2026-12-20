import { readSql, transaction, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
import { classDto } from '../staff/staffData.service';

export async function feedbackDto(unit: SqlUnit, row: Record<string, any>) {
  const cls = row.class_id
    ? await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.class_id])
    : null;
  return {
    _id: await unit.external('feedback', row.id, 'feedbacks'),
    customer: cls ? await classDto(unit, cls) : null,
    phone: row.phone,
    crewFeedback: row.crew_rating
      ? { rating: row.crew_rating, description: row.crew_description }
      : undefined,
    albumFeedback: row.album_rating
      ? { rating: row.album_rating, description: row.album_description }
      : undefined,
    rating: row.rating,
    comment: row.comment,
    content: row.content,
    suggestion: row.suggestion,
    isRead: !!row.is_read,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listFeedbacks(page: number, limit: number, read: 0 | 1 | null) {
  return readSql(async (unit) => {
    const rows = await unit.rows(
      'SELECT * FROM feedback WHERE (? IS NULL OR is_read=?) ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',
      [read, read, limit, (page - 1) * limit],
    );
    const counts = await unit.one(
      'SELECT COUNT(*) AS total,SUM(is_read=0) AS unread FROM feedback',
    );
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
    const id = await unit.resolve('feedback', feedbackId, ['feedbacks']);
    const row = await unit.one('SELECT * FROM feedback WHERE id=? FOR UPDATE', [id]);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    await unit.update('feedback', 'id', id, {
      is_read: isRead ?? true,
      updated_at: new Date(),
    });
    return feedbackDto(unit, { ...row, is_read: isRead ?? true });
  });
}

export async function deleteFeedback(user: SqlActor, feedbackId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, user, [1]);
    const id = await unit.resolve('feedback', feedbackId, ['feedbacks']);
    const row = await unit.one('SELECT * FROM feedback WHERE id=? FOR UPDATE', [id]);
    if (!row) throw new SqlProblem(404, 'Không tìm thấy đánh giá.');
    if (row.order_id)
      throw new SqlProblem(409, 'Đánh giá liên kết đơn không thể xóa qua màn hình cũ.');
    await unit.execute('DELETE FROM feedback WHERE id=?', [id]);
  });
}
