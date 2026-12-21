import type { SqlUnit } from '../../mysql/database';

/** Tìm bản ghi payment_requests join orders (lấy service_type) theo reference. */
export async function findPaymentRequestWithOrderByReference(
  unit: SqlUnit,
  canonicalReference: string,
) {
  return unit.one(
    'SELECT r.*,o.service_type FROM payment_requests r JOIN orders o ON o.id=r.order_id WHERE r.reference=? LIMIT 1',
    [canonicalReference],
  );
}

/** Cập nhật các cột được chỉ định của bản ghi sepay_receipts theo ID. */
export async function updateSepayReceipt(
  unit: SqlUnit,
  receiptId: string,
  fields: Record<string, any>,
) {
  await unit.update('sepay_receipts', 'id', receiptId, fields);
}

/** Lock (FOR UPDATE) dòng trong bảng orders theo ID để đồng bộ xử lý biên lai. */
export async function lockOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT id FROM orders WHERE id=? FOR UPDATE', [orderId]);
}

/** Lock (FOR UPDATE) và lấy thông tin đơn trong bảng yearbook_orders theo order_id. */
export async function lockYearbookOrderByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM yearbook_orders WHERE order_id=? FOR UPDATE', [orderId]);
}

/** Chuyển album từ trạng thái awaiting_extra về queued và tăng version trong bảng albums theo order_id. */
export async function requeueAwaitingExtraAlbum(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE albums SET status='queued',version=version+1 WHERE order_id=? AND status='awaiting_extra'",
    [orderId],
  );
}

/** Cập nhật trạng thái paid trong bảng revision_requests theo order_id và payment_request_id. */
export async function markRevisionRequestPaid(
  unit: SqlUnit,
  orderId: string,
  paymentRequestId: string | number,
) {
  await unit.execute(
    "UPDATE revision_requests SET status='paid' WHERE order_id=? AND payment_request_id=?",
    [orderId, paymentRequestId],
  );
}

/** Cập nhật lifecycle của đơn trong bảng yearbook_orders sang completed. */
export async function markYearbookOrderCompleted(unit: SqlUnit, orderId: string) {
  await unit.update('yearbook_orders', 'order_id', orderId, { lifecycle: 'completed' });
}

/** Tăng version và cập nhật updated_at của đơn trong bảng orders. */
export async function bumpOrderVersion(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE orders SET version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [
    orderId,
  ]);
}

/** Thêm mới một bản ghi sự kiện vào bảng order_events. */
export async function insertOrderEvent(unit: SqlUnit, data: Record<string, any>) {
  return unit.insert('order_events', data);
}

/** Lock (FOR UPDATE) bản ghi sepay_receipts đang ở trạng thái pending theo ID. */
export async function lockPendingSepayReceiptById(unit: SqlUnit, id: string) {
  return unit.one("SELECT * FROM sepay_receipts WHERE id=? AND status='pending' FOR UPDATE", [id]);
}

/** Lock (FOR UPDATE) các bản ghi sepay_receipts cùng mode trùng provider_transaction_id hoặc bộ gateway/account_number/bank_reference. */
export async function lockMatchingSepayReceipts(
  unit: SqlUnit,
  mode: string,
  providerTransactionId: string,
  gateway?: string,
  accountNumber?: string,
  bankReference?: string,
) {
  return unit.rows(
    `SELECT * FROM sepay_receipts WHERE mode=? AND (provider_transaction_id=?${bankReference ? ' OR (gateway=? AND account_number=? AND bank_reference=?)' : ''}) ORDER BY id FOR UPDATE`,
    [
      mode,
      providerTransactionId,
      ...(bankReference ? [gateway, accountNumber, bankReference] : []),
    ],
  );
}

/** Thêm mới bản ghi vào bảng sepay_receipts. */
export async function insertSepayReceipt(unit: SqlUnit, data: Record<string, any>) {
  return unit.insert('sepay_receipts', data);
}

/** Lấy service_type của đơn từ bảng orders theo ID. */
export async function findOrderServiceType(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT service_type FROM orders WHERE id=?', [orderId]);
}

/** Lock (FOR UPDATE) bản ghi print_payments (kind='payment') join print_orders lấy client_id theo reference. */
export async function lockPrintPaymentByReference(unit: SqlUnit, reference: string) {
  return unit.one(
    "SELECT p.*,o.client_id FROM print_payments p JOIN print_orders o ON o.id=p.print_order_id WHERE p.reference=? AND p.kind='payment' FOR UPDATE",
    [reference],
  );
}

/** Lock (FOR UPDATE) bản ghi payment_requests join orders lấy client_id và service_type theo reference. */
export async function lockPaymentRequestWithOrderByReference(
  unit: SqlUnit,
  canonicalReference: string,
) {
  return unit.one(
    'SELECT r.*,o.client_id,o.service_type FROM payment_requests r JOIN orders o ON o.id=r.order_id WHERE r.reference=? FOR UPDATE',
    [canonicalReference],
  );
}

/** Lock (FOR UPDATE) bản ghi sepay_receipts mode sandbox theo bank_reference. */
export async function lockSandboxSepayReceiptByBankReference(unit: SqlUnit, bankReference: string) {
  return unit.one(
    "SELECT * FROM sepay_receipts WHERE mode='sandbox' AND bank_reference=? FOR UPDATE",
    [bankReference],
  );
}

/** Lấy bản ghi sepay_receipts theo ID. */
export async function findSepayReceiptById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM sepay_receipts WHERE id=?', [id]);
}

/** Lấy status và reason từ bảng sepay_receipts theo ID. */
export async function findSepayReceiptStatusById(unit: SqlUnit, id: string) {
  return unit.one('SELECT status,reason FROM sepay_receipts WHERE id=?', [id]);
}

/** Thêm bản ghi lịch sử trạng thái vào bảng print_order_status_history. */
export async function insertPrintOrderStatusHistory(unit: SqlUnit, data: Record<string, any>) {
  return unit.insert('print_order_status_history', data);
}

/** Truy vấn phân trang các biên lai SePay đang chờ xử lý, cần đối soát hoặc có xung đột. */
export async function findPendingSepayReceipts(unit: SqlUnit, page: number, limit: number) {
  const where = "status IN ('pending','review') OR has_conflict=1";
  return unit.rows(
    `SELECT * FROM sepay_receipts WHERE ${where} ORDER BY created_at DESC,id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
  );
}

/** Đếm tổng số biên lai SePay đang chờ xử lý, cần đối soát hoặc có xung đột. */
export async function countPendingSepayReceipts(unit: SqlUnit) {
  const where = "status IN ('pending','review') OR has_conflict=1";
  return unit.one<{ count: string }>(`SELECT COUNT(*) AS count FROM sepay_receipts WHERE ${where}`);
}

/** Tìm yêu cầu thanh toán tiền cọc đầu tiên của đơn hàng. */
export async function findFirstDepositPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT * FROM payment_requests WHERE order_id=? AND kind='deposit' ORDER BY id LIMIT 1",
    [orderId],
  );
}
