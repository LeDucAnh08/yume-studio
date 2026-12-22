import { randomBytes } from 'node:crypto';
import { integer, SqlProblem, type SqlUnit } from '../../mysql/database';
import { paymentProviderConfig } from './payments.dto';
import {
  findDuplicatePaymentByReference,
  findFinanceCategoryId,
  findPaymentByProviderReceiptId,
  findYearbookClassIdByOrderId,
  insertFinanceCategory,
  insertFinanceTransaction,
  insertPayment,
  insertPaymentRequest,
  lockOrderById,
  lockOrderForPaymentRequest,
  lockPaymentRequestForOrder,
  lockSepayReceiptById,
  markPaymentRequestPaid,
  markSepayReceiptAppliedForOrder,
  sumNonRefundPaymentsForRequest,
} from './payments.repository';

/** Validate cấu hình SePay, lock đơn hàng, sinh reference theo service_type và lưu bản ghi mới vào payment_requests. */
export async function createPaymentRequest(
  unit: SqlUnit,
  input: {
    orderId: string;
    kind: string;
    amount: number;
    expiresAt: Date;
    reference?: string;
  },
) {
  const config = paymentProviderConfig(),
    amount = integer(input.amount, 'Số tiền', 1);
  if (
    !['deposit', 'balance', 'extra', 'revision'].includes(input.kind) ||
    !Number.isFinite(+new Date(input.expiresAt)) ||
    +new Date(input.expiresAt) <= Date.now()
  )
    throw new SqlProblem(400, 'Loại khoản thu hoặc hạn thanh toán không hợp lệ.');
  const order = await lockOrderForPaymentRequest(unit, input.orderId);
  if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn.');
  const prefix =
    order.service_type === 'yearbook' ? 'YUME' : order.service_type === 'rental' ? 'RENT' : 'CONC';
  const reference = input.reference || prefix + randomBytes(8).toString('hex').toUpperCase();
  if (!/^[A-Za-z0-9]{4,100}$/.test(reference))
    throw new SqlProblem(400, 'Nội dung thanh toán không hợp lệ.');
  const row = {
    order_id: input.orderId,
    kind: input.kind,
    reference,
    amount,
    provider: 'sepay',
    mode: config.mode,
    bank_code: config.bankCode,
    bank_gateway: config.bankGateway,
    bank_name: config.bankName,
    account_number: config.accountNumber,
    account_name: config.accountName,
    status: 'pending',
    expires_at: new Date(input.expiresAt),
    created_at: new Date(),
  };
  const id = await insertPaymentRequest(unit, row);
  return { id, ...row };
}

/** Ghi nhận thanh toán vào payments và finance_transactions (cập nhật payment_requests/sepay_receipts nếu khớp); caller phải giữ lock đơn/tài nguyên và xác nhận dịch vụ trước khi commit. */
export async function postPayment(
  unit: SqlUnit,
  input: {
    orderId: string;
    kind: string;
    amount: number;
    method?: string;
    reference?: string;
    source: 'manual' | 'sepay';
    recordedBy?: string;
    requestId?: string;
    receiptId?: string;
    receivedAt?: Date;
  },
) {
  const amount = integer(input.amount, 'Số tiền', 1),
    at = input.receivedAt ? new Date(input.receivedAt) : new Date();
  if (
    !['deposit', 'balance', 'refund', 'extra', 'revision', 'unallocated'].includes(input.kind) ||
    (input.method && !['cash', 'bank_transfer', 'other'].includes(input.method)) ||
    !Number.isFinite(+at) ||
    (input.source === 'manual' && !input.recordedBy) ||
    (input.source === 'sepay' && !input.receiptId)
  )
    throw new SqlProblem(400, 'Thông tin thu chi không hợp lệ.');
  const order = await lockOrderById(unit, input.orderId);
  if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn.');
  if (
    input.reference &&
    (input.kind === 'refund' || input.method === 'bank_transfer') &&
    (await findDuplicatePaymentByReference(
      unit,
      input.orderId,
      input.reference,
      input.kind === 'refund',
    ))
  )
    throw new SqlProblem(409, 'Chứng từ này đã được ghi nhận.');
  let request: Record<string, any> | null = null;
  if (input.requestId) {
    request = await lockPaymentRequestForOrder(unit, input.requestId, input.orderId);
    if (!request || request.kind !== input.kind || request.status !== 'pending')
      throw new SqlProblem(409, 'Khoản thu không còn hiệu lực.');
    const prior = await sumNonRefundPaymentsForRequest(unit, input.requestId);
    request.received = integer(prior!.amount);
    if (amount > integer(request.amount) - request.received)
      throw new SqlProblem(409, 'Số tiền vượt khoản thu còn thiếu.');
  }
  if (input.source === 'sepay') {
    const receipt = await lockSepayReceiptById(unit, input.receiptId!);
    if (
      !receipt ||
      !['pending', 'review'].includes(receipt.status) ||
      receipt.has_conflict ||
      receipt.direction !== 'in' ||
      integer(receipt.amount) !== amount ||
      (receipt.order_id && String(receipt.order_id) !== input.orderId) ||
      (await findPaymentByProviderReceiptId(unit, input.receiptId!))
    )
      throw new SqlProblem(409, 'Giao dịch ngân hàng không thể ghi nhận.');
    if (
      request &&
      (request.mode !== receipt.mode ||
        request.bank_gateway !== receipt.gateway ||
        request.account_number !== receipt.account_number)
    )
      throw new SqlProblem(409, 'Giao dịch không khớp tài khoản thanh toán.');
  }
  const id = await insertPayment(unit, {
    order_id: input.orderId,
    request_id: input.requestId || null,
    kind: input.kind,
    amount,
    method: input.method || (input.source === 'sepay' ? 'bank_transfer' : null),
    reference: input.reference || null,
    source: input.source,
    provider_receipt_id: input.receiptId || null,
    recorded_by: input.recordedBy || null,
    received_at: at,
  });
  const type = input.kind === 'refund' ? 'expense' : 'income';
  const name =
    order.service_type === 'concept'
      ? 'Chụp concept'
      : order.service_type === 'rental'
        ? input.kind === 'refund'
          ? 'Hoàn cọc thuê'
          : input.kind === 'deposit'
            ? 'Cọc thuê'
            : 'Thanh toán thuê'
        : input.kind === 'refund'
          ? 'Hoàn tiền kỉ yếu'
          : input.kind === 'deposit'
            ? 'Cọc chụp kỉ yếu'
            : 'Thanh toán kỉ yếu';
  let category = await findFinanceCategoryId(unit, name, type);
  if (!category)
    category = {
      id: await insertFinanceCategory(unit, {
        name,
        type,
        is_default: order.service_type === 'concept' ? 0 : 1,
        created_by: input.recordedBy || null,
        created_at: at,
        updated_at: at,
      }),
    };
  const yearbook =
    order.service_type === 'yearbook'
      ? await findYearbookClassIdByOrderId(unit, input.orderId)
      : null;
  await insertFinanceTransaction(unit, {
    order_id: input.orderId,
    payment_id: id,
    class_id: yearbook?.class_id || null,
    category_id: category.id,
    type,
    amount,
    description: `${input.kind}: ${order.service_type} ${input.orderId}`,
    transaction_at: at,
    created_by: input.recordedBy || null,
    refund_processed: input.kind === 'refund',
    payment_source: input.source,
    provider_receipt_id: input.receiptId || null,
    created_at: at,
    updated_at: at,
  });
  if (request && request.received + amount === integer(request.amount))
    await markPaymentRequestPaid(unit, input.requestId!);
  if (input.receiptId) await markSepayReceiptAppliedForOrder(unit, input.receiptId, input.orderId);
  return { id };
}
