import type { SqlUnit } from '../../mysql/database';

/** Quy đổi ID đơn chụp bên ngoài sang ID nội bộ. */
export async function resolveOrderId(unit: SqlUnit, rawOrderId: string, collection: string) {
  return unit.resolve('orders', rawOrderId, [collection]);
}

/** Lấy ID bên ngoài của đơn chụp từ ID nội bộ. */
export async function externalOrderId(unit: SqlUnit, orderId: string, collection: string) {
  return unit.external('orders', orderId, collection);
}

/** Lấy ID bên ngoài của tệp bàn giao đã tải lên theo collection. */
export async function externalUploadedDeliveryFileId(
  unit: SqlUnit,
  fileId: string,
  collection: string,
) {
  return unit.external('uploaded_delivery_files', fileId, collection);
}

/** Lấy external key mặc định của tệp bàn giao đã tải lên. */
export async function externalUploadedDeliveryFileKey(unit: SqlUnit, fileId: string) {
  return unit.external('uploaded_delivery_files', fileId);
}

/** Lấy ID bên ngoài của ảnh trong album. */
export async function externalAlbumPhotoId(unit: SqlUnit, photoId: string) {
  return unit.external('album_photos', photoId, 'photos');
}

/** Lấy ID bên ngoài của tệp ảnh in đã tải lên. */
export async function externalPrintUploadedFileId(unit: SqlUnit, id: string) {
  return unit.external('print_uploaded_files', id, 'print_uploaded_files');
}

/** Tìm đơn chụp theo ID và loại dịch vụ kỷ yếu hoặc concept. */
export async function findOrderByIdAndService(
  unit: SqlUnit,
  orderId: string,
  serviceType: 'yearbook' | 'concept',
) {
  return unit.one('SELECT * FROM orders WHERE id=? AND service_type=?', [orderId, serviceType]);
}

/** Tìm album gắn với đơn chụp theo loại dịch vụ. */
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

/** Tìm thông tin chi tiết đơn chụp kỷ yếu theo ID đơn hàng. */
export async function findYearbookOrderByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM yearbook_orders WHERE order_id=?', [orderId]);
}

/** Tính tổng tiền đã thu ròng (sau trừ hoàn tiền) của một đơn chụp. */
export async function sumOrderNetPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ net: string }>(
    "SELECT COALESCE(SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) AS net FROM payments WHERE order_id=?",
    [orderId],
  );
}

/** Kiểm tra đơn chụp có yêu cầu chỉnh sửa ảnh đang mở hay không. */
export async function findOpenRevisionRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id FROM revision_requests WHERE order_id=? AND status IN ('requested','quoted','paid','processing') LIMIT 1",
    [orderId],
  );
}

/** Tìm thông tin chi tiết đơn chụp concept theo ID đơn hàng. */
export async function findConceptOrderByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM concept_orders WHERE order_id=?', [orderId]);
}

/** Kiểm tra đơn concept đã thanh toán yêu cầu tất toán hay chưa. */
export async function findPaidConceptBalanceRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id FROM payment_requests WHERE order_id=? AND kind='balance' AND status='paid' LIMIT 1",
    [orderId],
  );
}

/** Kiểm tra đơn concept có yêu cầu thanh toán đang chờ xử lý hay không. */
export async function findPendingConceptPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one("SELECT id FROM payment_requests WHERE order_id=? AND status='pending' LIMIT 1", [
    orderId,
  ]);
}

/** Tìm bản ghi đợt bàn giao của đơn chụp theo version. */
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

/** Liệt kê các mục ảnh thuộc một đợt bàn giao theo thứ tự. */
export async function listDeliveryItemsByDeliveryId(unit: SqlUnit, deliveryId: unknown) {
  return unit.rows('SELECT * FROM delivery_items WHERE delivery_id=? ORDER BY position, id', [
    deliveryId,
  ]);
}

/** Tìm tệp ảnh bàn giao cục bộ chưa bị xóa theo ID. */
export async function findUploadedDeliveryFileById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM uploaded_delivery_files WHERE id=? AND deleted_at IS NULL', [id]);
}

/** Tìm ảnh album còn khả dụng theo ID. */
export async function findAvailableAlbumPhotoById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM album_photos WHERE id=? AND available=1', [id]);
}

/** Tìm quyền lợi ảnh in tặng theo nguồn đơn chụp, hỗ trợ tùy chọn lock FOR UPDATE. */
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

/** Tạo mới bản ghi quyền lợi ảnh in tặng cho khách hàng. */
export async function insertPrintGiftEntitlement(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_gift_entitlements', data);
}

/** Tìm quyền lợi ảnh in tặng theo ID nội bộ. */
export async function findPrintGiftEntitlementById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_gift_entitlements WHERE id=?', [id]);
}

/** Quy đổi ID bên ngoài của ảnh bàn giao cục bộ sang ID nội bộ. */
export async function resolveUploadedDeliveryFileId(unit: SqlUnit, externalPhotoId: string) {
  return unit.resolve('uploaded_delivery_files', externalPhotoId, [
    'bookingdeliveryphotos',
    'conceptdeliveryphotos',
  ]);
}

/** Quy đổi ID bên ngoài của ảnh album Drive sang ID nội bộ. */
export async function resolveAlbumPhotoId(unit: SqlUnit, externalPhotoId: string) {
  return unit.resolve('album_photos', externalPhotoId, ['photos']);
}

/** Tìm bản ghi ảnh album theo ID nội bộ. */
export async function findAlbumPhotoById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM album_photos WHERE id=?', [id]);
}

/** Tải song song dữ liệu liên kết của đơn in (users, items, lịch sử trạng thái, shipping, payments). */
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

/** Tìm hoặc tạo danh mục tài chính theo tên và loại thu chi. */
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

/** Lock FOR UPDATE và tìm yêu cầu thanh toán đơn in theo mã reference. */
export async function findPrintPaymentByReferenceForUpdate(unit: SqlUnit, reference: string) {
  return unit.one("SELECT * FROM print_payments WHERE reference=? AND kind='payment' FOR UPDATE", [
    reference,
  ]);
}

/** Lock FOR UPDATE bản ghi đơn in theo ID nội bộ. */
export async function findPrintOrderByIdForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM print_orders WHERE id=? FOR UPDATE', [id]);
}

/** Gắn mã đơn in vào bản ghi giao dịch SePay đã nhận. */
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

/** Cập nhật trạng thái và thông tin đối soát của giao dịch SePay. */
export async function updateSepayReceipt(
  unit: SqlUnit,
  receiptId: string,
  data: Record<string, unknown>,
) {
  return unit.update('sepay_receipts', 'id', receiptId, data);
}

/** Ghi nhận một giao dịch thu hoặc chi vào sổ tài chính. */
export async function insertFinanceTransaction(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_transactions', data);
}

/** Cập nhật bản ghi thanh toán của đơn in. */
export async function updatePrintPayment(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('print_payments', 'id', id, data);
}

/** Cập nhật bản ghi đơn in ảnh. */
export async function updatePrintOrder(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('print_orders', 'id', id, data);
}

/** Thêm một dòng lịch sử thay đổi trạng thái đơn in. */
export async function insertPrintOrderStatusHistory(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_order_status_history', data);
}

/** Lock FOR UPDATE và lấy lịch sử chuyển trạng thái của đơn in theo thứ tự. */
export async function listPrintOrderStatusHistoryForUpdate(unit: SqlUnit, orderId: unknown) {
  return unit.rows(
    'SELECT old_status,new_status FROM print_order_status_history WHERE print_order_id=? ORDER BY id FOR UPDATE',
    [orderId],
  );
}

/** Lock FOR UPDATE và lấy used_quantity của quyền lợi ảnh in tặng theo ID. */
export async function findPrintGiftEntitlementUsedForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT used_quantity FROM print_gift_entitlements WHERE id=? FOR UPDATE', [id]);
}

/** Hoàn lại số lượt ảnh in tặng đã sử dụng khi đơn bị hủy trước khâu sản xuất. */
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

/** Liệt kê ID các đơn in awaiting_payment đã quá hạn thanh toán (expires_at). */
export async function listExpiredAwaitingPrintOrderIds(unit: SqlUnit) {
  return unit
    .rows(
      "SELECT id FROM print_orders WHERE status='awaiting_payment' AND expires_at <= UTC_TIMESTAMP(3)",
    )
    .catch(() => []);
}

/** Lock FOR UPDATE đơn in awaiting_payment đã quá hạn thanh toán để hủy tự động. */
export async function findExpiredAwaitingPrintOrderForUpdate(unit: SqlUnit, id: unknown) {
  return unit.one(
    "SELECT * FROM print_orders WHERE id=? AND status='awaiting_payment' AND expires_at <= UTC_TIMESTAMP(3) FOR UPDATE",
    [id],
  );
}

/** Vô hiệu hóa các yêu cầu thanh toán đang chờ của đơn in. */
export async function voidPendingPrintPayments(unit: SqlUnit, orderId: unknown, now: Date) {
  return unit.execute(
    "UPDATE print_payments SET status='void', updated_at=? WHERE print_order_id=? AND status='pending'",
    [now, orderId],
  );
}

/** Lưu thông tin tệp ảnh in mới tải lên vào cơ sở dữ liệu. */
export async function insertPrintUploadedFile(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_uploaded_files', data);
}

/** Quy đổi ID bên ngoài của tệp ảnh in tải lên sang ID nội bộ. */
export async function resolvePrintUploadedFileId(unit: SqlUnit, fileId: string) {
  return unit.resolve('print_uploaded_files', fileId, ['print_uploaded_files']);
}

/** Tìm tệp ảnh in chưa bị xóa theo ID nội bộ. */
export async function findActivePrintUploadedFileById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_uploaded_files WHERE id=? AND deleted_at IS NULL', [id]);
}

/** Lock FOR UPDATE bản ghi tệp ảnh in chưa bị xóa mềm theo ID nội bộ. */
export async function findActivePrintUploadedFileForUpdate(unit: SqlUnit, id: string) {
  return unit.one(
    'SELECT * FROM print_uploaded_files WHERE id=? AND deleted_at IS NULL FOR UPDATE',
    [id],
  );
}

/** Kiểm tra tệp ảnh in có đang được dùng trong đơn in chưa hoàn thành hay không. */
export async function findActiveOrderItemByUploadFileId(unit: SqlUnit, uploadFileId: string) {
  return unit.one(
    "SELECT o.id FROM print_order_items i JOIN print_orders o ON o.id=i.print_order_id WHERE i.upload_file_id=? AND o.status NOT IN ('completed','cancelled') LIMIT 1",
    [uploadFileId],
  );
}

/** Cập nhật thông tin bản ghi tệp ảnh in đã tải lên. */
export async function updatePrintUploadedFile(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('print_uploaded_files', 'id', id, data);
}

/** Quy đổi ID người dùng bên ngoài sang ID nội bộ. */
export async function resolveUserId(unit: SqlUnit, externalId: string) {
  return unit.resolve('users', externalId, ['users']);
}

/** Liệt kê danh sách quyền lợi ảnh in tặng của một khách hàng. */
export async function listPrintGiftEntitlementsByClient(unit: SqlUnit, clientId: string) {
  return unit.rows(
    'SELECT * FROM print_gift_entitlements WHERE client_id=? ORDER BY created_at DESC',
    [clientId],
  );
}

/** Lock FOR UPDATE và kiểm tra tài khoản khách hàng đang hoạt động (role 6). */
export async function findActiveClientForUpdate(unit: SqlUnit, clientId: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=6 AND is_active=1 FOR UPDATE', [
    clientId,
  ]);
}

/** Lock FOR UPDATE và tìm đơn in theo khách hàng và khóa idempotency (checkout_key). */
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

/** Lock FOR UPDATE total_quantity và used_quantity của quyền lợi ảnh in tặng. */
export async function findPrintGiftEntitlementQuotaForUpdate(unit: SqlUnit, id: string) {
  return unit.one(
    'SELECT total_quantity, used_quantity FROM print_gift_entitlements WHERE id=? FOR UPDATE',
    [id],
  );
}

/** Cộng thêm số lượt ảnh in tặng đã sử dụng. */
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

/** Tạo mới bản ghi đơn in ảnh. */
export async function insertPrintOrder(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_orders', data);
}

/** Tạo mới bản ghi thanh toán hoặc hoàn tiền cho đơn in. */
export async function insertPrintPayment(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_payments', data);
}

/** Tạo mới một dòng mục ảnh in trong đơn hàng. */
export async function insertPrintOrderItem(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_order_items', data);
}

/** Lưu thông tin người nhận và giao hàng cho đơn in. */
export async function insertPrintShippingInformation(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('print_shipping_information', data);
}

/** Tìm bản ghi đơn in ảnh theo ID nội bộ. */
export async function findPrintOrderById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM print_orders WHERE id=?', [id]);
}

/** Truy vấn danh sách đơn in ảnh kèm tổng số bản ghi theo điều kiện lọc và phân trang. */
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

/** Quy đổi ID đơn in bên ngoài sang ID nội bộ. */
export async function resolvePrintOrderId(unit: SqlUnit, printOrderId: string) {
  return unit.resolve('print_orders', printOrderId, ['print_orders']);
}

/** Quy đổi ID mục hàng đơn in bên ngoài sang ID nội bộ. */
export async function resolvePrintOrderItemId(unit: SqlUnit, printItemId: string) {
  return unit.resolve('print_order_items', printItemId, ['print_order_items']);
}

/** Tìm mục hàng của đơn in theo ID mục hàng và ID đơn in. */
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

/** Tìm bản ghi tệp ảnh in theo ID kể cả khi đã xóa mềm. */
export async function findPrintUploadedFileByIdAny(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT * FROM print_uploaded_files WHERE id=?', [id]);
}

/** Lock FOR UPDATE thông tin giao hàng của đơn in theo print_order_id. */
export async function findPrintShippingForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM print_shipping_information WHERE print_order_id=? FOR UPDATE', [
    orderId,
  ]);
}

/** Cập nhật thông tin giao nhận và vận đơn cho đơn in. */
export async function updatePrintShippingInformation(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('print_shipping_information', 'id', id, data);
}

/** Quy đổi ID tùy chọn danh mục in bên ngoài sang ID nội bộ theo bảng tương ứng. */
export async function resolvePrintOptionId(
  unit: SqlUnit,
  table: 'print_materials' | 'print_sizes' | 'print_frames' | 'print_glasses',
  externalId: string,
) {
  return unit.resolve(table, externalId, [table]);
}

/** Lock FOR UPDATE yêu cầu thanh toán đang pending của đơn in. */
export async function findPendingPrintPaymentForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT * FROM print_payments WHERE print_order_id=? AND kind='payment' AND status='pending' FOR UPDATE",
    [orderId],
  );
}

/** Tính tổng số tiền thanh toán đã hoàn tất của đơn in. */
export async function sumPaidPrintPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ s: string }>(
    "SELECT COALESCE(SUM(amount),0) AS s FROM print_payments WHERE print_order_id=? AND kind='payment' AND status='paid'",
    [orderId],
  );
}

/** Tính tổng số tiền đã hoàn cho đơn in. */
export async function sumRefundPrintPayments(unit: SqlUnit, orderId: string) {
  return unit.one<{ s: string }>(
    "SELECT COALESCE(SUM(amount),0) AS s FROM print_payments WHERE print_order_id=? AND kind='refund'",
    [orderId],
  );
}
