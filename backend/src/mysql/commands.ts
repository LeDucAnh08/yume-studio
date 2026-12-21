import { createHash } from 'node:crypto';
import { SqlProblem, type SqlUnit } from './database';

/** Tạo mã băm SHA-256 từ dữ liệu JSON (dùng làm fingerprint kiểm tra trùng lặp). */
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
/** Kiểm tra định dạng và trả về khóa Idempotency-Key hợp lệ (8–128 ký tự). */
export function commandKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[\w.:-]{8,128}$/.test(value))
    throw new SqlProblem(400, 'Thiếu Idempotency-Key hợp lệ.');
  return value;
}
/** Ghi nhận khóa idempotency cho lệnh; trả false nếu đã xử lý trước đó, hoặc ném 409 nếu khác payload. */
export async function claimCommand(
  unit: SqlUnit,
  input: {
    scope: string;
    dedupeKey: string;
    fingerprint: string;
    actorId?: string;
    orderId?: string;
    action?: string;
  },
) {
  const prior = await unit.one<{ fingerprint: string }>(
    'SELECT fingerprint FROM command_receipts WHERE scope=? AND dedupe_key=? FOR UPDATE',
    [input.scope, input.dedupeKey],
  );
  if (prior) {
    if (prior.fingerprint !== input.fingerprint)
      throw new SqlProblem(409, 'Khóa đã dùng cho nội dung khác.');
    return false;
  }
  await unit.insert('command_receipts', {
    scope: input.scope,
    dedupe_key: input.dedupeKey,
    fingerprint: input.fingerprint,
    actor_id: input.actorId || null,
    order_id: input.orderId || null,
    action: input.action || null,
    created_at: new Date(),
  });
  return true;
}
/** Tăng số version của đơn hàng để chống ghi đè đồng thời (optimistic locking); ném 409 nếu version không khớp. */
export async function advanceVersion(unit: SqlUnit, orderId: string, expected: unknown) {
  if (!Number.isSafeInteger(expected) || (expected as number) < 0)
    throw new SqlProblem(400, 'Thiếu phiên bản dữ liệu. Hãy tải lại.');
  if (
    !(await unit.execute(
      'UPDATE orders SET version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND version=?',
      [orderId, expected],
    ))
  )
    throw new SqlProblem(409, 'Dữ liệu đã thay đổi. Hãy tải lại rồi thử lại.');
}
