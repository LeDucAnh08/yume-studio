import type { SqlUnit } from '../../mysql/database';

export async function hasOverlappingStudioConceptOrder(
  unit: SqlUnit,
  start: Date,
  end: Date,
  exclude?: string,
) {
  return unit.one(
    `SELECT c.order_id FROM concept_orders c WHERE (? IS NULL OR c.order_id<>?) AND (c.status IN ('confirmed','shot','completed') OR (c.status='awaiting_deposit' AND c.reservation_status='held' AND c.reservation_expires_at>UTC_TIMESTAMP(3))) AND c.start_at<DATE_ADD(?,INTERVAL 60 MINUTE) AND c.end_at>DATE_SUB(?,INTERVAL 60 MINUTE) LIMIT 1`,
    [exclude || null, exclude || null, end, start],
  );
}

export async function hasPhotographerUnavailability(
  unit: SqlUnit,
  userId: string,
  start: Date,
  end: Date,
) {
  return unit.one(
    'SELECT id FROM photographer_unavailability WHERE photographer_id=? AND start_at<? AND end_at>? LIMIT 1',
    [userId, end, start],
  );
}

export async function hasConflictingScheduleForUser(
  unit: SqlUnit,
  userId: string,
  bufferStart: Date,
  bufferEnd: Date,
  startDay: string,
  endDay: string,
  exclude?: string,
) {
  return unit.one(
    `SELECT s.id FROM schedules s JOIN schedule_crew c ON c.schedule_id=s.id WHERE c.user_id=? AND s.status IN ('pending','confirmed','completed') AND (? IS NULL OR s.order_id IS NULL OR s.order_id<>?) AND ((s.start_at<? AND s.end_at>?) OR ((s.start_at IS NULL OR s.end_at IS NULL) AND s.shoot_date BETWEEN ? AND ?)) LIMIT 1`,
    [userId, exclude || null, exclude || null, bufferEnd, bufferStart, startDay, endDay],
  );
}

export async function hasConflictingOrderCrewHold(
  unit: SqlUnit,
  userId: string,
  bufferStart: Date,
  bufferEnd: Date,
  exclude?: string,
) {
  return unit.one(
    `SELECT c.id FROM order_crew c JOIN orders o ON o.id=c.order_id LEFT JOIN concept_orders co ON co.order_id=o.id LEFT JOIN yearbook_orders yo ON yo.order_id=o.id WHERE c.user_id=? AND c.role IN ('lead','support','photographer') AND (? IS NULL OR c.order_id<>?) AND ((c.phase='package_hold' AND c.status='held' AND c.expires_at>UTC_TIMESTAMP(3)) OR (o.service_type='concept' AND (co.status IN ('confirmed','shot','completed') OR (co.status='awaiting_deposit' AND co.reservation_status='held' AND co.reservation_expires_at>UTC_TIMESTAMP(3))))) AND c.start_at<? AND c.end_at>? LIMIT 1`,
    [userId, exclude || null, exclude || null, bufferEnd, bufferStart],
  );
}

export async function findPublishedConceptPhotographers(unit: SqlUnit, conceptId: string) {
  return unit.rows(
    "SELECT u.id,u.name,u.username,p.id AS profile_id,c.id AS content_id,c.content FROM users u JOIN photographer_profiles p ON p.photographer_id=u.id JOIN photographer_concepts a ON a.profile_id=p.id JOIN photographer_profile_contents c ON c.id=p.published_content_id AND c.profile_id=p.id WHERE u.role_id=3 AND u.is_active=1 AND p.published=1 AND c.state IN ('approved','legacy_published') AND a.concept_id=? ORDER BY u.id",
    [conceptId],
  );
}

export async function findBusyStudioConceptOrders(
  unit: SqlUnit,
  paddedStart: Date,
  paddedEnd: Date,
) {
  return unit.rows(
    "SELECT start_at,end_at FROM concept_orders WHERE (status IN ('confirmed','shot','completed') OR (status='awaiting_deposit' AND reservation_status='held' AND reservation_expires_at>UTC_TIMESTAMP(3))) AND start_at<? AND end_at>?",
    [paddedEnd, paddedStart],
  );
}

export async function findPhotographersUnavailabilityInRange(
  unit: SqlUnit,
  ids: string[],
  first: Date,
  last: Date,
) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT photographer_id AS user_id,start_at,end_at FROM photographer_unavailability WHERE photographer_id IN (${marks}) AND start_at<? AND end_at>?`,
    [...ids, last, first],
  );
}

export async function findSchedulesForUsersInRange(
  unit: SqlUnit,
  ids: string[],
  paddedStart: Date,
  paddedEnd: Date,
  startDay: string,
  endDay: string,
) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT c.user_id,s.start_at,s.end_at,s.shoot_date FROM schedules s JOIN schedule_crew c ON c.schedule_id=s.id WHERE c.user_id IN (${marks}) AND s.status IN ('pending','confirmed','completed') AND ((s.start_at<? AND s.end_at>?) OR ((s.start_at IS NULL OR s.end_at IS NULL) AND s.shoot_date BETWEEN ? AND ?))`,
    [...ids, paddedEnd, paddedStart, startDay, endDay],
  );
}

export async function findOrderCrewHoldsForUsersInRange(
  unit: SqlUnit,
  ids: string[],
  paddedStart: Date,
  paddedEnd: Date,
) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT c.user_id,c.start_at,c.end_at FROM order_crew c JOIN orders o ON o.id=c.order_id LEFT JOIN concept_orders co ON co.order_id=o.id WHERE c.user_id IN (${marks}) AND c.role IN ('lead','support','photographer') AND ((c.phase='package_hold' AND c.status='held' AND c.expires_at>UTC_TIMESTAMP(3)) OR (o.service_type='concept' AND (co.status IN ('confirmed','shot','completed') OR (co.status='awaiting_deposit' AND co.reservation_status='held' AND co.reservation_expires_at>UTC_TIMESTAMP(3))))) AND c.start_at<? AND c.end_at>?`,
    [...ids, paddedEnd, paddedStart],
  );
}

export async function findPermittedPortfolioImagesForContents(
  unit: SqlUnit,
  contentIds: any[],
  conceptId: string,
) {
  return unit.rows(
    `SELECT content_id,url,caption FROM photographer_portfolio_images WHERE content_id IN (${contentIds.map(() => '?').join(',')}) AND concept_id=? AND permitted=1 ORDER BY position,id`,
    [...contentIds, conceptId],
  );
}

export async function findPermittedPortfolioImagesForProfile(
  unit: SqlUnit,
  profileId: any,
  conceptId: string,
) {
  return unit.rows(
    'SELECT url,caption FROM photographer_portfolio_images WHERE content_id=(SELECT published_content_id FROM photographer_profiles WHERE id=?) AND concept_id=? AND permitted=1 ORDER BY position,id',
    [profileId, conceptId],
  );
}

export async function findConceptClothingCostume(
  unit: SqlUnit,
  costumeSqlId: string,
  conceptSqlId: string,
) {
  return unit.one(
    "SELECT c.id,c.name FROM costumes c JOIN concept_costume_types t ON t.costume_type_id=c.costume_type_id WHERE c.id=? AND c.item_kind='clothing' AND t.concept_id=?",
    [costumeSqlId, conceptSqlId],
  );
}

export async function findConceptOrderRow(unit: SqlUnit, id: string, lock = false) {
  return unit.one(
    `SELECT o.*,c.*,CAST(o.id AS CHAR) AS id FROM orders o JOIN concept_orders c ON c.order_id=o.id WHERE o.id=? AND o.service_type='concept'${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
}

export async function findAssignedOrderCrew(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT user_id,role FROM order_crew WHERE order_id=? AND phase='assigned' ORDER BY id",
    [orderId],
  );
}

export async function findScheduleIdByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT id FROM schedules WHERE order_id=?', [orderId]);
}

export async function findConceptParticipants(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT size,height_cm,weight_kg FROM concept_participants WHERE order_id=? ORDER BY position,id',
    [orderId],
  );
}

export async function findConceptCostumeReservations(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT costume_id,size,MAX(quantity) AS quantity,MAX(name_snapshot) AS name FROM costume_reservations WHERE order_id=? AND phase IN ('concept','schedule') GROUP BY costume_id,size",
    [orderId],
  );
}

export async function findOrderPayments(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM payments WHERE order_id=? ORDER BY received_at,id', [orderId]);
}

export async function findOrderEvents(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM order_events WHERE order_id=? ORDER BY occurred_at,id', [
    orderId,
  ]);
}

export async function findUserDisplayName(unit: SqlUnit, userId: string) {
  return unit.one('SELECT name,username FROM users WHERE id=?', [userId]);
}

export async function findPreviousConceptOrderState(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT status,start_at,end_at FROM concept_orders WHERE order_id=?', [orderId]);
}

export async function updateOrderVersion(unit: SqlUnit, orderId: string, version: number) {
  await unit.update('orders', 'id', orderId, { version, updated_at: new Date() });
}

export async function updateConceptOrderState(
  unit: SqlUnit,
  orderId: string,
  fields: Record<string, any>,
) {
  await unit.update('concept_orders', 'order_id', orderId, fields);
}

export async function upsertConceptEditorCrew(unit: SqlUnit, orderId: string, editorSqlId: string) {
  await unit.execute(
    "DELETE FROM order_crew WHERE order_id=? AND phase='assigned' AND role='editor' AND user_id<>?",
    [orderId, editorSqlId],
  );
  await unit.execute(
    "INSERT INTO order_crew (order_id,user_id,role,phase) VALUES (?,?,'editor','assigned') ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)",
    [orderId, editorSqlId],
  );
}

export async function updateConceptSchedule(
  unit: SqlUnit,
  scheduleId: string,
  fields: Record<string, any>,
) {
  await unit.update('schedules', 'id', scheduleId, fields);
}

export async function updatePhotographerCrewWindow(
  unit: SqlUnit,
  orderId: string,
  startAt: Date,
  endAt: Date,
) {
  await unit.execute(
    "UPDATE order_crew SET start_at=?,end_at=? WHERE order_id=? AND role='photographer'",
    [startAt, endAt, orderId],
  );
}

export async function updateConceptCostumeReservations(
  unit: SqlUnit,
  orderId: string,
  receiveDate: string,
  returnDate: string,
  status: string,
  expiresAt: Date,
  scheduleId: string | null,
) {
  await unit.execute(
    "UPDATE costume_reservations SET receive_date=?,return_date=?,status=?,expires_at=?,schedule_id=COALESCE(?,schedule_id) WHERE order_id=? AND phase IN ('concept','schedule')",
    [receiveDate, returnDate, status, expiresAt, scheduleId, orderId],
  );
}

export async function insertOrderEvent(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('order_events', fields);
}

export async function insertConfirmedConceptSchedule(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('schedules', fields);
}

export async function insertScheduleCrewLead(unit: SqlUnit, scheduleId: string, userId: string) {
  await unit.execute("INSERT INTO schedule_crew (schedule_id,user_id,role) VALUES (?,?,'lead')", [
    scheduleId,
    userId,
  ]);
}

export async function insertScheduleCostume(unit: SqlUnit, scheduleId: string, costumeId: string) {
  await unit.execute('INSERT INTO schedule_costumes (schedule_id,costume_id) VALUES (?,?)', [
    scheduleId,
    costumeId,
  ]);
}

export async function findExpiredConceptOrderIds(unit: SqlUnit, now: Date) {
  return unit.rows(
    "SELECT order_id FROM concept_orders WHERE status='awaiting_deposit' AND reservation_status='held' AND reservation_expires_at<=?",
    [now],
  );
}

export async function voidPendingPaymentRequests(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE payment_requests SET status='void' WHERE order_id=? AND status='pending'",
    [orderId],
  );
}

export async function findPriorConceptOrderByKey(unit: SqlUnit, clientId: string, key: string) {
  return unit.one(
    "SELECT id,creation_fingerprint FROM orders WHERE client_id=? AND service_type='concept' AND creation_key=? FOR UPDATE",
    [clientId, key],
  );
}

export async function findUserEmailVerification(unit: SqlUnit, userId: string) {
  return unit.one('SELECT email,email_verified_at FROM users WHERE id=?', [userId]);
}

export async function countActivePendingConceptOrders(unit: SqlUnit, clientId: string) {
  return unit.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM concept_orders c JOIN orders o ON o.id=c.order_id WHERE o.client_id=? AND c.status='awaiting_deposit' AND c.reservation_status='held' AND c.reservation_expires_at>UTC_TIMESTAMP(3)",
    [clientId],
  );
}

export async function insertConceptOrderBase(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('orders', fields);
}

export async function insertConceptOrderDetail(
  unit: SqlUnit,
  orderId: string,
  conceptId: string | number,
  snapshotJson: string | null,
  people: number,
  brief: string,
  referenceLinksJson: string | null,
  startAt: Date,
  endAt: Date,
  originalStartAt: Date,
  expiresAt: Date,
) {
  await unit.execute(
    "INSERT INTO concept_orders (order_id,service_type,concept_id,snapshot,people,brief,reference_links,start_at,end_at,original_start_at,status,reservation_status,reservation_expires_at,wardrobe_status,reschedule_count,refund_due,retained) VALUES (?,'concept',?,?,?,?,?,?,?,?,'awaiting_deposit','held',?,'pending',0,0,0)",
    [
      orderId,
      conceptId,
      snapshotJson,
      people,
      brief,
      referenceLinksJson,
      startAt,
      endAt,
      originalStartAt,
      expiresAt,
    ],
  );
}

export async function insertConceptPhotographerCrew(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('order_crew', fields);
}

export async function insertConceptParticipant(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('concept_participants', fields);
}

export async function insertConceptCostumeReservation(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('costume_reservations', fields);
}

export async function lockActivePhotographerById(unit: SqlUnit, userId: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1 FOR UPDATE', [
    userId,
  ]);
}

export async function sumNetPaymentsForOrder(unit: SqlUnit, orderId: string) {
  return unit.one<{ net: string }>(
    "SELECT COALESCE(SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) AS net FROM payments WHERE order_id=?",
    [orderId],
  );
}

export async function lockLatestPendingBalanceRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id,amount,expires_at,provider,mode,bank_code,bank_gateway,account_number FROM payment_requests WHERE order_id=? AND kind='balance' AND status='pending' ORDER BY id DESC LIMIT 1 FOR UPDATE",
    [orderId],
  );
}

export async function voidPaymentRequest(unit: SqlUnit, id: string) {
  await unit.update('payment_requests', 'id', id, { status: 'void' });
}

export async function lockPaymentRequestWithReceived(
  unit: SqlUnit,
  requestId: string,
  orderId: string,
) {
  return unit.one(
    "SELECT r.*,COALESCE((SELECT SUM(amount) FROM payments p WHERE p.request_id=r.id AND p.kind<>'refund'),0) AS received FROM payment_requests r WHERE r.id=? AND r.order_id=? FOR UPDATE",
    [requestId, orderId],
  );
}

export async function updateRevisionPaymentRequestId(
  unit: SqlUnit,
  orderId: string,
  oldRequestId: string,
  newRequestId: string,
) {
  await unit.execute(
    'UPDATE revision_requests SET payment_request_id=? WHERE order_id=? AND payment_request_id=?',
    [newRequestId, orderId, oldRequestId],
  );
}

export async function lockSepayReceiptById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM sepay_receipts WHERE id=? FOR UPDATE', [id]);
}

export async function updateSepayReceiptFields(
  unit: SqlUnit,
  id: string,
  fields: Record<string, any>,
) {
  await unit.update('sepay_receipts', 'id', id, fields);
}

export async function requeueAwaitingExtraAlbum(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE albums SET status='queued',version=version+1 WHERE order_id=? AND status='awaiting_extra'",
    [orderId],
  );
}

export async function markRevisionRequestPaidByPayment(
  unit: SqlUnit,
  orderId: string,
  paymentRequestId: string,
) {
  await unit.execute(
    "UPDATE revision_requests SET status='paid' WHERE order_id=? AND payment_request_id=?",
    [orderId, paymentRequestId],
  );
}

export async function countConceptOrders(unit: SqlUnit, where: string, params: unknown[]) {
  return unit.one<{ count: string }>(
    `SELECT COUNT(*) AS count FROM orders o JOIN concept_orders c ON c.order_id=o.id WHERE ${where}`,
    params,
  );
}

export async function findConceptOrderIds(
  unit: SqlUnit,
  where: string,
  params: unknown[],
  limit: number,
  offset: number,
) {
  return unit.rows(
    `SELECT o.id FROM orders o JOIN concept_orders c ON c.order_id=o.id WHERE ${where} ORDER BY o.created_at DESC,o.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
}

export async function findActivePhotographers(unit: SqlUnit) {
  return unit.rows(
    'SELECT id,name,username FROM users WHERE role_id=3 AND is_active=1 ORDER BY id',
  );
}

export async function findActiveConceptCalendarHoldOrderIds(
  unit: SqlUnit,
  isOp: boolean,
  userId: string,
) {
  return unit.rows(
    "SELECT o.id FROM orders o JOIN concept_orders c ON c.order_id=o.id WHERE c.status='awaiting_deposit' AND c.reservation_status='held' AND c.reservation_expires_at>UTC_TIMESTAMP(3)" +
      (isOp
        ? ''
        : " AND EXISTS (SELECT 1 FROM order_crew cr WHERE cr.order_id=o.id AND cr.user_id=? AND cr.role='photographer')") +
      ' ORDER BY c.start_at LIMIT 10000',
    isOp ? [] : [userId],
  );
}

export async function findConceptClothingCostumes(unit: SqlUnit, conceptId: string | number) {
  return unit.rows(
    "SELECT DISTINCT c.id,c.name FROM costumes c JOIN concept_costume_types t ON t.costume_type_id=c.costume_type_id WHERE t.concept_id=? AND c.item_kind='clothing' ORDER BY c.id",
    [conceptId],
  );
}

export async function findGoodCostumeInventorySizes(unit: SqlUnit, costumeId: string | number) {
  return unit.rows(
    "SELECT size,SUM(quantity) AS quantity FROM costume_inventory WHERE costume_id=? AND `condition`='good' GROUP BY size",
    [costumeId],
  );
}
