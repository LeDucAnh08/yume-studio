import type { SqlUnit } from '../../mysql/database';

/** Truy vấn bảng feedback có lọc theo trạng thái is_read và phân trang (LIMIT/OFFSET). */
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

/** Đếm tổng số bản ghi và số đánh giá chưa đọc (is_read=0) trong bảng feedback. */
export async function countFeedbacks(unit: SqlUnit) {
  return unit.one('SELECT COUNT(*) AS total,SUM(is_read=0) AS unread FROM feedback');
}

/** Tìm thông tin lớp kỷ yếu trong bảng classYearbook theo class_id của đánh giá. */
export async function findFeedbackClassById(unit: SqlUnit, classId: string) {
  return unit.one('SELECT * FROM classYearbook WHERE id=?', [classId]);
}

/** Quy đổi external ID đánh giá sang ID nội bộ của bảng feedback. */
export async function resolveFeedbackId(unit: SqlUnit, feedbackId: string) {
  return unit.resolve('feedback', feedbackId, ['feedbacks']);
}

/** Đọc và lock (FOR UPDATE) bản ghi đánh giá theo ID trong bảng feedback để cập nhật hoặc xóa. */
export async function findFeedbackByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM feedback WHERE id=? FOR UPDATE', [id]);
}

/** Cập nhật các cột của bản ghi trong bảng feedback theo ID. */
export async function updateFeedbackById(unit: SqlUnit, id: string, row: Record<string, unknown>) {
  return unit.update('feedback', 'id', id, row);
}

/** Xóa bản ghi khỏi bảng feedback theo ID. */
export async function deleteFeedbackById(unit: SqlUnit, id: string) {
  return unit.execute('DELETE FROM feedback WHERE id=?', [id]);
}

export async function findPublishedFeedbackRows(unit: SqlUnit, limit: number) {
  return unit.rows(
    'SELECT * FROM feedback WHERE is_published=1 ORDER BY display_order DESC,created_at DESC,id DESC LIMIT ?',
    [limit],
  );
}
