import { SqlProblem, type SqlUnit } from '../../mysql/database';

/** Đọc cấu hình runtime từ bảng job_runtime (tùy chọn lock FOR UPDATE). */
export async function findJobRuntime(unit: SqlUnit, lock = false) {
  return unit.one('SELECT * FROM job_runtime WHERE id=?' + (lock ? ' FOR UPDATE' : ''), [
    'background-jobs',
  ]);
}

/** Khởi tạo bản ghi mặc định trong job_runtime nếu chưa tồn tại. */
export async function ensureJobRuntimeRow(unit: SqlUnit, mode: string, namespace: string) {
  return unit.execute(
    'INSERT IGNORE INTO job_runtime (id,mode,namespace,updated_at) VALUES (?,?,?,UTC_TIMESTAMP(3))',
    ['background-jobs', mode, namespace],
  );
}

/** Lấy service_type của đơn hàng từ bảng orders theo orderId nội bộ. */
export async function findOrderServiceType(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT service_type FROM orders WHERE id=?', [orderId]);
}

/** Lock (FOR UPDATE) và tìm bản ghi trong background_operations theo actor_id và command_key (idempotency). */
export async function findOperationByCommandKeyForUpdate(
  unit: SqlUnit,
  actorId: string,
  key: string,
) {
  return unit.one(
    'SELECT * FROM background_operations WHERE actor_id=? AND command_key=? FOR UPDATE',
    [actorId, key],
  );
}

/** Lock (FOR UPDATE) và lấy version hiện tại của album trong bảng albums theo order_id. */
export async function findAlbumVersionForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT version FROM albums WHERE order_id=? FOR UPDATE', [orderId]);
}

/** Kiểm tra đơn hàng có background operation đang active=1 trong bảng background_operations hay không. */
export async function findActiveOperationByOrder(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT id FROM background_operations WHERE order_id=? AND active=1', [orderId]);
}

/** Thêm mới một bản ghi vào bảng background_operations. */
export async function insertBackgroundOperation(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('background_operations', row);
}

/** Tìm tối đa 100 operation pending đến hạn hoặc running hết hạn lease trong background_operations để đẩy vào queue. */
export async function findPendingOrStaleOperations(unit: SqlUnit, namespace: string) {
  return unit.rows(
    "SELECT id,status,lease_token FROM background_operations WHERE namespace=? AND active=1 AND ((status='pending' AND next_attempt_at<=UTC_TIMESTAMP(3)) OR (status='running' AND locked_until<=UTC_TIMESTAMP(3))) ORDER BY next_attempt_at,id LIMIT 100",
    [namespace],
  );
}

/** Đánh dấu operation trong background_operations thành failed (khớp status và lease_token) khi job BullMQ đã lỗi. */
export async function markOperationFailedFromQueue(
  unit: SqlUnit,
  id: string,
  status: string,
  leaseToken: string | null,
) {
  return unit.execute(
    "UPDATE background_operations SET status='failed',active=0,message=?,completed_at=UTC_TIMESTAMP(3),lease_token=NULL,locked_until=NULL,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND status=? AND lease_token<=>?",
    ['Tác vụ đã dừng sau nhiều lần lỗi. Vui lòng gửi yêu cầu mới.', id, status, leaseToken],
  );
}

/** Lock (FOR UPDATE) và claim quyền thực thi một operation hợp lệ trong background_operations với lease_token mới. */
export async function claimOperationForExecution(
  unit: SqlUnit,
  value: string,
  namespace: string,
  token: string,
): Promise<Record<string, any> | null> {
  const id = await unit.resolve('background_operations', value, ['backgroundoperations']);
  const current = await unit.one(
    "SELECT b.*,o.service_type FROM background_operations b JOIN orders o ON o.id=b.order_id WHERE b.id=? AND b.namespace=? AND b.active=1 AND ((b.status='pending' AND b.next_attempt_at<=UTC_TIMESTAMP(3)) OR (b.status='running' AND b.locked_until<=UTC_TIMESTAMP(3))) FOR UPDATE",
    [id, namespace],
  );
  if (!current) return null;
  await unit.update('background_operations', 'id', id, {
    status: 'running',
    lease_token: token,
    locked_until: new Date(Date.now() + 120000),
    attempts: current.attempts + 1,
    updated_at: new Date(),
  });
  return { ...current, id, attempts: current.attempts + 1 };
}

/** Gia hạn locked_until thêm 120 giây cho operation đang running khớp id và lease_token. */
export async function renewOperationLease(unit: SqlUnit, id: string, token: string) {
  return unit.execute(
    "UPDATE background_operations SET locked_until=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 120 SECOND) WHERE id=? AND lease_token=? AND status='running' AND locked_until>UTC_TIMESTAMP(3)",
    [id, token],
  );
}

/** Cập nhật thông điệp tiến độ hiện hành cho tác vụ đồng bộ đang chạy khớp id và lease_token. */
export async function updateRunningOperationMessage(
  unit: SqlUnit,
  id: string,
  token: string,
  message: string,
) {
  return unit.execute(
    "UPDATE background_operations SET message=?,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND lease_token=? AND status='running'",
    [message, id, token],
  );
}

/** Lấy danh sách URL thư mục Google Drive từ albums và album_folders theo order_id (lỗi 404 nếu chưa có album). */
export async function findAlbumFolderUrls(unit: SqlUnit, orderId: string) {
  const album = await unit.one('SELECT id FROM albums WHERE order_id=?', [orderId]);
  if (!album) throw new SqlProblem(404, 'Chưa có album để đồng bộ.');
  return (
    await unit.rows(
      'SELECT drive_folder_id,resource_key FROM album_folders WHERE album_id=? ORDER BY position',
      [album.id],
    )
  ).map(
    (folder) =>
      `https://drive.google.com/drive/folders/${folder.drive_folder_id}${folder.resource_key ? '?resourcekey=' + encodeURIComponent(folder.resource_key) : ''}`,
  );
}

/** Đánh dấu operation trong background_operations thành succeeded khi lease_token và locked_until còn hiệu lực. */
export async function completeOperationLease(
  unit: SqlUnit,
  id: string,
  namespace: string,
  token: string,
) {
  return unit.execute(
    "UPDATE background_operations SET status='succeeded',active=0,message=?,completed_at=UTC_TIMESTAMP(3),updated_at=UTC_TIMESTAMP(3),lease_token=NULL,locked_until=NULL WHERE id=? AND namespace=? AND status='running' AND lease_token=? AND locked_until>UTC_TIMESTAMP(3)",
    ['Đã đồng bộ ảnh.', id, namespace, token],
  );
}

/** Cập nhật operation trong background_operations sang failed (nếu terminal) hoặc pending để retry với next_attempt_at. */
export async function failOrRetryOperation(
  unit: SqlUnit,
  id: string,
  token: string,
  terminal: boolean,
  message: string,
  nextAttemptAt: Date,
) {
  return unit.execute(
    "UPDATE background_operations SET status=?,active=?,message=?,next_attempt_at=?,lease_token=NULL,locked_until=NULL,completed_at=?,updated_at=UTC_TIMESTAMP(3) WHERE id=? AND lease_token=? AND status='running'",
    [
      terminal ? 'failed' : 'pending',
      !terminal,
      message,
      nextAttemptAt,
      terminal ? new Date() : null,
      id,
      token,
    ],
  );
}

/** Lấy background operation được tạo gần nhất của một đơn hàng từ bảng background_operations. */
export async function findLatestOperationByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT * FROM background_operations WHERE order_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
    [orderId],
  );
}

/** Quy đổi external ID và lấy bản ghi background_operations kèm service_type từ bảng orders. */
export async function findOperationWithServiceById(unit: SqlUnit, operationId: string) {
  const id = await unit.resolve('background_operations', operationId, ['backgroundoperations']);
  return unit.one(
    'SELECT b.*,o.service_type FROM background_operations b JOIN orders o ON o.id=b.order_id WHERE b.id=?',
    [id],
  );
}
