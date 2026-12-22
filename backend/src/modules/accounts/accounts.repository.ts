import type { SqlUnit } from '../../mysql/database';
import type { UserRow } from './accounts.dto';

export const publicColumns =
  'CAST(id AS CHAR) AS id,role_id,username,name,email,is_active,email_verified_at,notification_read_at,created_at,updated_at';

/** Resolve SQL ID người dùng trong bảng users từ external ID hoặc ID nội bộ. */
export async function resolveUserId(unit: SqlUnit, id: string): Promise<string> {
  return unit.resolve('users', id, ['users']);
}

/** Truy vấn bản ghi trong bảng users theo ID, hỗ trợ lock FOR UPDATE hoặc lấy thêm password_hash. */
export async function loadUser(
  unit: SqlUnit,
  id: string,
  options: { lock?: boolean; password?: boolean } = {},
): Promise<UserRow | null> {
  const resolved = await unit.resolve('users', id, ['users']);
  return unit.one<UserRow>(
    `SELECT ${publicColumns}${options.password ? ',password_hash' : ''} FROM users WHERE id=?${options.lock ? ' FOR UPDATE' : ''}`,
    [resolved],
  );
}

/** Thêm mới bản ghi người dùng vào bảng users và trả về ID vừa tạo. */
export async function insertUser(unit: SqlUnit, row: Record<string, unknown>): Promise<string> {
  return unit.insert('users', row);
}

/** Cập nhật thông tin bản ghi người dùng theo ID. */
export async function updateUserById(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
): Promise<number> {
  return unit.update('users', 'id', id, row);
}

/** Xóa bản ghi người dùng khỏi bảng users theo ID. */
export async function deleteUserById(unit: SqlUnit, id: string): Promise<number> {
  return unit.execute('DELETE FROM users WHERE id=?', [id]);
}

/** Truy vấn danh sách người dùng theo điều kiện lọc SQL. */
export async function findUsersByFilter(
  unit: SqlUnit,
  filter: string,
  values: unknown[] = [],
): Promise<UserRow[]> {
  return unit.rows<UserRow>(
    `SELECT ${publicColumns} FROM users ${filter} ORDER BY username,id`,
    values,
  );
}

/** Lấy toàn bộ danh sách tài khoản thợ chụp ảnh sắp xếp theo trạng thái hoạt động. */
export async function findAllPhotographers(unit: SqlUnit): Promise<UserRow[]> {
  return unit.rows<UserRow>(
    `SELECT ${publicColumns} FROM users WHERE role_id=3 ORDER BY is_active DESC,name,username,id`,
  );
}

/** Thống kê tổng số lịch, lịch sắp tới (từ ngày day) và lịch đã hoàn thành theo từng thợ từ schedules/schedule_crew (trừ lịch cancelled). */
export async function findPhotographerScheduleStats(unit: SqlUnit, day: string) {
  return unit.rows<{
    user_id: string;
    total: number;
    upcoming: number;
    completed: number;
  }>(
    "SELECT sc.user_id,COUNT(DISTINCT s.id) AS total,COUNT(DISTINCT CASE WHEN s.status<>'completed' AND s.shoot_date>=? THEN s.id END) AS upcoming,COUNT(DISTINCT CASE WHEN s.status='completed' THEN s.id END) AS completed FROM schedule_crew sc JOIN schedules s ON s.id=sc.schedule_id WHERE s.status<>'cancelled' GROUP BY sc.user_id",
    [day],
  );
}

/** Tìm ID các thợ chụp ảnh đang có hồ sơ năng lực chờ duyệt. */
export async function findPendingPortfolioReviewPhotographers(unit: SqlUnit) {
  return unit.rows<{ photographer_id: string }>(
    "SELECT DISTINCT CAST(p.photographer_id AS CHAR) AS photographer_id FROM photographer_profiles p JOIN photographer_profile_contents c ON c.profile_id=p.id WHERE c.state='pending_review'",
  );
}

/** Lấy danh sách các vai trò đang được sử dụng trong hệ thống. */
export async function findActiveRoles(unit: SqlUnit) {
  return unit.rows(
    'SELECT id AS _id,name,description FROM roles WHERE id IN (1,3,6,7) ORDER BY id',
  );
}
