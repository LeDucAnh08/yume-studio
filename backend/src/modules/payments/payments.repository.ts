import type { SqlUnit } from '../../mysql/database';

/** Lock (FOR UPDATE) bản ghi trong bảng orders theo ID và lấy service_type để tạo yêu cầu thanh toán. */
export async function lockOrderForPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT id,service_type FROM orders WHERE id=? FOR UPDATE', [orderId]);
}

/** Thêm mới bản ghi vào bảng payment_requests. */
export async function insertPaymentRequest(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('payment_requests', row);
}

/** Truy vấn các yêu cầu thanh toán của đơn kèm tổng số tiền đã thu. */
export async function findPaymentRequestsByOrderId(unit: SqlUnit, orderId: string) {
  return unit.rows(
    `SELECT r.*, COALESCE(p.received,0) AS received FROM payment_requests r
    LEFT JOIN (SELECT request_id,SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END) AS received
      FROM payments WHERE order_id=? GROUP BY request_id) p ON p.request_id=r.id
    WHERE r.order_id=? ORDER BY r.created_at,r.id`,
    [orderId, orderId],
  );
}

/** Lock (FOR UPDATE) và lấy toàn bộ bản ghi trong bảng orders theo ID. */
export async function lockOrderById(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM orders WHERE id=? FOR UPDATE', [orderId]);
}

/** Kiểm tra giao dịch thanh toán hoặc hoàn tiền trùng mã tham chiếu trên đơn. */
export async function findDuplicatePaymentByReference(
  unit: SqlUnit,
  orderId: string,
  reference: string,
  isRefund: boolean,
) {
  return unit.one(
    "SELECT id FROM payments WHERE order_id=? AND reference=? AND (kind='refund')=? LIMIT 1",
    [orderId, reference, isRefund],
  );
}

/** Lock (FOR UPDATE) bản ghi payment_requests theo requestId và orderId. */
export async function lockPaymentRequestForOrder(
  unit: SqlUnit,
  requestId: string,
  orderId: string,
) {
  return unit.one('SELECT * FROM payment_requests WHERE id=? AND order_id=? FOR UPDATE', [
    requestId,
    orderId,
  ]);
}

/** Tính tổng số tiền đã thanh toán (không tính refund) trong bảng payments theo request_id. */
export async function sumNonRefundPaymentsForRequest(unit: SqlUnit, requestId: string | number) {
  return unit.one<{ amount: string }>(
    "SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE request_id=? AND kind<>'refund'",
    [requestId],
  );
}

/** Lock (FOR UPDATE) và lấy bản ghi sepay_receipts theo ID. */
export async function lockSepayReceiptById(unit: SqlUnit, receiptId: string) {
  return unit.one('SELECT * FROM sepay_receipts WHERE id=? FOR UPDATE', [receiptId]);
}

/** Tìm bản ghi trong bảng payments theo provider_receipt_id để tránh hạch toán trùng. */
export async function findPaymentByProviderReceiptId(unit: SqlUnit, receiptId: string) {
  return unit.one('SELECT id FROM payments WHERE provider_receipt_id=?', [receiptId]);
}

/** Lưu bản ghi thanh toán mới vào bảng payments. */
export async function insertPayment(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('payments', row);
}

/** Tìm ID danh mục tài chính theo tên và loại thu chi. */
export async function findFinanceCategoryId(unit: SqlUnit, name: string, type: string) {
  return unit.one('SELECT id FROM finance_categories WHERE name=? AND type=? ORDER BY id LIMIT 1', [
    name,
    type,
  ]);
}

/** Thêm mới bản ghi vào bảng finance_categories. */
export async function insertFinanceCategory(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('finance_categories', row);
}

/** Lấy class_id của đơn kỷ yếu theo ID đơn hàng. */
export async function findYearbookClassIdByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT class_id FROM yearbook_orders WHERE order_id=?', [orderId]);
}

/** Ghi nhận bút toán giao dịch tài chính tương ứng với khoản thanh toán. */
export async function insertFinanceTransaction(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('finance_transactions', row);
}

/** Đánh dấu yêu cầu thanh toán đã hoàn tất (paid). */
export async function markPaymentRequestPaid(unit: SqlUnit, requestId: string) {
  await unit.update('payment_requests', 'id', requestId, { status: 'paid' });
}

/** Cập nhật sepay_receipts sang trạng thái applied và gắn order_id tương ứng. */
export async function markSepayReceiptAppliedForOrder(
  unit: SqlUnit,
  receiptId: string,
  orderId: string,
) {
  await unit.update('sepay_receipts', 'id', receiptId, {
    status: 'applied',
    order_id: orderId,
    updated_at: new Date(),
  });
}
