import bcrypt from 'bcryptjs';
import { readSql, transaction, SqlProblem } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { normalizeUsername, trimmedText } from '../../utils/input';
import { ACTIVE_ROLES, lockActor, passwordInput } from '../auth/auth.service';
import { publicUser, userDto, type UserRow } from './accounts.dto';
import {
  deleteUserById,
  findActiveRoles,
  findAllPhotographers,
  findPendingPortfolioReviewPhotographers,
  findPhotographerScheduleStats,
  findUsersByFilter,
  insertUser,
  loadUser,
  resolveUserId,
  updateUserById,
} from './accounts.repository';

export { loadUser, publicUser, userDto, type UserRow };

/** Kiểm tra và trích xuất đúng một mã vai trò hợp lệ từ đầu vào. */
export function oneRole(value: unknown): 1 | 3 | 6 | 7 {
  if (!Array.isArray(value) || value.length !== 1 || !ACTIVE_ROLES.includes(value[0]))
    throw new SqlProblem(400, 'Chọn đúng một vai trò hợp lệ cho tài khoản.');
  return value[0];
}

/** Truy vấn danh sách người dùng theo bộ lọc SQL và chuyển sang public DTO (ẩn sqlId). */
export async function listUsersByFilter(filter: string, values: unknown[] = []) {
  return readSql(async (unit) =>
    Promise.all(
      (await findUsersByFilter(unit, filter, values)).map(async (row) =>
        publicUser(await userDto(unit, row)),
      ),
    ),
  );
}

/** Lấy danh sách thợ chụp ảnh kèm trạng thái duyệt hồ sơ và thống kê lịch chụp. */
export async function listManagedPhotographers() {
  const day = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  return readSql(async (unit) => {
    const people = await findAllPhotographers(unit);
    const stats = await findPhotographerScheduleStats(unit, day);
    const pendingReviews = await findPendingPortfolioReviewPhotographers(unit);
    const pendingSet = new Set(pendingReviews.map((row) => String(row.photographer_id)));
    const byId = new Map(stats.map((row) => [String(row.user_id), row]));
    return Promise.all(
      people.map(async (person) => {
        const value = byId.get(String(person.id));
        return {
          ...publicUser(await userDto(unit, person)),
          portfolioPendingReview: pendingSet.has(String(person.id)),
          scheduleStats: {
            total: Number(value?.total || 0),
            upcoming: Number(value?.upcoming || 0),
            completed: Number(value?.completed || 0),
          },
        };
      }),
    );
  });
}

/** Lấy public DTO của một người dùng theo ID (ném lỗi 404 nếu không tìm thấy). */
export async function getUserById(id: string) {
  return readSql(async (unit) => {
    const row = await loadUser(unit, id);
    if (!row) throw new SqlProblem(404, 'Not found');
    return publicUser(await userDto(unit, row));
  });
}

/** Tạo mới hoặc cập nhật tài khoản trong bảng users (chỉ admin role 1, chạy trong transaction với lockActor). */
export async function saveManagedUser(
  currentActor: SqlActor,
  editing: boolean,
  targetParamId: string | undefined,
  body: Record<string, any>,
) {
  const username = normalizeUsername(body.username),
    name = trimmedText(body.name ?? '', 100, false),
    role = oneRole(body.roles);
  if (!username || name === null || typeof (body.isActive ?? true) !== 'boolean')
    throw new SqlProblem(400, 'Thông tin tài khoản hoặc vai trò không hợp lệ');
  const hash =
    body.password !== undefined && body.password !== ''
      ? await bcrypt.hash(passwordInput(body.password), 12)
      : undefined;
  if (!editing && !hash) throw new SqlProblem(400, 'Nhập mật khẩu cho tài khoản mới.');
  return transaction(async (unit) => {
    const targetId = editing ? await resolveUserId(unit, targetParamId!) : null;
    await lockActor(unit, currentActor, [1], targetId ? [targetId] : []);
    const row = targetId ? await loadUser(unit, targetId) : null;
    if (editing && !row) throw new SqlProblem(404, 'Not found');
    const values = {
      username,
      name: name || null,
      role_id: role,
      is_active: body.isActive ?? true,
      password_hash: hash,
      updated_at: new Date(),
    };
    const id = row?.id || (await insertUser(unit, { ...values, created_at: new Date() }));
    if (row) await updateUserById(unit, id, values);
    return publicUser(await userDto(unit, (await loadUser(unit, id))!));
  });
}

/** Xóa tài khoản trong bảng users (chỉ admin role 1, chạy trong transaction, chặn tự xóa tài khoản đang đăng nhập; tài khoản đã có dữ liệu liên quan trả 409 kèm lý do). */
export async function deleteManagedUser(currentActor: SqlActor, targetParamId: string) {
  await transaction(async (unit) => {
    const target = await resolveUserId(unit, targetParamId);
    await lockActor(unit, currentActor, [1], [target]);
    const row = await loadUser(unit, target);
    if (!row) throw new SqlProblem(404, 'Not found');
    if (row.id === currentActor.sqlId)
      throw new SqlProblem(409, 'Không thể xoá tài khoản đang đăng nhập');
    try {
      await deleteUserById(unit, row.id);
    } catch (error) {
      if ((error as { code?: string }).code === 'ER_ROW_IS_REFERENCED_2')
        throw new SqlProblem(
          409,
          'Tài khoản đã có đơn, lịch chụp hoặc dữ liệu liên quan nên không xóa được. Hãy vô hiệu hóa tài khoản (bỏ chọn “Đang hoạt động” khi sửa) thay vì xóa.',
        );
      throw error;
    }
  });
}

/** Lấy danh sách các vai trò đang hoạt động của hệ thống. */
export async function listActiveRoles() {
  return readSql((unit) => findActiveRoles(unit));
}
