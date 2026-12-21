import type { SqlUnit } from '../../mysql/database';
import { publicColumns } from '../accounts/accounts.repository';
import type { UserRow } from './auth.dto';

/** Tìm bản ghi trong bảng users theo username kèm password_hash để xác thực đăng nhập. */
export async function findUserByUsernameWithPassword(
  unit: SqlUnit,
  username: string,
): Promise<UserRow | null> {
  return unit.one<UserRow>(`SELECT ${publicColumns},password_hash FROM users WHERE username=?`, [
    username,
  ]);
}

/** Lock FOR UPDATE bản ghi người dùng theo ID để kiểm tra role_id và is_active. */
export async function lockUserAccessById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id,role_id,is_active FROM users WHERE id=? FOR UPDATE', [id]);
}

/** Đối chiếu verification_token_hash còn hạn cho user đang active và cập nhật email_verified_at. */
export async function confirmEmailVerificationToken(
  unit: SqlUnit,
  userId: string,
  tokenHash: string,
): Promise<number> {
  return unit.execute(
    'UPDATE users SET email_verified_at=UTC_TIMESTAMP(3),verification_token_hash=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND is_active=1 AND verification_token_hash=? AND verification_expires_at>UTC_TIMESTAMP(3)',
    [userId, tokenHash],
  );
}
