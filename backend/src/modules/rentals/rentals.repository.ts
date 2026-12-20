import type { SqlUnit } from '../../mysql/database';

function dayStringSql(value: Date | string | number) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : new Date(+new Date(value) + 7 * 3600000).toISOString().slice(0, 10);
}

export async function sumGoodCostumeInventory(unit: SqlUnit, costumeId: string, size: string) {
  return unit.one<{ quantity: string }>(
    "SELECT COALESCE(SUM(quantity),0) AS quantity FROM costume_inventory WHERE costume_id=? AND size=? AND `condition`='good'",
    [costumeId, size],
  );
}

export async function findHeldCostumeReservationsForSize(
  unit: SqlUnit,
  costumeId: string,
  size: string,
  excludeOrder?: string,
) {
  return unit.rows(
    `SELECT MAX(r.quantity) AS quantity,r.receive_date,r.return_date,ro.status AS rental_status,ro.auto_checkout,ro.returned_at,COALESCE(q.turnaround_days,0) AS turnaround_days,MAX(rr.good) AS returned_good FROM costume_reservations r LEFT JOIN rental_orders ro ON ro.order_id=r.order_id LEFT JOIN quotes q ON q.order_id=r.order_id AND q.is_current=1 LEFT JOIN rental_returns rr ON rr.order_id=r.order_id AND rr.costume_id=r.costume_id AND rr.size=r.size WHERE r.costume_id=? AND r.size=? AND r.status IN ('temporary','held','approved','confirmed') AND (r.status NOT IN ('temporary','held') OR r.expires_at>UTC_TIMESTAMP(3)) AND (? IS NULL OR r.order_id IS NULL OR r.order_id<>?) GROUP BY COALESCE(CAST(r.order_id AS CHAR),CONCAT('schedule:',r.schedule_id)),r.receive_date,r.return_date,ro.status,ro.auto_checkout,ro.returned_at,q.turnaround_days`,
    [costumeId, size, excludeOrder || null, excludeOrder || null],
  );
}

export async function hasUnknownScheduleCostumeConflict(
  unit: SqlUnit,
  costumeId: string,
  receiveDate: Date,
  returnDate: Date,
  excludeOrder?: string,
) {
  return unit.one(
    `SELECT s.id FROM schedules s JOIN schedule_costumes sc ON sc.schedule_id=s.id WHERE sc.costume_id=? AND s.status IN ('pending','confirmed','completed') AND s.shoot_date BETWEEN ? AND ? AND (? IS NULL OR s.order_id IS NULL OR s.order_id<>?) AND NOT EXISTS (SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=sc.costume_id) LIMIT 1`,
    [
      costumeId,
      dayStringSql(receiveDate),
      dayStringSql(returnDate),
      excludeOrder || null,
      excludeOrder || null,
    ],
  );
}

export async function findGoodCostumeInventoryBulk(unit: SqlUnit, ids: string[]) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT costume_id,size,SUM(quantity) AS quantity FROM costume_inventory WHERE costume_id IN (${marks}) AND \`condition\`='good' GROUP BY costume_id,size`,
    ids,
  );
}

export async function findHeldCostumeReservationsBulk(unit: SqlUnit, ids: string[]) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT r.costume_id,r.size,MAX(r.quantity) AS quantity,r.receive_date,r.return_date,ro.status AS rental_status,ro.auto_checkout,ro.returned_at,COALESCE(q.turnaround_days,0) AS turnaround_days,MAX(rr.good) AS returned_good FROM costume_reservations r LEFT JOIN rental_orders ro ON ro.order_id=r.order_id LEFT JOIN quotes q ON q.order_id=r.order_id AND q.is_current=1 LEFT JOIN rental_returns rr ON rr.order_id=r.order_id AND rr.costume_id=r.costume_id AND rr.size=r.size WHERE r.costume_id IN (${marks}) AND r.status IN ('temporary','held','approved','confirmed') AND (r.status NOT IN ('temporary','held') OR r.expires_at>UTC_TIMESTAMP(3)) GROUP BY r.costume_id,r.size,COALESCE(CAST(r.order_id AS CHAR),CONCAT('schedule:',r.schedule_id)),r.receive_date,r.return_date,ro.status,ro.auto_checkout,ro.returned_at,q.turnaround_days`,
    ids,
  );
}

export async function findUnknownScheduleCostumeConflictsBulk(
  unit: SqlUnit,
  ids: string[],
  receiveDate: Date,
  returnDate: Date,
) {
  const marks = ids.map(() => '?').join(',');
  return unit.rows(
    `SELECT DISTINCT sc.costume_id FROM schedules s JOIN schedule_costumes sc ON sc.schedule_id=s.id WHERE sc.costume_id IN (${marks}) AND s.status IN ('pending','confirmed','completed') AND s.shoot_date BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=sc.costume_id)`,
    [...ids, dayStringSql(receiveDate), dayStringSql(returnDate)],
  );
}

export async function findCostumeIsRentalItem(unit: SqlUnit, id: string) {
  return unit.one('SELECT is_rental_item FROM costumes WHERE id=?', [id]);
}

export async function findRentalCostumeById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM costumes WHERE id=? AND is_rental_item=1', [id]);
}

export async function hasGoodCostumeInventory(unit: SqlUnit, id: string, size: string) {
  return unit.one(
    "SELECT id FROM costume_inventory WHERE costume_id=? AND size=? AND `condition`='good' AND quantity>0",
    [id, size],
  );
}

export async function findQuoteLines(unit: SqlUnit, quoteId: string | number) {
  return unit.rows('SELECT * FROM quote_lines WHERE quote_id=? ORDER BY position,id', [quoteId]);
}

export async function findCostumeCompensationPrices(unit: SqlUnit, costumeIds: string[]) {
  if (!costumeIds.length) return [];
  return unit.rows<{ id: string; compensation_price: string | number | null }>(
    `SELECT CAST(id AS CHAR) AS id, compensation_price FROM costumes WHERE id IN (${costumeIds.map(() => '?').join(',')})`,
    costumeIds,
  );
}

export async function findRentalOrderRow(unit: SqlUnit, id: string, lock = false) {
  return unit.one(
    `SELECT o.*,r.*,CAST(o.id AS CHAR) AS id FROM orders o JOIN rental_orders r ON r.order_id=o.id WHERE o.id=? AND o.service_type='rental'${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
}

export async function findOrderQuotes(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM quotes WHERE order_id=? ORDER BY id', [orderId]);
}

export async function findOrderSettlements(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM rental_settlements WHERE order_id=? ORDER BY id', [orderId]);
}

export async function findSettlementCharges(unit: SqlUnit, settlementId: string | number) {
  return unit.rows(
    'SELECT label,amount FROM rental_settlement_charges WHERE settlement_id=? ORDER BY position,id',
    [settlementId],
  );
}

export async function findOrderChanges(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM order_changes WHERE order_id=? ORDER BY id', [orderId]);
}

export async function findRentalRequestedItems(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM rental_requested_items WHERE order_id=? ORDER BY position,id', [
    orderId,
  ]);
}

export async function findRentalReturns(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM rental_returns WHERE order_id=? ORDER BY id', [orderId]);
}

export async function findOrderPayments(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM payments WHERE order_id=? ORDER BY received_at,id', [orderId]);
}

export async function findOrderEvents(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM order_events WHERE order_id=? ORDER BY occurred_at,id', [
    orderId,
  ]);
}

export async function findOrderFeedback(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT rating,comment,submitted_at AS at FROM feedback WHERE order_id=?', [
    orderId,
  ]);
}

export async function findDepositPaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT * FROM payment_requests WHERE order_id=? AND kind='deposit' ORDER BY id LIMIT 1",
    [orderId],
  );
}

export async function findPreviousRentalStatus(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT status FROM rental_orders WHERE order_id=?', [orderId]);
}

export async function findOrderChangeStatus(unit: SqlUnit, changeId: string, orderId: string) {
  return unit.one('SELECT status FROM order_changes WHERE id=? AND order_id=?', [
    changeId,
    orderId,
  ]);
}

export async function updateOrderFields(
  unit: SqlUnit,
  orderId: string,
  fields: Record<string, any>,
) {
  await unit.update('orders', 'id', orderId, fields);
}

export async function updateRentalOrderFields(
  unit: SqlUnit,
  orderId: string,
  fields: Record<string, any>,
) {
  await unit.update('rental_orders', 'order_id', orderId, fields);
}

export async function clearCurrentQuotes(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE quotes SET is_current=0 WHERE order_id=?', [orderId]);
}

export async function updateQuoteRow(unit: SqlUnit, quoteId: string, fields: Record<string, any>) {
  await unit.update('quotes', 'id', quoteId, fields);
}

export async function insertQuoteRow(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('quotes', fields);
}

export async function insertQuoteLine(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('quote_lines', fields);
}

export async function clearCurrentSettlements(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE rental_settlements SET is_current=0 WHERE order_id=?', [orderId]);
}

export async function updateSettlementRow(
  unit: SqlUnit,
  settlementId: string,
  fields: Record<string, any>,
) {
  await unit.update('rental_settlements', 'id', settlementId, fields);
}

export async function insertSettlementRow(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('rental_settlements', fields);
}

export async function insertSettlementCharge(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('rental_settlement_charges', fields);
}

export async function clearCurrentOrderChanges(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE order_changes SET is_current=0 WHERE order_id=?', [orderId]);
}

export async function updateOrderChangeRow(
  unit: SqlUnit,
  changeId: string,
  fields: Record<string, any>,
) {
  await unit.update('order_changes', 'id', changeId, fields);
}

export async function insertOrderChangeRow(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('order_changes', fields);
}

export async function insertOrderEvent(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('order_events', fields);
}

export async function upsertOrderFeedback(
  unit: SqlUnit,
  orderId: string,
  rating: number,
  comment: string,
  at: Date,
) {
  await unit.execute(
    'INSERT INTO feedback (order_id,rating,comment,submitted_at,created_at,updated_at) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating),comment=VALUES(comment),submitted_at=VALUES(submitted_at),updated_at=VALUES(updated_at)',
    [orderId, rating, comment, at, at, at],
  );
}

export async function upsertRentalReturn(
  unit: SqlUnit,
  orderId: string,
  costumeId: string,
  size: string,
  good: number,
  damaged: number,
  lost: number,
) {
  await unit.execute(
    'INSERT INTO rental_returns (order_id,costume_id,size,good,damaged,lost) VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE good=VALUES(good),damaged=VALUES(damaged),lost=VALUES(lost)',
    [orderId, costumeId, size, good, damaged, lost],
  );
}

export async function releaseRentalCostumeReservations(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE costume_reservations SET status='released',released_at=UTC_TIMESTAMP(3) WHERE order_id=? AND phase='rental'",
    [orderId],
  );
}

export async function insertRentalCostumeReservation(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('costume_reservations', fields);
}

export async function findConfirmedAutoRentalOrderIdsByCostumes(
  unit: SqlUnit,
  costumeIds: string[],
) {
  return unit.rows(
    `SELECT DISTINCT r.order_id FROM rental_orders r JOIN quotes q ON q.order_id=r.order_id AND q.is_current=1 JOIN quote_lines l ON l.quote_id=q.id WHERE r.auto_checkout=1 AND r.status='confirmed' AND l.costume_id IN (${costumeIds.map(() => '?').join(',')}) ORDER BY r.order_id`,
    costumeIds,
  );
}

export async function findExpiredAutoRentalOrderIds(unit: SqlUnit, now: Date) {
  return unit.rows(
    "SELECT order_id FROM rental_orders WHERE auto_checkout=1 AND status='awaiting_deposit' AND reservation_status='held' AND reservation_expires_at<=?",
    [now],
  );
}

export async function voidPendingPaymentRequests(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE payment_requests SET status='void' WHERE order_id=? AND status='pending'",
    [orderId],
  );
}

export async function findOverdueCheckedOutRentalCostumeIds(unit: SqlUnit, today: string) {
  return unit.rows(
    "SELECT DISTINCT l.costume_id FROM rental_orders r JOIN quotes q ON q.order_id=r.order_id AND q.is_current=1 JOIN quote_lines l ON l.quote_id=q.id WHERE r.auto_checkout=1 AND r.status='checked_out' AND q.return_date<?",
    [today],
  );
}

export async function findPriorRentalOrderByKey(unit: SqlUnit, clientId: string, key: string) {
  return unit.one(
    "SELECT id,creation_fingerprint FROM orders WHERE client_id=? AND service_type='rental' AND creation_key=? FOR UPDATE",
    [clientId, key],
  );
}

export async function countActivePendingAutoRentals(unit: SqlUnit, clientId: string) {
  return unit.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM orders o JOIN rental_orders r ON r.order_id=o.id WHERE o.client_id=? AND r.auto_checkout=1 AND r.status='awaiting_deposit' AND r.reservation_status='held' AND r.reservation_expires_at>UTC_TIMESTAMP(3)",
    [clientId],
  );
}

export async function insertRentalOrderBase(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('orders', fields);
}

export async function insertRentalOrderDetail(
  unit: SqlUnit,
  orderId: string,
  policyVersion: string,
  receiveDate: string,
  returnDate: string,
  expiresAt: Date,
) {
  await unit.execute(
    "INSERT INTO rental_orders (order_id,service_type,pricing_mode,auto_checkout,policy_version,requested_receive_date,requested_return_date,reservation_status,reservation_expires_at,status) VALUES (?,'rental','daily',1,?,?,?,'held',?,'awaiting_deposit')",
    [orderId, policyVersion, receiveDate, returnDate, expiresAt],
  );
}

export async function insertRentalRequestedItem(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('rental_requested_items', fields);
}

export async function deductGoodCostumeInventory(
  unit: SqlUnit,
  costumeId: string,
  size: string,
  amount: number,
) {
  return unit.execute(
    "UPDATE costume_inventory SET quantity=quantity-? WHERE costume_id=? AND size=? AND `condition`='good' AND quantity>=?",
    [amount, costumeId, size, amount],
  );
}

export async function addConditionCostumeInventory(
  unit: SqlUnit,
  costumeId: string,
  size: string,
  condition: 'damaged' | 'retired',
  quantity: number,
) {
  await unit.execute(
    'INSERT INTO costume_inventory (costume_id,size,`condition`,quantity) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE quantity=quantity+VALUES(quantity)',
    [costumeId, size, condition, quantity],
  );
}

export async function countRentals(unit: SqlUnit, where: string, params: unknown[]) {
  return unit.one<{ total: string }>(
    `SELECT COUNT(*) AS total FROM orders o JOIN rental_orders r ON r.order_id=o.id WHERE ${where}`,
    params,
  );
}

export async function findRentalOrderIds(
  unit: SqlUnit,
  where: string,
  params: unknown[],
  limit: number,
  offset: number,
) {
  return unit.rows(
    `SELECT o.id FROM orders o JOIN rental_orders r ON r.order_id=o.id WHERE ${where} ORDER BY o.updated_at DESC,o.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
}

export async function findCostumeImageUrl(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT image_url FROM costumes WHERE id=?', [costumeId]);
}
