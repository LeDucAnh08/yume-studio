import { integer, SqlProblem, sqlIdentity, type SqlUnit } from '../../mysql/database';
import { findPaymentRequestsByOrderId } from './payments.repository';

/** Làm tròn lên bội số 1.000 đ (giữ nguyên 0 hoặc bội số sẵn có của 1.000). */
export const roundUpThousand = (amount: number) =>
  amount > 0 ? Math.ceil(amount / 1000) * 1000 : 0;

/** Kiểm tra phương thức thu thủ công được phép làm tròn lên bội số 1.000 đ (tiền mặt hoặc khác). */
export const isCashRoundingMethod = (method: unknown) => method === 'cash' || method === 'other';

/** Tính trần số tiền tối đa được phép thu theo số còn thiếu và phương thức thanh toán. */
export const collectableLimit = (due: number, method: unknown) => {
  if (due <= 0) return 0;
  return isCashRoundingMethod(method) ? roundUpThousand(due) : due;
};

/** Tính tổng phần tiền lẻ dư (< 1.000 đ/lần thu) phát sinh do làm tròn lên khi thu tiền mặt/khác. */
export function computeCashRoundingSurplus(
  entries: ReadonlyArray<{
    kind?: string;
    amount: number;
    method?: string;
    at?: Date | string;
    receivedAt?: Date | string;
  }>,
  targetAt: (entry: any) => number,
  activeTarget: number,
): number {
  let running = 0;
  let surplus = 0;
  for (const entry of entries) {
    const amount = integer(entry.amount, 'Số tiền', 0);
    if (entry.kind === 'refund') {
      running -= amount;
      surplus = Math.min(surplus, Math.max(0, running - activeTarget));
      continue;
    }
    const stepTarget = targetAt(entry);
    surplus = Math.min(surplus, Math.max(0, running - stepTarget));
    const dueBefore = Math.max(0, stepTarget - running);
    running += amount;
    if (
      isCashRoundingMethod(entry.method) &&
      dueBefore > 0 &&
      amount > dueBefore &&
      amount <= roundUpThousand(dueBefore)
    ) {
      surplus += amount - dueBefore;
    }
  }
  return Math.min(surplus, Math.max(0, running - activeTarget));
}

/** Đọc và validate cấu hình SePay từ env (bank, webhook secret, mode sandbox/live); chặn DB hoặc ngân hàng không hợp lệ. */
export function paymentProviderConfig() {
  const env = process.env;
  const config = {
    mode: env.SEPAY_MODE || '',
    secret: env.SEPAY_WEBHOOK_SECRET?.trim() || '',
    bankCode: env.PAYMENT_BANK_CODE?.trim() || '',
    bankGateway: (env.SEPAY_BANK_GATEWAY || env.PAYMENT_BANK_CODE || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, ''),
    bankName: env.PAYMENT_BANK_NAME?.trim() || '',
    accountNumber: env.PAYMENT_ACCOUNT_NUMBER?.trim() || '',
    accountName: env.PAYMENT_ACCOUNT_NAME?.trim() || '',
  };
  if (
    env.SEPAY_ENABLED !== 'true' ||
    env.CLIENT_WORKFLOW_ENABLED?.toLowerCase() !== 'true' ||
    !['sandbox', 'live'].includes(config.mode) ||
    Object.values(config).some((value) => !value) ||
    config.secret.length < 32 ||
    !/^[A-Za-z0-9]{2,30}$/.test(config.bankCode) ||
    !/^[A-Za-z0-9]{5,40}$/.test(config.accountNumber)
  )
    throw new SqlProblem(503, 'Chưa cấu hình đầy đủ tài khoản ngân hàng và webhook SePay.');
  const loopback = ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(env.MYSQL_HOST || '');
  const isolated =
    loopback &&
    env.MYSQL_DATABASE?.startsWith('studio_sepay_') &&
    env.SEPAY_SANDBOX_DATABASE === env.MYSQL_DATABASE;
  const fixture =
    loopback &&
    env.NODE_ENV === 'test' &&
    /^studio_mysql_test_[a-f0-9]{16}$/.test(env.MYSQL_DATABASE || '') &&
    env.MYSQL_PAYMENT_TEST_DATABASE === env.MYSQL_DATABASE;
  let primary = false;
  if (
    env.NODE_ENV === 'development' &&
    env.SEPAY_TEST_ON_MAIN_DB === 'true' &&
    env.SEPAY_TEST_ON_MYSQL
  ) {
    try {
      primary = env.SEPAY_TEST_ON_MYSQL === sqlIdentity().fingerprint;
    } catch {
      /* Require initialized server identity. */
    }
  }
  if (config.mode === 'sandbox' && !isolated && !fixture && !primary)
    throw new SqlProblem(
      503,
      'SePay Test cần xác nhận đúng database MySQL đã chọn hoặc database thử nghiệm riêng.',
    );
  if (
    config.mode === 'live' &&
    (isolated || fixture || /^(studio_sepay_|studio_mysql_test_)/.test(env.MYSQL_DATABASE || ''))
  )
    throw new SqlProblem(503, 'Không được nhận tiền thật trong database thử nghiệm.');
  if (
    [
      'ocb',
      'kienlongbank',
      'msb',
      'bidv',
      'vietinbank',
      '970448',
      '970452',
      '970426',
      '970418',
      '970415',
    ].includes(config.bankCode.toLowerCase())
  )
    throw new SqlProblem(503, 'Kết nối ngân hàng này cần cấu hình VA/nội dung đặc biệt.');
  return config;
}

/** Kiểm tra chế độ giả lập thanh toán sandbox có bật hay không (yêu cầu SEPAY_DEMO_UI, development và tắt email). */
export function paymentSimulationEnabled() {
  if (
    process.env.SEPAY_DEMO_UI !== 'true' ||
    process.env.NODE_ENV !== 'development' ||
    process.env.EMAIL_ENABLED !== 'false'
  )
    return false;
  try {
    return paymentProviderConfig().mode === 'sandbox';
  } catch {
    return false;
  }
}

/** Chuyển đổi bản ghi yêu cầu thanh toán sang DTO kèm trạng thái và mã VietQR. */
export function paymentDto(row: Record<string, any>, received = 0) {
  const total = integer(row.amount, 'Số tiền', 0),
    paid = integer(received, 'Đã thanh toán', 0);
  const remaining = Math.max(0, total - paid);
  let status = row.status;
  if (status === 'pending' && row.expires_at && +new Date(row.expires_at) <= Date.now())
    status = 'expired';
  if (status === 'void') status = 'expired';
  if (status === 'pending') {
    try {
      const config = paymentProviderConfig();
      if (
        row.provider !== 'sepay' ||
        config.mode !== row.mode ||
        config.bankCode !== row.bank_code ||
        config.bankGateway !== row.bank_gateway ||
        config.accountNumber !== row.account_number
      )
        status = 'unavailable';
    } catch {
      status = 'unavailable';
    }
  }
  const params = new URLSearchParams({
    acc: row.account_number || '',
    bank: row.bank_code || '',
    amount: String(remaining),
    des: row.reference,
    template: 'qronly',
    holder: row.account_name || '',
  });
  const qrUrl = status === 'pending' && remaining > 0 ? `https://vietqr.app/img?${params}` : null;
  return {
    id: String(row.id),
    kind: row.kind,
    provider: row.provider,
    mode: row.mode,
    reference: row.reference,
    amount: remaining,
    total,
    received: paid,
    status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    bankCode: row.bank_code,
    bankGateway: row.bank_gateway,
    bankName: row.bank_name,
    accountNumber: row.account_number,
    accountName: row.account_name,
    qrUrl,
    downloadUrl: qrUrl ? qrUrl + '&download=true' : null,
    demoSimulation: status === 'pending' && row.mode === 'sandbox' && paymentSimulationEnabled(),
  };
}

/** Lấy danh sách DTO các yêu cầu thanh toán của đơn hàng kèm số tiền đã thu và external ID. */
export async function paymentRequestsForOrder(unit: SqlUnit, orderId: string) {
  const rows = await findPaymentRequestsByOrderId(unit, orderId);
  return Promise.all(
    rows.map(async (row) => ({
      ...paymentDto(row, integer(row.received)),
      id: await unit.external('payment_requests', row.id),
    })),
  );
}
