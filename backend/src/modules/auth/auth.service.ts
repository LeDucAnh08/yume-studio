import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import { readSql, transaction, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { normalizeUsername, trimmedText } from '../../utils/input';
import { insertUser, loadUser, updateUserById } from '../accounts/accounts.repository';
import { requestSqlEmailVerification } from '../notifications/email.service';
import { publicUser, userDto } from './auth.dto';
import {
  confirmEmailVerificationToken,
  findUserByUsernameWithPassword,
  lockUserAccessById,
} from './auth.repository';

export const ACTIVE_ROLES = [1, 3, 6, 7] as const;

/** Kiểm tra tính hợp lệ của mật khẩu đầu vào (tối thiểu 8 ký tự, tối đa 72 byte). */
export function passwordInput(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || Buffer.byteLength(value, 'utf8') > 72)
    throw new SqlProblem(400, 'Mật khẩu từ 8 ký tự và tối đa 72 byte.');
  return value;
}

/** Chuẩn hóa và kiểm tra định dạng địa chỉ email đầu vào. */
export function normalizedEmail(value: unknown): string | null {
  if (value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new SqlProblem(400, 'Nhập địa chỉ email hợp lệ.');
  const email = value.trim().toLowerCase();
  if (
    email.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(email) ||
    email.includes('..') ||
    email.startsWith('.') ||
    email.includes('.@')
  )
    throw new SqlProblem(400, 'Nhập địa chỉ email hợp lệ.');
  return email;
}

/** Lock FOR UPDATE tài khoản hiện tại và các user liên quan theo thứ tự ID tăng dần, kiểm tra is_active và quyền trong allowed (lỗi 403 nếu không đạt). */
export async function lockActor(
  unit: SqlUnit,
  current: SqlActor,
  allowed: readonly number[] = ACTIVE_ROLES,
  otherUsers: string[] = [],
): Promise<SqlActor> {
  const ids = [...new Set([current.sqlId, ...otherUsers])].sort((a, b) =>
    BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0,
  );
  let row: Record<string, any> | null = null;
  for (const id of ids) {
    const locked = await lockUserAccessById(unit, id);
    if (id === current.sqlId) row = locked;
  }
  if (!row || !row.is_active || !allowed.includes(row.role_id))
    throw new SqlProblem(403, 'Quyền tài khoản đã thay đổi. Vui lòng đăng nhập lại.');
  return { ...current, roles: [row.role_id] };
}

/** Ký JWT đăng nhập với payload chứa ID người dùng và thời hạn từ JWT_EXPIRES_IN. */
export const signToken = (id: string) =>
  jwt.sign({ id }, process.env.JWT_SECRET as string, {
    expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as jwt.SignOptions['expiresIn'],
  });

/** Xác thực Bearer JWT từ header, kiểm tra user còn active thuộc ACTIVE_ROLES và trả về SqlActor (lỗi 401 nếu không hợp lệ). */
export async function authenticate(header?: string): Promise<SqlActor> {
  if (!header?.startsWith('Bearer ')) throw new SqlProblem(401, 'Not authenticated');
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET as string);
    if (typeof payload === 'string' || typeof payload.id !== 'string')
      throw new SqlProblem(401, 'Phiên đăng nhập không hợp lệ.');
    const user = await readSql(async (unit) => {
      const row = await loadUser(unit, payload.id);
      if (!row || !row.is_active || !ACTIVE_ROLES.includes(row.role_id)) return null;
      return userDto(unit, row);
    });
    if (!user) throw new SqlProblem(401, 'Tài khoản không tồn tại hoặc không hoạt động.');
    return user;
  } catch (error) {
    if (
      error instanceof jwt.JsonWebTokenError ||
      error instanceof jwt.TokenExpiredError ||
      (error instanceof SqlProblem && [400, 401, 404].includes(error.status))
    )
      throw new SqlProblem(401, 'Invalid or expired token');
    throw error;
  }
}

/** Middleware bảo vệ route bằng Bearer token và gắn thông tin actor vào request. */
export const sqlProtect: RequestHandler = (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = req.headers.authorization;
  if (!token?.startsWith('Bearer ')) {
    res.status(401).json({ message: 'Not authenticated' });
    return;
  }
  authenticate(token)
    .then((user) => {
      (req as typeof req & { actor: SqlActor }).actor = user;
      next();
    })
    .catch((error) => {
      if (error instanceof SqlProblem && error.status === 401) {
        res.status(401).json({ message: 'Invalid or expired token' });
        return;
      }
      next(error);
    });
};

/** Đăng ký tài khoản khách hàng mới (role_id=6, is_active=1) vào bảng users với mật khẩu hash bcrypt. */
export async function registerCustomer(body: Record<string, any>) {
  const username = normalizeUsername(body.username),
    name = trimmedText(body.name, 100);
  if (!username) throw new SqlProblem(400, 'Tên đăng nhập gồm 3–40 chữ, số hoặc ._-.');
  if (!name)
    throw new SqlProblem(400, 'Họ tên phải có từ 1 đến 100 ký tự và không chỉ gồm khoảng trắng.');
  const email = normalizedEmail(body.email);
  if (!email) throw new SqlProblem(400, 'Vui lòng nhập email.');
  const hash = await bcrypt.hash(passwordInput(body.password), 12);
  await transaction((unit) =>
    insertUser(unit, {
      username,
      name,
      password_hash: hash,
      email,
      role_id: 6,
      is_active: 1,
      created_at: new Date(),
      updated_at: new Date(),
    }),
  );
}

/** Xác thực username/password (bcrypt), kiểm tra tài khoản active và trả về JWT cùng public DTO (lỗi 401 nếu sai). */
export async function loginAccount(body: Record<string, any>) {
  const username = normalizeUsername(body.username);
  if (
    !username ||
    typeof body.password !== 'string' ||
    Buffer.byteLength(body.password, 'utf8') > 72
  )
    throw new SqlProblem(401, 'Invalid credentials');
  const found = await readSql(async (unit) => {
    const row = await findUserByUsernameWithPassword(unit, username);
    if (
      !row ||
      !row.is_active ||
      !ACTIVE_ROLES.includes(row.role_id) ||
      !(await bcrypt.compare(body.password, row.password_hash))
    )
      return null;
    return userDto(unit, row);
  });
  if (!found) throw new SqlProblem(401, 'Invalid credentials');
  return { token: signToken(found._id), user: publicUser(found) };
}

/** Đổi mật khẩu của user hiện tại trong transaction (lock FOR UPDATE, kiểm tra currentPassword trước khi hash mật khẩu mới). */
export async function changeOwnPassword(user: SqlActor, body: Record<string, any>) {
  const next = passwordInput(body.newPassword);
  if (typeof body.currentPassword !== 'string')
    throw new SqlProblem(400, 'Nhập mật khẩu hiện tại.');
  await transaction(async (unit) => {
    const row = await loadUser(unit, user._id, { lock: true, password: true });
    if (!row || !row.is_active || !(await bcrypt.compare(body.currentPassword, row.password_hash)))
      throw new SqlProblem(400, 'Mật khẩu hiện tại không đúng');
    await updateUserById(unit, row.id, {
      password_hash: await bcrypt.hash(next, 12),
      updated_at: new Date(),
    });
  });
}

/** Cập nhật họ tên hiển thị cho người dùng đang đăng nhập. */
export async function updateOwnProfile(user: SqlActor, rawName: unknown) {
  const name = trimmedText(rawName, 100);
  if (!name) throw new SqlProblem(400, 'Họ tên phải có từ 1 đến 100 ký tự');
  const updated = await transaction(async (unit) => {
    await lockActor(unit, user);
    await updateUserById(unit, user.sqlId, { name, updated_at: new Date() });
    return userDto(unit, (await loadUser(unit, user._id))!);
  });
  return publicUser(updated);
}

/** Khởi tạo yêu cầu gửi email xác minh cho người dùng đang đăng nhập. */
export async function requestOwnEmailVerification(user: SqlActor, email: unknown) {
  return transaction((unit) => requestSqlEmailVerification(unit, user.sqlId, email));
}

/** Kiểm tra định dạng và SHA-256 hash của token xác minh email, cập nhật email_verified_at (lỗi 400 nếu sai hoặc hết hạn). */
export async function confirmOwnEmailVerification(user: SqlActor, token: unknown) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
    throw new SqlProblem(400, 'Đường dẫn xác minh không hợp lệ.');
  const updated = await transaction(async (unit) => {
    const changed = await confirmEmailVerificationToken(
      unit,
      user.sqlId,
      createHash('sha256').update(token).digest('hex'),
    );
    if (!changed)
      throw new SqlProblem(
        400,
        'Đường dẫn đã hết hạn, đã sử dụng hoặc không thuộc tài khoản đang đăng nhập.',
      );
    return userDto(unit, (await loadUser(unit, user._id))!);
  });
  return { email: updated.email, emailVerifiedAt: updated.emailVerifiedAt };
}
