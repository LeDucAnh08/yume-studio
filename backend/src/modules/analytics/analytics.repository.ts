import type { SqlUnit } from '../../mysql/database';

export async function findUserDashboardCounts(
  unit: SqlUnit,
  currentStart: Date,
  now: Date,
  previousStart: Date,
  previousEnd: Date,
) {
  return unit.one(
    `SELECT COUNT(*) AS total,SUM(created_at>=? AND created_at<=?) AS current,SUM(created_at>=? AND created_at<?) AS previous FROM users`,
    [currentStart, now, previousStart, previousEnd],
  );
}

export async function findUserMonthlyCounts(unit: SqlUnit, since: Date, now: Date) {
  return unit.rows(
    "SELECT DATE_FORMAT(DATE_ADD(created_at,INTERVAL 7 HOUR),'%Y-%m') AS label,COUNT(*) AS count FROM users WHERE created_at>=? AND created_at<=? GROUP BY label",
    [since, now],
  );
}

export async function findAcceptedYearbookAndRentalOrderIds(unit: SqlUnit) {
  return unit.rows(
    "SELECT o.id,o.service_type FROM orders o JOIN quotes q ON q.order_id=o.id AND q.is_current=1 WHERE o.service_type IN ('yearbook','rental') AND q.accepted_at IS NOT NULL",
  );
}

export async function externalBookingOrderId(unit: SqlUnit, orderId: string) {
  return unit.external('orders', orderId, 'bookings');
}

export async function resolveAnalyticsUserId(unit: SqlUnit, userId: unknown) {
  return unit.resolve('users', userId, ['users']);
}

export async function findDashboardTransactions(
  unit: SqlUnit,
  start: Date,
  until: Date,
  selectedUserId: string | null,
) {
  return unit.rows(
    "SELECT DATE_FORMAT(DATE_ADD(transaction_at,INTERVAL 7 HOUR),'%Y-%m-%d') AS label,type,SUM(amount) AS amount FROM finance_transactions WHERE transaction_at>=? AND transaction_at<? AND (? IS NULL OR created_by=?) GROUP BY label,type ORDER BY label",
    [start, until, selectedUserId, selectedUserId],
  );
}

export async function countDashboardClasses(
  unit: SqlUnit,
  start: Date,
  until: Date,
  selectedUserId: string | null,
) {
  return unit.one(
    'SELECT COUNT(*) AS count FROM classYearbook WHERE created_at>=? AND created_at<? AND (? IS NULL OR created_by=?)',
    [start, until, selectedUserId, selectedUserId],
  );
}

const SCHEDULE_CREW_SCOPE =
  '(? IS NULL OR EXISTS(SELECT 1 FROM schedule_crew crew WHERE crew.schedule_id=s.id AND crew.user_id=?))';

export async function countDashboardSchedules(
  unit: SqlUnit,
  startDay: string,
  untilDay: string,
  selectedUserId: string | null,
) {
  return unit.one(
    'SELECT COUNT(*) AS count FROM schedules s WHERE s.shoot_date>=? AND s.shoot_date<? AND ' +
      SCHEDULE_CREW_SCOPE,
    [startDay, untilDay, selectedUserId, selectedUserId],
  );
}

export async function findUpcomingDashboardSchedules(
  unit: SqlUnit,
  todayDay: string,
  selectedUserId: string | null,
) {
  return unit.rows(
    'SELECT s.* FROM schedules s WHERE s.shoot_date>=? AND ' +
      SCHEDULE_CREW_SCOPE +
      ' ORDER BY s.shoot_date,s.id LIMIT 10',
    [todayDay, selectedUserId, selectedUserId],
  );
}

export async function findFinanceReportTransactions(unit: SqlUnit, start: Date, until: Date) {
  return unit.rows(
    'SELECT t.*,o.service_type FROM finance_transactions t LEFT JOIN orders o ON o.id=t.order_id WHERE t.transaction_at>=? AND t.transaction_at<? ORDER BY t.transaction_at DESC,t.id DESC',
    [start, until],
  );
}

export async function externalFinanceTransactionId(unit: SqlUnit, id: string) {
  return unit.external('finance_transactions', id, 'transactions');
}

export async function externalFinanceOrderReferenceId(
  unit: SqlUnit,
  orderId: string,
  serviceType: string,
) {
  return unit.external('orders', orderId, serviceType === 'rental' ? 'rentalorders' : 'bookings');
}

export async function findCostumeInventoryForReport(unit: SqlUnit, query: string) {
  return unit.rows(
    'SELECT c.id,c.name,i.size,i.`condition`,i.quantity FROM costumes c LEFT JOIN costume_inventory i ON i.costume_id=c.id WHERE LOCATE(?,c.name)>0 ORDER BY c.id,i.id',
    [query],
  );
}

export async function findReservationsForInventoryReport(unit: SqlUnit, query: string) {
  return unit.rows(
    `SELECT r.*,c.name,o.service_type,ro.status AS rental_status,ro.checked_out_at,ro.returned_at FROM costume_reservations r JOIN costumes c ON c.id=r.costume_id LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN rental_orders ro ON ro.order_id=r.order_id WHERE r.status NOT IN ('transferred','expired','released','temporary','held') AND LOCATE(?,c.name)>0 AND (r.phase='schedule' OR (r.phase='rental' AND ro.status IN ('confirmed','checked_out','returned','completed')))`,
    [query],
  );
}

export async function findUnknownScheduleCostumes(
  unit: SqlUnit,
  from: string,
  to: string,
  query: string,
) {
  return unit.rows(
    "SELECT c.costume_id,COUNT(*) AS count FROM schedule_costumes c JOIN schedules s ON s.id=c.schedule_id JOIN costumes x ON x.id=c.costume_id WHERE s.status IN ('pending','confirmed','completed') AND s.shoot_date>=? AND s.shoot_date<=? AND LOCATE(?,x.name)>0 AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=c.costume_id) GROUP BY c.costume_id",
    [from, to, query],
  );
}

export async function externalCostumeId(unit: SqlUnit, costumeSqlId: string) {
  return unit.external('costumes', costumeSqlId, 'costumes');
}
