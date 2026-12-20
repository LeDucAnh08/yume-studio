import type { SqlUnit } from '../../mysql/database';

export async function findFeedbackRows(
  unit: SqlUnit,
  read: 0 | 1 | null,
  limit: number,
  offset: number,
) {
  return unit.rows(
    'SELECT * FROM feedback WHERE (? IS NULL OR is_read=?) ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',
    [read, read, limit, offset],
  );
}

export async function countFeedbacks(unit: SqlUnit) {
  return unit.one('SELECT COUNT(*) AS total,SUM(is_read=0) AS unread FROM feedback');
}

export async function findFeedbackClassById(unit: SqlUnit, classId: string) {
  return unit.one('SELECT * FROM classYearbook WHERE id=?', [classId]);
}

export async function resolveFeedbackId(unit: SqlUnit, feedbackId: string) {
  return unit.resolve('feedback', feedbackId, ['feedbacks']);
}

export async function findFeedbackByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM feedback WHERE id=? FOR UPDATE', [id]);
}

export async function updateFeedbackById(unit: SqlUnit, id: string, row: Record<string, unknown>) {
  return unit.update('feedback', 'id', id, row);
}

export async function deleteFeedbackById(unit: SqlUnit, id: string) {
  return unit.execute('DELETE FROM feedback WHERE id=?', [id]);
}
