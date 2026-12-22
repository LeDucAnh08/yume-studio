import type { SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';

export type UserRow = {
  id: string;
  role_id: 1 | 3 | 6 | 7;
  username: string;
  name: string | null;
  email: string | null;
  password_hash: string;
  is_active: number;
  email_verified_at: Date | null;
  notification_read_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

/** Chuyển đổi bản ghi người dùng từ SQL sang đối tượng DTO nội bộ. */
export async function userDto(
  unit: SqlUnit,
  row: UserRow,
): Promise<SqlActor & { createdAt: Date; updatedAt: Date }> {
  return {
    _id: await unit.external('users', String(row.id), 'users'),
    sqlId: String(row.id),
    username: row.username,
    name: row.name || undefined,
    roles: [row.role_id],
    isActive: !!row.is_active,
    email: row.email || undefined,
    emailVerifiedAt: row.email_verified_at || undefined,
    notificationReadAt: row.notification_read_at || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Loại bỏ trường sqlId nội bộ để trả về thông tin người dùng công khai. */
export const publicUser = (user: SqlActor) => {
  const { sqlId: _internal, ...result } = user;
  return result;
};
