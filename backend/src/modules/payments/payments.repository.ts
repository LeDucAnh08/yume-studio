import type { SqlUnit } from '../../mysql/database';

export async function lockOrderForPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT id,service_type FROM orders WHERE id=? FOR UPDATE', [orderId]);
}

export async function insertPaymentRequest(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('payment_requests', row);
}

export async function findPaymentRequestsByOrderId(unit: SqlUnit, orderId: string) {
  return unit.rows(
    `SELECT r.*, COALESCE(p.received,0) AS received FROM payment_requests r
    LEFT JOIN (SELECT request_id,SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END) AS received
      FROM payments WHERE order_id=? GROUP BY request_id) p ON p.request_id=r.id
    WHERE r.order_id=? ORDER BY r.created_at,r.id`,
    [orderId, orderId],
  );
}

export async function lockOrderById(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM orders WHERE id=? FOR UPDATE', [orderId]);
}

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

export async function sumNonRefundPaymentsForRequest(unit: SqlUnit, requestId: string | number) {
  return unit.one<{ amount: string }>(
    "SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE request_id=? AND kind<>'refund'",
    [requestId],
  );
}

export async function lockSepayReceiptById(unit: SqlUnit, receiptId: string) {
  return unit.one('SELECT * FROM sepay_receipts WHERE id=? FOR UPDATE', [receiptId]);
}

export async function findPaymentByProviderReceiptId(unit: SqlUnit, receiptId: string) {
  return unit.one('SELECT id FROM payments WHERE provider_receipt_id=?', [receiptId]);
}

export async function insertPayment(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('payments', row);
}

export async function findFinanceCategoryId(unit: SqlUnit, name: string, type: string) {
  return unit.one('SELECT id FROM finance_categories WHERE name=? AND type=? ORDER BY id LIMIT 1', [
    name,
    type,
  ]);
}

export async function insertFinanceCategory(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('finance_categories', row);
}

export async function findYearbookClassIdByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT class_id FROM yearbook_orders WHERE order_id=?', [orderId]);
}

export async function insertFinanceTransaction(unit: SqlUnit, row: Record<string, any>) {
  return unit.insert('finance_transactions', row);
}

export async function markPaymentRequestPaid(unit: SqlUnit, requestId: string) {
  await unit.update('payment_requests', 'id', requestId, { status: 'paid' });
}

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
