import type { SqlUnit } from '../../mysql/database';

/** Đếm tổng số user và số user tạo mới trong kỳ hiện tại, kỳ trước từ bảng users. */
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

/** Thống kê số user tạo mới theo từng tháng (YYYY-MM, giờ VN) từ bảng users. */
export async function findUserMonthlyCounts(unit: SqlUnit, since: Date, now: Date) {
  return unit.rows(
    "SELECT DATE_FORMAT(DATE_ADD(created_at,INTERVAL 7 HOUR),'%Y-%m') AS label,COUNT(*) AS count FROM users WHERE created_at>=? AND created_at<=? GROUP BY label",
    [since, now],
  );
}

/** Lấy danh sách đơn yearbook và rental từ orders join quotes đã chấp nhận báo giá. */
export async function findAcceptedYearbookAndRentalOrderIds(unit: SqlUnit) {
  return unit.rows(
    "SELECT o.id,o.service_type FROM orders o JOIN quotes q ON q.order_id=o.id AND q.is_current=1 WHERE o.service_type IN ('yearbook','rental') AND q.accepted_at IS NOT NULL",
  );
}

/** Quy đổi orderId nội bộ sang external ID công khai của đơn đặt chụp kỷ yếu (bookings). */
export async function externalBookingOrderId(unit: SqlUnit, orderId: string) {
  return unit.external('orders', orderId, 'bookings');
}

/** Quy đổi mã người dùng đầu vào sang ID nội bộ trong bảng users. */
export async function resolveAnalyticsUserId(unit: SqlUnit, userId: unknown) {
  return unit.resolve('users', userId, ['users']);
}

/** Tổng hợp thu chi theo ngày (giờ VN) từ bảng finance_transactions cho dashboard theo người tạo. */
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

/** Đếm số lớp kỷ yếu trong bảng classYearbook được tạo trong khoảng thời gian và theo người tạo. */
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

/** Đếm số lịch chụp trong bảng schedules theo khoảng shoot_date và nhân sự ở schedule_crew. */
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

/** Lấy tối đa 10 lịch chụp sắp tới từ bảng schedules theo shoot_date và nhân sự ở schedule_crew. */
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

/** Truy vấn giao dịch từ finance_transactions kèm service_type của orders trong khoảng thời gian báo cáo. */
export async function findFinanceReportTransactions(unit: SqlUnit, start: Date, until: Date) {
  return unit.rows(
    'SELECT t.*,o.service_type FROM finance_transactions t LEFT JOIN orders o ON o.id=t.order_id WHERE t.transaction_at>=? AND t.transaction_at<? ORDER BY t.transaction_at DESC,t.id DESC',
    [start, until],
  );
}

/** Quy đổi ID giao dịch từ finance_transactions sang external ID công khai (transactions). */
export async function externalFinanceTransactionId(unit: SqlUnit, id: string) {
  return unit.external('finance_transactions', id, 'transactions');
}

/** Quy đổi orderId sang external ID công khai (rentalorders hoặc bookings) theo serviceType. */
export async function externalFinanceOrderReferenceId(
  unit: SqlUnit,
  orderId: string,
  serviceType: string,
) {
  return unit.external('orders', orderId, serviceType === 'rental' ? 'rentalorders' : 'bookings');
}

/** Truy vấn danh sách trang phục và số lượng tồn kho từ costumes join costume_inventory theo tên mẫu. */
export async function findCostumeInventoryForReport(unit: SqlUnit, query: string) {
  return unit.rows(
    'SELECT c.id,c.name,i.size,i.`condition`,i.quantity FROM costumes c LEFT JOIN costume_inventory i ON i.costume_id=c.id WHERE LOCATE(?,c.name)>0 ORDER BY c.id,i.id',
    [query],
  );
}

/** Truy vấn các bản ghi giữ chỗ từ costume_reservations còn hiệu lực để tính công suất sử dụng kho. */
export async function findReservationsForInventoryReport(unit: SqlUnit, query: string) {
  return unit.rows(
    `SELECT r.*,c.name,o.service_type,ro.status AS rental_status,ro.checked_out_at,ro.returned_at FROM costume_reservations r JOIN costumes c ON c.id=r.costume_id LEFT JOIN orders o ON o.id=r.order_id LEFT JOIN rental_orders ro ON ro.order_id=r.order_id WHERE r.status NOT IN ('transferred','expired','released','temporary','held') AND LOCATE(?,c.name)>0 AND (r.phase='schedule' OR (r.phase='rental' AND ro.status IN ('confirmed','checked_out','returned','completed')))`,
    [query],
  );
}

/** Đếm số lịch chụp ở schedule_costumes chưa có bản ghi giữ chỗ tương ứng trong costume_reservations. */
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

/** Quy đổi ID nội bộ của bảng costumes sang external ID công khai. */
export async function externalCostumeId(unit: SqlUnit, costumeSqlId: string) {
  return unit.external('costumes', costumeSqlId, 'costumes');
}
