import { integer, readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import { findOrderServiceType } from './sepay.repository';

/** Kiểm tra hợp lệ và chuẩn hóa dữ liệu giao dịch từ payload webhook SePay. */
export function parseSePayPayload(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new SqlProblem(400, 'Invalid SePay payload');
  const item = input as Record<string, unknown>,
    read = (key: string, max: number, required = true) => {
      const value = item[key];
      if (!required && (value === undefined || value === null || value === '')) return '';
      if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
        throw new SqlProblem(400, `Invalid SePay ${key}`);
      return value.trim();
    };
  if (
    !Number.isSafeInteger(item.id) ||
    Number(item.id) < 1 ||
    !Number.isSafeInteger(item.transferAmount) ||
    Number(item.transferAmount) < 1 ||
    Number(item.transferAmount) > 100_000_000_000 ||
    !['in', 'out'].includes(String(item.transferType))
  )
    throw new SqlProblem(400, 'Invalid SePay transaction or amount');
  const dateText = read('transactionDate', 19);
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateText))
    throw new SqlProblem(400, 'Invalid bank timestamp');
  const transactionDate = new Date(dateText.replace(' ', 'T') + '+07:00');
  if (
    !Number.isFinite(+transactionDate) ||
    new Date(+transactionDate + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ') !==
      dateText
  )
    throw new SqlProblem(400, 'Invalid bank calendar date');
  const gateway = read('gateway', 80)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!gateway) throw new SqlProblem(400, 'Invalid SePay gateway');
  return {
    providerTransactionId: String(item.id),
    gateway,
    accountNumber: read('accountNumber', 80),
    content: read('content', 2000),
    code: read('code', 80, false),
    amount: Number(item.transferAmount),
    direction: item.transferType as 'in' | 'out',
    transactionDate,
    bankReference: read('referenceCode', 120, false) || undefined,
  };
}

export type BankData = ReturnType<typeof parseSePayPayload>;

/** Chuyển đổi bản ghi sepay_receipts sang DTO kèm external ID của đơn hàng và người xử lý. */
export async function receiptDto(unit: SqlUnit, row: any) {
  const order = row.order_id ? await findOrderServiceType(unit, row.order_id) : null,
    external = order
      ? await unit.external(
          'orders',
          row.order_id,
          order.service_type === 'yearbook'
            ? 'bookings'
            : order.service_type === 'concept'
              ? 'conceptorders'
              : 'rentalorders',
        )
      : undefined;
  return {
    _id: await unit.external('sepay_receipts', row.id, 'sepayreceipts'),
    mode: row.mode,
    providerTransactionId: row.provider_transaction_id,
    bankReference: row.bank_reference || undefined,
    gateway: row.gateway,
    accountNumber: row.account_number,
    content: row.content,
    code: row.code || undefined,
    amount: integer(row.amount),
    direction: row.direction,
    transactionDate: row.transaction_at,
    status: row.status,
    reason: row.reason || undefined,
    hasConflict: !!row.has_conflict,
    conflicts: readJson<any[]>(row.conflicts, []).map(
      ({ payloadHash: _hash, ...conflict }) => conflict,
    ),
    ...(external
      ? {
          [order!.service_type === 'yearbook'
            ? 'booking'
            : order!.service_type === 'concept'
              ? 'conceptOrder'
              : 'rentalOrder']: external,
        }
      : {}),
    resolvedBy: row.resolved_by
      ? await unit.external('users', row.resolved_by, 'users')
      : undefined,
    resolutionNote: row.resolution_note || undefined,
    resolvedAt: row.resolved_at || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
