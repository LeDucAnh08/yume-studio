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

export async function resolveOrderIdForAlbum(unit: SqlUnit, service: AlbumService, id: string) {
  return unit.resolve('orders', id, [service === 'yearbook' ? 'bookings' : 'conceptorders']);
}

export async function externalOrderId(unit: SqlUnit, orderId: string) {
  return unit.external('orders', orderId);
}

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

export async function findActiveOrderCrew(unit: SqlUnit, orderId: string, userId: string) {
  return unit.one(
    "SELECT id FROM order_crew WHERE order_id=? AND user_id=? AND phase IN ('assigned','resource') AND (status IS NULL OR status NOT IN ('expired','released')) LIMIT 1",
    [orderId, userId],
  );
}

export async function hasPaidBalancePaymentRequest(unit: SqlUnit, orderId: string) {
  return !!(await unit.one(
    "SELECT id FROM payment_requests WHERE order_id=? AND kind='balance' AND status='paid' LIMIT 1",
    [orderId],
  ));
}

export async function hasOrderSchedule(unit: SqlUnit, orderId: string) {
  return !!(await unit.one('SELECT id FROM schedules WHERE order_id=?', [orderId]));
}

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

export async function findAlbumByOrderId(unit: SqlUnit, orderId: string, forUpdate = false) {
  return unit.one<Record<string, any>>(
    `SELECT * FROM albums WHERE order_id=?${forUpdate ? ' FOR UPDATE' : ''}`,
    [orderId],
  );
}

export async function updateAlbumById(
  unit: SqlUnit,
  albumId: string,
  changes: Record<string, unknown>,
) {
  return unit.update('albums', 'id', albumId, changes);
}

export async function incrementAlbumVersion(unit: SqlUnit, albumId: string, version: number) {
  return unit.update('albums', 'id', albumId, { version: version + 1, updated_at: new Date() });
}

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

export async function externalAlbumPhotoId(unit: SqlUnit, id: string) {
  return unit.external('album_photos', id);
}

export async function resolveAlbumPhotoId(unit: SqlUnit, value: unknown) {
  return unit.resolve('album_photos', value);
}

export async function externalRevisionRequestId(unit: SqlUnit, id: string) {
  return unit.external('revision_requests', id);
}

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

export async function findAlbumFolders(unit: SqlUnit, albumId: string) {
  return unit.rows('SELECT * FROM album_folders WHERE album_id=? ORDER BY position', [albumId]);
}

export async function findAlbumFoldersByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT f.* FROM album_folders f JOIN albums a ON a.id=f.album_id WHERE a.order_id=? ORDER BY f.position',
    [orderId],
  );
}

export async function findAlbumSelectionRounds(unit: SqlUnit, albumId: string) {
  return unit.rows('SELECT * FROM album_selection_rounds WHERE album_id=? ORDER BY round_no', [
    albumId,
  ]);
}

export async function findAlbumSelectionsByRound(unit: SqlUnit, roundId: string) {
  return unit.rows('SELECT * FROM album_selections WHERE round_id=? ORDER BY position', [roundId]);
}

export async function findRevisionsWithPaymentByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT r.*,p.reference FROM revision_requests r LEFT JOIN payment_requests p ON p.id=r.payment_request_id WHERE r.order_id=? ORDER BY r.id',
    [orderId],
  );
}

export async function findRevisionItemsOrdered(unit: SqlUnit, revisionId: string) {
  return unit.rows('SELECT * FROM revision_items WHERE revision_id=? ORDER BY position', [
    revisionId,
  ]);
}

export async function findRevisionItems(unit: SqlUnit, revisionId: string) {
  return unit.rows('SELECT * FROM revision_items WHERE revision_id=?', [revisionId]);
}

export async function markAlbumPhotosUnavailable(unit: SqlUnit, albumId: string, version: number) {
  return unit.execute(
    'UPDATE album_photos SET available=0,updated_at=UTC_TIMESTAMP(3) WHERE album_id=? AND version=?',
    [albumId, version],
  );
}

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

export async function updateAlbumPhoto(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('album_photos', 'id', id, data);
}

export async function insertAlbumPhoto(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_photos', data);
}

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

export async function findSelectedPhotosForFinalize(unit: SqlUnit, albumId: string) {
  return unit.rows(
    'SELECT * FROM album_photos WHERE album_id=? AND version=0 AND selected=1 ORDER BY position',
    [albumId],
  );
}

export async function findNextSelectionRoundNo(unit: SqlUnit, albumId: string) {
  return Number(
    (await unit.one(
      'SELECT COALESCE(MAX(round_no),0)+1 AS n FROM album_selection_rounds WHERE album_id=?',
      [albumId],
    ))!.n,
  );
}

export async function insertSelectionRound(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_selection_rounds', data);
}

export async function insertAlbumSelection(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('album_selections', data);
}

export async function voidPendingExtraPaymentRequests(unit: SqlUnit, orderId: string) {
  return unit.execute(
    "UPDATE payment_requests SET status='void' WHERE order_id=? AND kind='extra' AND status='pending'",
    [orderId],
  );
}

export async function findExtraAndRefundPaidTotal(unit: SqlUnit, orderId: string) {
  const row = await unit.one(
    "SELECT COALESCE(SUM(CASE WHEN kind='extra' THEN amount WHEN kind='refund' THEN -amount ELSE 0 END),0) AS paid FROM payments WHERE order_id=?",
    [orderId],
  );
  return Number(row!.paid);
}

export async function updateConceptOrderFields(
  unit: SqlUnit,
  orderId: string,
  data: Record<string, unknown>,
) {
  return unit.update('concept_orders', 'order_id', orderId, data);
}

export async function findStagedAlbumPhotos(unit: SqlUnit, albumId: string) {
  return unit.rows(
    'SELECT * FROM album_photos WHERE album_id=? AND version=-1 AND available=1 ORDER BY position',
    [albumId],
  );
}

export async function findLatestSelectionRound(unit: SqlUnit, albumId: string) {
  return unit.one(
    'SELECT id FROM album_selection_rounds WHERE album_id=? ORDER BY round_no DESC LIMIT 1',
    [albumId],
  );
}

export async function findSelectionNamesByRound(unit: SqlUnit, roundId: string) {
  return unit.rows(
    'SELECT name_snapshot FROM album_selections WHERE round_id=? ORDER BY position',
    [roundId],
  );
}

export async function findRevisionRequestsByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM revision_requests WHERE order_id=?', [orderId]);
}

export async function insertRevisionRequest(unit: SqlUnit, data: Record<string, unknown>) {
  const revision = await unit.insert('revision_requests', data);
  await unit.remember('albums', randomUUID(), 'revision_requests', revision);
  return revision;
}

export async function insertRevisionItem(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('revision_items', data);
}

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

export async function updateRevisionItemResolved(unit: SqlUnit, id: string, resolved: boolean) {
  return unit.update('revision_items', 'id', id, { resolved });
}

export async function updateRevisionRequest(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('revision_requests', 'id', id, data);
}

export async function resolveProcessingPaidRevisions(unit: SqlUnit, orderId: string) {
  return unit.execute(
    "UPDATE revision_requests SET status='resolved',resolved_at=UTC_TIMESTAMP(3) WHERE order_id=? AND kind='paid' AND status='processing'",
    [orderId],
  );
}

export async function hasOpenPaidRevisions(unit: SqlUnit, orderId: string) {
  return !!(await unit.one(
    "SELECT id FROM revision_requests WHERE order_id=? AND kind='paid' AND status NOT IN ('resolved','declined') LIMIT 1",
    [orderId],
  ));
}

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

export async function countSelectedAvailablePhotos(unit: SqlUnit, albumId: string) {
  const row = await unit.one(
    'SELECT COUNT(*) AS n FROM album_photos WHERE album_id=? AND version=0 AND available=1 AND selected=1',
    [albumId],
  );
  return Number(row!.n);
}

export async function hasAvailableDraftPhoto(unit: SqlUnit, albumId: string) {
  return !!(await unit.one(
    'SELECT id FROM album_photos WHERE album_id=? AND version=0 AND available=1 LIMIT 1',
    [albumId],
  ));
}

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

export async function findAlbumPhotoByIdAndAlbum(unit: SqlUnit, id: string, albumId: string) {
  return unit.one('SELECT * FROM album_photos WHERE id=? AND album_id=?', [id, albumId]);
}

export async function findSelectionRoundByNumber(unit: SqlUnit, albumId: string, round: number) {
  return unit.one('SELECT id FROM album_selection_rounds WHERE album_id=? AND round_no=?', [
    albumId,
    round,
  ]);
}

export async function findSelectionExportNamesByRound(unit: SqlUnit, roundId: string) {
  return unit.rows(
    'SELECT name_snapshot AS name FROM album_selections WHERE round_id=? ORDER BY position',
    [roundId],
  );
}

export async function findSelectedDraftPhotosForExport(unit: SqlUnit, albumId: string) {
  return (
    await unit.rows(
      'SELECT drive_metadata FROM album_photos WHERE album_id=? AND version=0 AND available=1 AND selected=1 ORDER BY position',
      [albumId],
    )
  ).map((p) => ({ name: readJson<Record<string, any>>(p.drive_metadata, {}).name }));
}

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
