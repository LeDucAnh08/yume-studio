import type { SqlUnit } from '../../mysql/database';

export async function resolveOrderId(unit: SqlUnit, rawOrderId: string, collection: string) {
  return unit.resolve('orders', rawOrderId, [collection]);
}

export async function externalOrderId(unit: SqlUnit, orderId: string, collection: string) {
  return unit.external('orders', orderId, collection);
}

export async function externalUploadedDeliveryFileId(
  unit: SqlUnit,
  fileId: string,
  collection: string,
) {
  return unit.external('uploaded_delivery_files', fileId, collection);
}

export async function externalUploadedDeliveryFileKey(unit: SqlUnit, fileId: string) {
  return unit.external('uploaded_delivery_files', fileId);
}

export async function externalAlbumPhotoId(unit: SqlUnit, photoId: string) {
  return unit.external('album_photos', photoId, 'photos');
}

export async function externalPrintUploadedFileId(unit: SqlUnit, id: string) {
  return unit.external('print_uploaded_files', id, 'print_uploaded_files');
}

export async function findOrderByIdAndService(
  unit: SqlUnit,
  orderId: string,
  serviceType: 'yearbook' | 'concept',
) {
  return unit.one('SELECT * FROM orders WHERE id=? AND service_type=?', [orderId, serviceType]);
}

export async function findAlbumByOrderAndService(
  unit: SqlUnit,
  orderId: string,
  serviceType: 'yearbook' | 'concept',
) {
  return unit.one('SELECT * FROM albums WHERE order_id=? AND service_type=?', [
    orderId,
    serviceType,
  ]);
}

export async function findYearbookOrderByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM yearbook_orders WHERE order_id=?', [orderId]);
}

export async function sumOrderNetPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ net: string }>(
    "SELECT COALESCE(SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) AS net FROM payments WHERE order_id=?",
    [orderId],
  );
}

export async function findOpenRevisionRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id FROM revision_requests WHERE order_id=? AND status IN ('requested','quoted','paid','processing') LIMIT 1",
    [orderId],
  );
}

export async function findConceptOrderByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM concept_orders WHERE order_id=?', [orderId]);
}

export async function findPaidConceptBalanceRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id FROM payment_requests WHERE order_id=? AND kind='balance' AND status='paid' LIMIT 1",
    [orderId],
  );
}

export async function findPendingConceptPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one("SELECT id FROM payment_requests WHERE order_id=? AND status='pending' LIMIT 1", [
    orderId,
  ]);
}

export async function findDeliveryByOrderAndVersion(
  unit: SqlUnit,
  orderId: string,
  version: number,
) {
  return unit.one('SELECT id FROM deliveries WHERE order_id=? AND version=? LIMIT 1', [
    orderId,
    version,
  ]);
}

export async function listDeliveryItemsByDeliveryId(unit: SqlUnit, deliveryId: unknown) {
  return unit.rows('SELECT * FROM delivery_items WHERE delivery_id=? ORDER BY position, id', [
    deliveryId,
  ]);
}

export async function findUploadedDeliveryFileById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM uploaded_delivery_files WHERE id=? AND deleted_at IS NULL', [id]);
}

export async function findAvailableAlbumPhotoById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM album_photos WHERE id=? AND available=1', [id]);
}

export async function findPrintGiftEntitlementBySource(
  unit: SqlUnit,
  sourceType: 'yearbook' | 'concept',
  orderId: string,
  forUpdate: boolean,
) {
  return unit.one(
    'SELECT * FROM print_gift_entitlements WHERE source_type=? AND source_order_id=?' +
      (forUpdate ? ' FOR UPDATE' : ''),
    [sourceType, orderId],
  );
}

export async function insertPrintGiftEntitlement(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_gift_entitlements', data);
}

export async function findPrintGiftEntitlementById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_gift_entitlements WHERE id=?', [id]);
}

export async function resolveUploadedDeliveryFileId(unit: SqlUnit, externalPhotoId: string) {
  return unit.resolve('uploaded_delivery_files', externalPhotoId, [
    'bookingdeliveryphotos',
    'conceptdeliveryphotos',
  ]);
}

export async function resolveAlbumPhotoId(unit: SqlUnit, externalPhotoId: string) {
  return unit.resolve('album_photos', externalPhotoId, ['photos']);
}

export async function findAlbumPhotoById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM album_photos WHERE id=?', [id]);
}

export async function loadPrintOrderRelations(unit: SqlUnit, order: Record<string, any>) {
  const [clientRow, createdByRow, assignedRow, items, history, shipping, payments] =
    await Promise.all([
      unit.one('SELECT id,name,username,email FROM users WHERE id=?', [order.client_id]),
      unit.one('SELECT id,name,username FROM users WHERE id=?', [order.created_by]),
      order.assigned_to
        ? unit.one('SELECT id,name,username FROM users WHERE id=?', [order.assigned_to])
        : Promise.resolve(null),
      unit.rows('SELECT * FROM print_order_items WHERE print_order_id=? ORDER BY id', [order.id]),
      unit.rows('SELECT * FROM print_order_status_history WHERE print_order_id=? ORDER BY at, id', [
        order.id,
      ]),
      unit.one('SELECT * FROM print_shipping_information WHERE print_order_id=?', [order.id]),
      unit.rows('SELECT * FROM print_payments WHERE print_order_id=? ORDER BY created_at, id', [
        order.id,
      ]),
    ]);
  return { clientRow, createdByRow, assignedRow, items, history, shipping, payments };
}

export async function ensureFinanceCategory(
  unit: SqlUnit,
  name: string,
  type: 'income' | 'expense',
) {
  const found = await unit.one(
    'SELECT id FROM finance_categories WHERE name=? AND type=? LIMIT 1',
    [name, type],
  );
  if (found) return String(found.id);
  const now = new Date();
  return unit.insert('finance_categories', {
    name,
    type,
    is_default: false,
    created_at: now,
    updated_at: now,
  });
}

export async function findPrintPaymentByReferenceForUpdate(unit: SqlUnit, reference: string) {
  return unit.one("SELECT * FROM print_payments WHERE reference=? AND kind='payment' FOR UPDATE", [
    reference,
  ]);
}

export async function findPrintOrderByIdForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM print_orders WHERE id=? FOR UPDATE', [id]);
}

export async function linkSepayReceiptToPrintOrder(
  unit: SqlUnit,
  receiptId: unknown,
  printOrderId: unknown,
) {
  return unit.execute('UPDATE sepay_receipts SET print_order_id=? WHERE id=?', [
    printOrderId,
    receiptId,
  ]);
}

export async function updateSepayReceipt(
  unit: SqlUnit,
  receiptId: string,
  data: Record<string, unknown>,
) {
  return unit.update('sepay_receipts', 'id', receiptId, data);
}

export async function insertFinanceTransaction(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_transactions', data);
}

export async function updatePrintPayment(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('print_payments', 'id', id, data);
}

export async function updatePrintOrder(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('print_orders', 'id', id, data);
}

export async function insertPrintOrderStatusHistory(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_order_status_history', data);
}

export async function listPrintOrderStatusHistoryForUpdate(unit: SqlUnit, orderId: unknown) {
  return unit.rows(
    'SELECT old_status,new_status FROM print_order_status_history WHERE print_order_id=? ORDER BY id FOR UPDATE',
    [orderId],
  );
}

export async function findPrintGiftEntitlementUsedForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT used_quantity FROM print_gift_entitlements WHERE id=? FOR UPDATE', [id]);
}

export async function decrementPrintGiftEntitlementUsed(
  unit: SqlUnit,
  id: unknown,
  used: number,
  now: Date,
) {
  return unit.execute(
    'UPDATE print_gift_entitlements SET used_quantity=used_quantity-?, updated_at=? WHERE id=?',
    [used, now, id],
  );
}

export async function listExpiredAwaitingPrintOrderIds(unit: SqlUnit) {
  return unit
    .rows(
      "SELECT id FROM print_orders WHERE status='awaiting_payment' AND expires_at <= UTC_TIMESTAMP(3)",
    )
    .catch(() => []);
}

export async function findExpiredAwaitingPrintOrderForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one(
    "SELECT * FROM print_orders WHERE id=? AND status='awaiting_payment' AND expires_at <= UTC_TIMESTAMP(3) FOR UPDATE",
    [id],
  );
}

export async function voidPendingPrintPayments(unit: SqlUnit, orderId: unknown, now: Date) {
  return unit.execute(
    "UPDATE print_payments SET status='void', updated_at=? WHERE print_order_id=? AND status='pending'",
    [now, orderId],
  );
}

export async function insertPrintUploadedFile(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_uploaded_files', data);
}

export async function resolvePrintUploadedFileId(unit: SqlUnit, fileId: string) {
  return unit.resolve('print_uploaded_files', fileId, ['print_uploaded_files']);
}

export async function findActivePrintUploadedFileById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_uploaded_files WHERE id=? AND deleted_at IS NULL', [id]);
}

export async function findActivePrintUploadedFileForUpdate(unit: SqlUnit, id: string) {
  return unit.one(
    'SELECT * FROM print_uploaded_files WHERE id=? AND deleted_at IS NULL FOR UPDATE',
    [id],
  );
}

export async function findActiveOrderItemByUploadFileId(unit: SqlUnit, uploadFileId: string) {
  return unit.one(
    "SELECT o.id FROM print_order_items i JOIN print_orders o ON o.id=i.print_order_id WHERE i.upload_file_id=? AND o.status NOT IN ('completed','cancelled') LIMIT 1",
    [uploadFileId],
  );
}

export async function updatePrintUploadedFile(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('print_uploaded_files', 'id', id, data);
}

export async function resolveUserId(unit: SqlUnit, externalId: string) {
  return unit.resolve('users', externalId, ['users']);
}

export async function listPrintGiftEntitlementsByClient(unit: SqlUnit, clientId: string) {
  return unit.rows(
    'SELECT * FROM print_gift_entitlements WHERE client_id=? ORDER BY created_at DESC',
    [clientId],
  );
}

export async function findActiveClientForUpdate(unit: SqlUnit, clientId: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=6 AND is_active=1 FOR UPDATE', [
    clientId,
  ]);
}

export async function findPrintOrderByCheckoutKeyForUpdate(
  unit: SqlUnit,
  clientId: string,
  key: string,
) {
  return unit.one('SELECT * FROM print_orders WHERE client_id=? AND checkout_key=? FOR UPDATE', [
    clientId,
    key,
  ]);
}

export async function findPrintGiftEntitlementQuotaForUpdate(unit: SqlUnit, id: string) {
  return unit.one(
    'SELECT total_quantity, used_quantity FROM print_gift_entitlements WHERE id=? FOR UPDATE',
    [id],
  );
}

export async function incrementPrintGiftEntitlementUsed(
  unit: SqlUnit,
  id: string,
  used: number,
  now: Date,
) {
  return unit.execute(
    'UPDATE print_gift_entitlements SET used_quantity = used_quantity + ?, updated_at=? WHERE id=?',
    [used, now, id],
  );
}

export async function insertPrintOrder(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_orders', data);
}

export async function insertPrintPayment(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_payments', data);
}

export async function insertPrintOrderItem(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_order_items', data);
}

export async function insertPrintShippingInformation(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_shipping_information', data);
}

export async function findPrintOrderById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_orders WHERE id=?', [id]);
}

export async function queryPrintOrders(
  unit: SqlUnit,
  clause: string,
  args: unknown[],
  limit: number,
  offset: number,
) {
  const countRow = await unit.one<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM print_orders o JOIN users u ON u.id=o.client_id ${clause}`,
    args,
  );
  const rows = await unit.rows(
    `SELECT o.* FROM print_orders o JOIN users u ON u.id=o.client_id ${clause} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
    [...args, limit, offset],
  );
  return { total: Number(countRow?.cnt || 0), rows };
}

export async function resolvePrintOrderId(unit: SqlUnit, printOrderId: string) {
  return unit.resolve('print_orders', printOrderId, ['print_orders']);
}

export async function resolvePrintOrderItemId(unit: SqlUnit, printItemId: string) {
  return unit.resolve('print_order_items', printItemId, ['print_order_items']);
}

export async function findPrintOrderItemByOrderAndId(
  unit: SqlUnit,
  itemId: string,
  orderId: string,
) {
  return unit.one('SELECT * FROM print_order_items WHERE id=? AND print_order_id=?', [
    itemId,
    orderId,
  ]);
}

export async function findPrintUploadedFileByIdAny(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM print_uploaded_files WHERE id=?', [id]);
}

export async function findPrintShippingForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM print_shipping_information WHERE print_order_id=? FOR UPDATE', [
    orderId,
  ]);
}

export async function updatePrintShippingInformation(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('print_shipping_information', 'id', id, data);
}

export async function resolvePrintOptionId(
  unit: SqlUnit,
  table: 'print_materials' | 'print_sizes' | 'print_frames' | 'print_glasses',
  externalId: string,
) {
  return unit.resolve(table, externalId, [table]);
}

export async function findPendingPrintPaymentForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT * FROM print_payments WHERE print_order_id=? AND kind='payment' AND status='pending' FOR UPDATE",
    [orderId],
  );
}

export async function sumPaidPrintPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ s: string }>(
    "SELECT COALESCE(SUM(amount),0) AS s FROM print_payments WHERE print_order_id=? AND kind='payment' AND status='paid'",
    [orderId],
  );
}

export async function sumRefundPrintPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ s: string }>(
    "SELECT COALESCE(SUM(amount),0) AS s FROM print_payments WHERE print_order_id=? AND kind='refund'",
    [orderId],
  );
}
