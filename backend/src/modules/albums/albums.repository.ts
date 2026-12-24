import { randomBytes, randomUUID } from 'node:crypto';
import { json, readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';

export type AlbumService = 'yearbook' | 'concept';

export interface AlbumAccess {
  orderId: string;
  order: Record<string, any>;
  staff: boolean;
  owner: boolean;
  open: boolean;
  paid: boolean;
}

/** Resolve ID nội bộ trong bảng orders từ external hoặc legacy ID theo loại dịch vụ. */
export async function resolveOrderIdForAlbum(unit: SqlUnit, service: AlbumService, id: string) {
  return unit.resolve('orders', id, [service === 'yearbook' ? 'bookings' : 'conceptorders']);
}

/** Chuyển ID nội bộ của orders sang external ID công khai. */
export async function externalOrderId(unit: SqlUnit, orderId: string) {
  return unit.external('orders', orderId);
}

/** Truy vấn orders join yearbook_orders/concept_orders để kiểm tra quyền truy cập album (hỗ trợ FOR UPDATE khi write=true). */
export async function findOrderForAlbumAccess(
  unit: SqlUnit,
  service: AlbumService,
  orderId: string,
  write: boolean,
) {
  return unit.one(
    `SELECT o.*,s.* FROM orders o JOIN ${service === 'yearbook' ? 'yearbook_orders' : 'concept_orders'} s ON s.order_id=o.id WHERE o.id=? AND o.service_type=?${write ? ' FOR UPDATE' : ''}`,
    [orderId, service],
  );
}

/** Tìm bản ghi trong order_crew nếu user đang thuộc ekip active của đơn hàng (chưa expired/released). */
export async function findActiveOrderCrew(unit: SqlUnit, orderId: string, userId: string) {
  return unit.one(
    "SELECT id FROM order_crew WHERE order_id=? AND user_id=? AND phase IN ('assigned','resource') AND (status IS NULL OR status NOT IN ('expired','released')) LIMIT 1",
    [orderId, userId],
  );
}

/** Kiểm tra đơn hàng đã thanh toán khoản balance trong payment_requests hay chưa. */
export async function hasPaidBalancePaymentRequest(unit: SqlUnit, orderId: string) {
  return !!(await unit.one(
    "SELECT id FROM payment_requests WHERE order_id=? AND kind='balance' AND status='paid' LIMIT 1",
    [orderId],
  ));
}

/** Kiểm tra đơn hàng đã có lịch chụp được tạo hay chưa. */
export async function hasOrderSchedule(unit: SqlUnit, orderId: string) {
  return !!(await unit.one('SELECT id FROM schedules WHERE order_id=?', [orderId]));
}

/** Resolve ID nội bộ của revision_requests từ ID số hoặc legacy_id_map theo order_id (ném 400/404 nếu không hợp lệ). */
export async function resolveRevision(unit: SqlUnit, value: unknown, orderId: string) {
  if (
    typeof value !== 'string' ||
    !/^(?:[1-9]\d{0,19}|[a-f0-9]{24}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(
      value,
    )
  )
    throw new SqlProblem(400, 'Mã yêu cầu chỉnh sửa không hợp lệ.');
  if (/^[1-9]\d{0,19}$/.test(value)) return unit.resolve('revision_requests', value);
  const rows = await unit.rows(
    "SELECT DISTINCT CAST(m.target_id AS CHAR) AS id FROM legacy_id_map m JOIN revision_requests r ON r.id=m.target_id WHERE m.target_table='revision_requests' AND m.source_id=? AND r.order_id=?",
    [value.toLowerCase(), orderId],
  );
  if (rows.length !== 1) throw new SqlProblem(404, 'Không tìm thấy yêu cầu chỉnh sửa.');
  return rows[0].id as string;
}

/** Lấy album hiện có của đơn hàng hoặc khởi tạo album nháp mới nếu chưa tồn tại. */
export async function ensureAlbum(
  unit: SqlUnit,
  service: AlbumService,
  orderId: string,
  title = 'Album',
): Promise<Record<string, any>> {
  let album = await unit.one<Record<string, any>>('SELECT * FROM albums WHERE order_id=?', [
    orderId,
  ]);
  if (!album) {
    const id = await unit.insert('albums', {
      order_id: orderId,
      service_type: service,
      title,
      public_id: randomBytes(18).toString('base64url'),
      status: 'draft',
      version: 0,
      selection_limit: 0,
      selection_round: 0,
      extra_amount: 0,
      delivery_version: 0,
      allow_download: service === 'concept',
      created_at: new Date(),
      updated_at: new Date(),
    });
    album = (await unit.one('SELECT * FROM albums WHERE id=?', [id]))!;
  }
  return album;
}

/** Tìm bản ghi trong albums theo order_id (tùy chọn lock FOR UPDATE). */
export async function findAlbumByOrderId(unit: SqlUnit, orderId: string, forUpdate = false) {
  return unit.one<Record<string, any>>(
    `SELECT * FROM albums WHERE order_id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [orderId],
  );
}

/** Cập nhật các cột chỉ định trong bảng albums theo id. */
export async function updateAlbumById(
  unit: SqlUnit,
  albumId: string,
  changes: Record<string, unknown>,
) {
  return unit.update('albums', 'id', albumId, changes);
}

/** Tăng version của bản ghi albums lên 1 và cập nhật updated_at. */
export async function incrementAlbumVersion(unit: SqlUnit, albumId: string, version: number) {
  return unit.update('albums', 'id', albumId, { version: version + 1, updated_at: new Date() });
}

/** Tìm bản ghi albums đang share khớp public_id, token_hash và service_type (khác draft, tùy chọn FOR UPDATE). */
export async function findSharedAlbumRow(
  unit: SqlUnit,
  publicId: string,
  tokenHash: string,
  service: AlbumService,
  write: boolean,
) {
  return unit.one(
    `SELECT * FROM albums WHERE public_id=? AND token_hash=? AND shared=1 AND service_type=? AND status<>'draft'${write ? ' FOR UPDATE' : ''}`,
    [publicId, tokenHash, service],
  );
}

/** Truy vấn orders join yearbook_orders/concept_orders theo orderId để kiểm tra trạng thái mở album chia sẻ. */
export async function findOrderForSharedAccess(
  unit: SqlUnit,
  service: AlbumService,
  orderId: string,
) {
  return unit.one(
    `SELECT o.*,s.* FROM orders o JOIN ${service === 'yearbook' ? 'yearbook_orders' : 'concept_orders'} s ON s.order_id=o.id WHERE o.id=?`,
    [orderId],
  );
}

/** Chuyển ID nội bộ của album_photos sang external ID. */
export async function externalAlbumPhotoId(unit: SqlUnit, id: string) {
  return unit.external('album_photos', id);
}

/** Resolve ID nội bộ trong bảng album_photos từ external hoặc legacy ID. */
export async function resolveAlbumPhotoId(unit: SqlUnit, value: unknown) {
  return unit.resolve('album_photos', value);
}

/** Chuyển ID nội bộ của revision_requests sang external ID. */
export async function externalRevisionRequestId(unit: SqlUnit, id: string) {
  return unit.external('revision_requests', id);
}

/** Lấy danh sách ảnh Drive trong album_photos hiển thị theo quyền staff/khách (lọc version >= 0 và đã bàn giao). */
export async function findVisibleAlbumPhotos(
  unit: SqlUnit,
  albumId: string,
  orderId: string,
  staff: boolean,
) {
  return unit.rows(
    `SELECT p.* FROM album_photos p WHERE p.album_id=?${staff ? '' : ' AND p.version>=0'} AND (p.version<=0 OR EXISTS(SELECT 1 FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE i.album_photo_id=p.id AND d.order_id=?)) ORDER BY p.version,p.position`,
    [albumId, orderId],
  );
}

/** Lấy danh sách thư mục Google Drive gắn với album theo thứ tự. */
export async function findAlbumFolders(unit: SqlUnit, albumId: string) {
  return unit.rows('SELECT * FROM album_folders WHERE album_id=? ORDER BY position', [albumId]);
}

/** Lấy danh sách thư mục Google Drive của album theo mã đơn hàng. */
export async function findAlbumFoldersByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT f.* FROM album_folders f JOIN albums a ON a.id=f.album_id WHERE a.order_id=? ORDER BY f.position',
    [orderId],
  );
}

/** Lấy các đợt finalize chọn ảnh trong album_selection_rounds theo thứ tự round_no. */
export async function findAlbumSelectionRounds(unit: SqlUnit, albumId: string) {
  return unit.rows('SELECT * FROM album_selection_rounds WHERE album_id=? ORDER BY round_no', [
    albumId,
  ]);
}

/** Lấy danh sách ảnh đã lưu trong album_selections của một round theo position. */
export async function findAlbumSelectionsByRound(unit: SqlUnit, roundId: string) {
  return unit.rows('SELECT * FROM album_selections WHERE round_id=? ORDER BY position', [roundId]);
}

/** Lấy các yêu cầu chỉnh sửa kèm mã tham chiếu thanh toán theo đơn hàng. */
export async function findRevisionsWithPaymentByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT r.*,p.reference FROM revision_requests r LEFT JOIN payment_requests p ON p.id=r.payment_request_id WHERE r.order_id=? ORDER BY r.id',
    [orderId],
  );
}

/** Lấy danh sách mục góp ý trong một yêu cầu chỉnh sửa theo thứ tự. */
export async function findRevisionItemsOrdered(unit: SqlUnit, revisionId: string) {
  return unit.rows('SELECT * FROM revision_items WHERE revision_id=? ORDER BY position', [
    revisionId,
  ]);
}

/** Lấy tất cả mục góp ý thuộc một yêu cầu chỉnh sửa. */
export async function findRevisionItems(unit: SqlUnit, revisionId: string) {
  return unit.rows('SELECT * FROM revision_items WHERE revision_id=?', [revisionId]);
}

/** Đánh dấu available=0 cho toàn bộ ảnh trong album_photos thuộc một version của album. */
export async function markAlbumPhotosUnavailable(unit: SqlUnit, albumId: string, version: number) {
  return unit.execute(
    'UPDATE album_photos SET available=0,updated_at=UTC_TIMESTAMP(3) WHERE album_id=? AND version=?',
    [albumId, version],
  );
}

/** Xóa các bản ghi ảnh cũ không còn trong nguồn Drive (available=0, chưa chọn và chưa bị tham chiếu). */
export async function deleteUnavailableAlbumPhotos(
  unit: SqlUnit,
  albumId: string,
  version: number,
) {
  return unit.execute(
    `DELETE FROM album_photos
     WHERE album_id=? AND version=? AND available=0 AND selected=0
       AND NOT EXISTS(SELECT 1 FROM album_selections s WHERE s.photo_id=album_photos.id)
       AND NOT EXISTS(SELECT 1 FROM uploaded_delivery_files u WHERE u.original_photo_id=album_photos.id)
       AND NOT EXISTS(SELECT 1 FROM delivery_items d WHERE d.album_photo_id=album_photos.id)
       AND NOT EXISTS(SELECT 1 FROM revision_items r WHERE r.album_photo_id=album_photos.id)`,
    [albumId, version],
  );
}

/** Tìm ảnh album theo mã tệp Google Drive và phiên bản. */
export async function findAlbumPhotoByDriveId(
  unit: SqlUnit,
  albumId: string,
  version: number,
  driveId: string,
) {
  return unit.one('SELECT * FROM album_photos WHERE album_id=? AND version=? AND drive_id=?', [
    albumId,
    version,
    driveId,
  ]);
}

/** Cập nhật các cột chỉ định trong bảng album_photos theo id. */
export async function updateAlbumPhoto(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('album_photos', 'id', id, data);
}

/** Thêm mới một bản ghi ảnh vào album. */
export async function insertAlbumPhoto(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_photos', data);
}

/** Thay thế toàn bộ danh sách thư mục Google Drive của album. */
export async function replaceAlbumFolders(
  unit: SqlUnit,
  albumId: string,
  folders: { id: string; resourceKey?: string; name?: string }[],
) {
  await unit.execute('DELETE FROM album_folders WHERE album_id=?', [albumId]);
  for (const [position, f] of folders.entries())
    await unit.insert('album_folders', {
      album_id: albumId,
      drive_folder_id: f.id,
      resource_key: f.resourceKey || null,
      name: f.name || null,
      position,
    });
}

/** Lấy danh sách ảnh gốc (version=0, selected=1) trong album_photos để finalize. */
export async function findSelectedPhotosForFinalize(unit: SqlUnit, albumId: string) {
  return unit.rows(
    'SELECT * FROM album_photos WHERE album_id=? AND version=0 AND selected=1 ORDER BY position',
    [albumId],
  );
}

/** Tính round_no tiếp theo trong album_selection_rounds cho album. */
export async function findNextSelectionRoundNo(unit: SqlUnit, albumId: string) {
  return Number(
    (await unit.one(
      'SELECT COALESCE(MAX(round_no),0)+1 AS n FROM album_selection_rounds WHERE album_id=?',
      [albumId],
    ))!.n,
  );
}

/** Thêm một bản ghi mới vào bảng album_selection_rounds. */
export async function insertSelectionRound(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_selection_rounds', data);
}

/** Lưu snapshot một ảnh đã chọn vào bảng album_selections. */
export async function insertAlbumSelection(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_selections', data);
}

/** Hủy hiệu lực các yêu cầu thanh toán phí chọn thêm đang chờ của đơn hàng. */
export async function voidPendingExtraPaymentRequests(unit: SqlUnit, orderId: string) {
  return unit.execute(
    "UPDATE payment_requests SET status='void' WHERE order_id=? AND kind='extra' AND status='pending'",
    [orderId],
  );
}

/** Tính tổng số tiền phát sinh chọn thêm đã thanh toán ròng sau hoàn tiền của đơn hàng. */
export async function findExtraAndRefundPaidTotal(unit: SqlUnit, orderId: string) {
  const row = await unit.one(
    "SELECT COALESCE(SUM(CASE WHEN kind='extra' THEN amount WHEN kind='refund' THEN -amount ELSE 0 END),0) AS paid FROM payments WHERE order_id=?",
    [orderId],
  );
  return Number(row!.paid);
}

/** Cập nhật các cột chỉ định trong bảng concept_orders theo order_id. */
export async function updateConceptOrderFields(
  unit: SqlUnit,
  orderId: string,
  data: Record<string, unknown>,
) {
  return unit.update('concept_orders', 'order_id', orderId, data);
}

/** Lấy danh sách ảnh đã sync để chuẩn bị bàn giao (version=-1, available=1) trong album_photos. */
export async function findStagedAlbumPhotos(unit: SqlUnit, albumId: string) {
  return unit.rows(
    'SELECT * FROM album_photos WHERE album_id=? AND version=-1 AND available=1 ORDER BY position',
    [albumId],
  );
}

/** Lấy ID đợt chọn ảnh mới nhất trong album_selection_rounds của album. */
export async function findLatestSelectionRound(unit: SqlUnit, albumId: string) {
  return unit.one(
    'SELECT id FROM album_selection_rounds WHERE album_id=? ORDER BY round_no DESC LIMIT 1',
    [albumId],
  );
}

/** Lấy danh sách name_snapshot của các ảnh trong một round của album_selections. */
export async function findSelectionNamesByRound(unit: SqlUnit, roundId: string) {
  return unit.rows(
    'SELECT name_snapshot FROM album_selections WHERE round_id=? ORDER BY position',
    [roundId],
  );
}

/** Lấy toàn bộ yêu cầu chỉnh sửa của đơn hàng. */
export async function findRevisionRequestsByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM revision_requests WHERE order_id=?', [orderId]);
}

/** Thêm mới bản ghi revision_requests và lưu mapping legacy ID. */
export async function insertRevisionRequest(unit: SqlUnit, data: Record<string, unknown>) {
  const revision = await unit.insert('revision_requests', data);
  await unit.remember('albums', randomUUID(), 'revision_requests', revision);
  return revision;
}

/** Thêm mới một mục góp ý vào yêu cầu chỉnh sửa. */
export async function insertRevisionItem(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('revision_items', data);
}

/** Tìm yêu cầu chỉnh sửa theo mã yêu cầu và mã đơn hàng. */
export async function findRevisionRequestByIdAndOrder(
  unit: SqlUnit,
  requestId: string,
  orderId: string,
) {
  return unit.one('SELECT * FROM revision_requests WHERE id=? AND order_id=?', [
    requestId,
    orderId,
  ]);
}

/** Tìm yêu cầu chỉnh sửa có phí đã thanh toán để bắt đầu xử lý retouch. */
export async function findPaidRevisionRequestForStart(
  unit: SqlUnit,
  requestId: string,
  orderId: string,
) {
  return unit.one(
    "SELECT * FROM revision_requests WHERE id=? AND order_id=? AND kind='paid' AND status='paid'",
    [requestId, orderId],
  );
}

/** Cập nhật trạng thái đã xử lý cho một mục góp ý chỉnh sửa. */
export async function updateRevisionItemResolved(unit: SqlUnit, id: string, resolved: boolean) {
  return unit.update('revision_items', 'id', id, { resolved });
}

/** Cập nhật các cột chỉ định trong bảng revision_requests theo id. */
export async function updateRevisionRequest(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('revision_requests', 'id', id, data);
}

/** Đánh dấu hoàn tất các yêu cầu chỉnh sửa có phí đang ở trạng thái xử lý của đơn hàng. */
export async function resolveProcessingPaidRevisions(unit: SqlUnit, orderId: string) {
  return unit.execute(
    "UPDATE revision_requests SET status='resolved',resolved_at=UTC_TIMESTAMP(3) WHERE order_id=? AND kind='paid' AND status='processing'",
    [orderId],
  );
}

/** Kiểm tra đơn hàng còn yêu cầu chỉnh sửa có phí nào chưa kết thúc hay không. */
export async function hasOpenPaidRevisions(unit: SqlUnit, orderId: string) {
  return !!(await unit.one(
    "SELECT id FROM revision_requests WHERE order_id=? AND kind='paid' AND status NOT IN ('resolved','declined') LIMIT 1",
    [orderId],
  ));
}

/** Kiểm tra còn mục góp ý nào chưa xử lý ở phiên bản bàn giao hiện tại hay không. */
export async function hasUnresolvedRevisionItems(
  unit: SqlUnit,
  orderId: string,
  deliveryVersion: number,
) {
  return !!(await unit.one(
    "SELECT i.id FROM revision_items i JOIN revision_requests r ON r.id=i.revision_id WHERE r.order_id=? AND i.resolved=0 AND ((r.kind='free' AND r.delivery_version=?) OR (r.kind='paid' AND r.status='processing')) LIMIT 1",
    [orderId, deliveryVersion],
  ));
}

/** Tìm fingerprint trong command_receipts theo scope và dedupe_key để kiểm tra idempotency. */
export async function findCommandReceiptFingerprint(
  unit: SqlUnit,
  scope: string,
  dedupeKey: string,
) {
  return unit.one('SELECT fingerprint FROM command_receipts WHERE scope=? AND dedupe_key=?', [
    scope,
    dedupeKey,
  ]);
}

/** Đếm số ảnh nháp khả dụng đang được chọn trong album. */
export async function countSelectedAvailablePhotos(unit: SqlUnit, albumId: string) {
  const row = await unit.one(
    'SELECT COUNT(*) AS n FROM album_photos WHERE album_id=? AND version=0 AND available=1 AND selected=1',
    [albumId],
  );
  return Number(row!.n);
}

/** Kiểm tra album có ít nhất một ảnh nháp khả dụng hay không. */
export async function hasAvailableDraftPhoto(unit: SqlUnit, albumId: string) {
  return !!(await unit.one(
    'SELECT id FROM album_photos WHERE album_id=? AND version=0 AND available=1 LIMIT 1',
    [albumId],
  ));
}

/** Tìm ảnh nháp khả dụng theo mã Google Drive để xác thực ảnh bìa. */
export async function findAlbumPhotoByDriveIdAvailable(
  unit: SqlUnit,
  albumId: string,
  driveId: string,
) {
  return unit.one(
    'SELECT id FROM album_photos WHERE album_id=? AND drive_id=? AND version=0 AND available=1',
    [albumId, driveId],
  );
}

/** Tìm ảnh theo mã ảnh và mã album tương ứng. */
export async function findAlbumPhotoByIdAndAlbum(unit: SqlUnit, id: string, albumId: string) {
  return unit.one('SELECT * FROM album_photos WHERE id=? AND album_id=?', [id, albumId]);
}

/** Tìm ID đợt chọn ảnh trong album_selection_rounds theo album_id và round_no. */
export async function findSelectionRoundByNumber(unit: SqlUnit, albumId: string, round: number) {
  return unit.one('SELECT id FROM album_selection_rounds WHERE album_id=? AND round_no=?', [
    albumId,
    round,
  ]);
}

/** Lấy danh sách name_snapshot trong album_selections của một round để export. */
export async function findSelectionExportNamesByRound(unit: SqlUnit, roundId: string) {
  return unit.rows(
    'SELECT name_snapshot AS name FROM album_selections WHERE round_id=? ORDER BY position',
    [roundId],
  );
}

/** Lấy danh sách tên các ảnh nháp đang được chọn để xuất danh sách. */
export async function findSelectedDraftPhotosForExport(unit: SqlUnit, albumId: string) {
  return (
    await unit.rows(
      'SELECT drive_metadata FROM album_photos WHERE album_id=? AND version=0 AND available=1 AND selected=1 ORDER BY position',
      [albumId],
    )
  ).map((p) => ({ name: readJson<Record<string, any>>(p.drive_metadata, {}).name }));
}

/** Ghi log sự kiện album vào order_events và tăng version của đơn hàng trong orders. */
export async function albumEvent(
  unit: SqlUnit,
  access: AlbumAccess,
  service: AlbumService,
  operation: string,
  user: SqlActor,
  message: string,
) {
  await unit.insert('order_events', {
    order_id: access.orderId,
    source: service === 'yearbook' ? 'workflow' : 'concept',
    action: 'album.' + operation,
    message,
    audience: 'admin',
    actor_id: user.sqlId,
    occurred_at: new Date(),
  });
  await unit.execute('UPDATE orders SET version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?', [
    access.orderId,
  ]);
}
