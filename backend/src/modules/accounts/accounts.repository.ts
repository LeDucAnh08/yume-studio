import type { SqlUnit } from '../../mysql/database';
import type { UserRow } from './accounts.dto';

export const publicColumns =
  'CAST(id AS CHAR) AS id,role_id,username,name,email,is_active,email_verified_at,notification_read_at,created_at,updated_at';

export async function resolveUserId(unit: SqlUnit, id: string): Promise<string> {
  return unit.resolve('users', id, ['users']);
}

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

export async function findUserByUsernameWithPassword(
  unit: SqlUnit,
  username: string,
): Promise<UserRow | null> {
  return unit.one<UserRow>(`SELECT ${publicColumns},password_hash FROM users WHERE username=?`, [
    username,
  ]);
}

export async function lockUserAccessById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id,role_id,is_active FROM users WHERE id=? FOR UPDATE', [id]);
}

export async function insertUser(unit: SqlUnit, row: Record<string, unknown>): Promise<string> {
  return unit.insert('users', row);
}

export async function updateUserById(
  unit: SqlUnit,
  id: string,
  row: Record<string, unknown>,
): Promise<number> {
  return unit.update('users', 'id', id, row);
}

export async function deleteUserById(unit: SqlUnit, id: string): Promise<number> {
  return unit.execute('DELETE FROM users WHERE id=?', [id]);
}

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

export async function findAllPhotographers(unit: SqlUnit): Promise<UserRow[]> {
  return unit.rows<UserRow>(
    `SELECT ${publicColumns} FROM users WHERE role_id=3 ORDER BY is_active DESC,name,username,id`,
  );
}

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

export async function findPendingPortfolioReviewPhotographers(unit: SqlUnit) {
  return unit.rows<{ photographer_id: string }>(
    "SELECT DISTINCT CAST(p.photographer_id AS CHAR) AS photographer_id FROM photographer_profiles p JOIN photographer_profile_contents c ON c.profile_id=p.id WHERE c.state='pending_review'",
  );
}

export async function findActiveRoles(unit: SqlUnit) {
  return unit.rows(
    'SELECT id AS _id,name,description FROM roles WHERE id IN (1,3,6,7) ORDER BY id',
  );
}
