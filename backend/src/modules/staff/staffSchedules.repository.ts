import type { SqlUnit } from '../../mysql/database';

/** Tải các dữ liệu lớp, gói, ekip, trang phục và đơn hàng liên quan của lịch chụp. */
export async function loadScheduleDtoRelations(unit: SqlUnit, row: Record<string, any>) {
  const [cls, pkg, crew, costumes, reservations, order] = await Promise.all([
    row.class_id ? unit.one('SELECT * FROM classYearbook WHERE id=?', [row.class_id]) : null,
    row.yearbook_package_id
      ? unit.one('SELECT * FROM yearbook_packages WHERE id=?', [row.yearbook_package_id])
      : null,
    unit.rows(
      "SELECT * FROM schedule_crew WHERE schedule_id=? ORDER BY CASE role WHEN 'lead' THEN 0 ELSE 1 END,user_id",
      [row.id],
    ),
    unit.rows(
      'SELECT c.* FROM costumes c JOIN schedule_costumes s ON s.costume_id=c.id WHERE s.schedule_id=? ORDER BY c.id',
      [row.id],
    ),
    unit.rows(
      "SELECT * FROM costume_reservations WHERE schedule_id=? AND status NOT IN ('released','expired','transferred') ORDER BY id",
      [row.id],
    ),
    row.order_id ? unit.one('SELECT service_type FROM orders WHERE id=?', [row.order_id]) : null,
  ]);
  return { cls, pkg, crew, costumes, reservations, order };
}

/** Resolve external ID của lịch chụp (schedules) sang ID nội bộ trong bảng schedules. */
export async function resolveScheduleId(unit: SqlUnit, value: unknown) {
  return unit.resolve('schedules', value, ['schedules']);
}

/** Tìm bản ghi trong schedules theo ID, hỗ trợ FOR UPDATE khi lock=true. */
export async function findScheduleById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM schedules WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

/** Kiểm tra một nhân sự có nằm trong ekip của lịch chụp hay không. */
export async function findScheduleCrewMember(unit: SqlUnit, scheduleId: string, userId: string) {
  return unit.one('SELECT schedule_id FROM schedule_crew WHERE schedule_id=? AND user_id=?', [
    scheduleId,
    userId,
  ]);
}

/** Kiểm tra thợ chụp ảnh còn đang hoạt động theo ID. */
export async function findActivePhotographerById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1', [id]);
}

/** Tìm lịch chụp khác bị trùng khung giờ hoặc ngày chụp của thợ chụp. */
export async function findPhotographerScheduleConflict(
  unit: SqlUnit,
  exclude: string,
  userId: string,
  paddedEnd: Date,
  paddedStart: Date,
  day: string,
) {
  return unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_crew c ON c.schedule_id=s.id WHERE s.id<>? AND c.user_id=? AND s.status IN ('pending','confirmed','completed') AND ((s.start_at<? AND s.end_at>?) OR ((s.start_at IS NULL OR s.end_at IS NULL) AND s.shoot_date=?)) LIMIT 1",
    [exclude, userId, paddedEnd, paddedStart, day],
  );
}

/** Kiểm tra thợ chụp có lịch báo bận trong khoảng thời gian yêu cầu hay không. */
export async function findPhotographerUnavailability(
  unit: SqlUnit,
  userId: string,
  end: Date,
  start: Date,
) {
  return unit.one(
    'SELECT id FROM photographer_unavailability WHERE photographer_id=? AND start_at<? AND end_at>? LIMIT 1',
    [userId, end, start],
  );
}

/** Kiểm tra thợ chụp có đang bị hold ở phase package_hold còn hạn trong order_crew không. */
export async function findPhotographerOrderCrewHold(
  unit: SqlUnit,
  userId: string,
  paddedEnd: Date,
  paddedStart: Date,
) {
  return unit.one(
    "SELECT id FROM order_crew WHERE user_id=? AND phase='package_hold' AND status='held' AND expires_at>UTC_TIMESTAMP(3) AND start_at<? AND end_at>? LIMIT 1",
    [userId, paddedEnd, paddedStart],
  );
}

/** Kiểm tra thợ chụp có trùng lịch concept_orders đã confirmed hoặc đang hold còn hạn không. */
export async function findPhotographerConceptConflict(
  unit: SqlUnit,
  userId: string,
  paddedEnd: Date,
  paddedStart: Date,
) {
  return unit.one(
    "SELECT c.order_id FROM concept_orders c JOIN order_crew r ON r.order_id=c.order_id AND r.phase='assigned' AND r.role='photographer' WHERE r.user_id=? AND (c.status='confirmed' OR (c.status='awaiting_deposit' AND c.reservation_status='held' AND c.reservation_expires_at>UTC_TIMESTAMP(3))) AND c.start_at<? AND c.end_at>? LIMIT 1",
    [userId, paddedEnd, paddedStart],
  );
}

/** Resolve external ID của user sang ID nội bộ trong bảng users. */
export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

/** Resolve external ID của gói kỷ yếu (packages) sang ID nội bộ trong yearbook_packages. */
export async function resolveYearbookPackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

/** Kiểm tra sự tồn tại của gói chụp kỷ yếu theo ID. */
export async function findYearbookPackageExists(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM yearbook_packages WHERE id=?', [id]);
}

/** Kiểm tra nhân sự điều phối (Admin hoặc Sale) còn đang hoạt động. */
export async function findActiveCoordinatorById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id IN (1,7) AND is_active=1', [id]);
}

/** Resolve external ID của trang phục (costumes) sang ID nội bộ trong bảng costumes. */
export async function resolveCostumeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costumes', value, ['costumes']);
}

/** Kiểm tra sự tồn tại của trang phục theo ID. */
export async function findCostumeExists(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM costumes WHERE id=?', [id]);
}

/** Lấy danh sách kích cỡ và số lượng tồn kho tình trạng tốt của trang phục. */
export async function listGoodCostumeInventorySizes(unit: SqlUnit, costumeId: string) {
  return unit.rows(
    "SELECT size,SUM(quantity) AS quantity FROM costume_inventory WHERE costume_id=? AND `condition`='good' GROUP BY size HAVING SUM(quantity)>0",
    [costumeId],
  );
}

/** Tính tổng số lượng tồn kho tình trạng tốt theo trang phục và kích cỡ. */
export async function sumGoodCostumeInventory(unit: SqlUnit, costumeId: unknown, size: unknown) {
  return unit.one(
    "SELECT COALESCE(SUM(quantity),0) AS good FROM costume_inventory WHERE costume_id=? AND size=? AND `condition`='good'",
    [costumeId, size],
  );
}

/** Tính tổng số lượng trang phục đã được giữ hoặc sử dụng trong ngày chỉ định. */
export async function sumUsedCostumeReservations(
  unit: SqlUnit,
  costumeId: unknown,
  size: unknown,
  exclude: string,
  currentDay: string,
) {
  return unit.one(
    "SELECT COALESCE(SUM(r.quantity),0) AS used FROM costume_reservations r LEFT JOIN schedules s ON s.id=r.schedule_id LEFT JOIN rental_orders rent ON rent.order_id=r.order_id WHERE r.costume_id=? AND r.size=? AND (r.schedule_id IS NULL OR r.schedule_id<>?) AND r.status IN ('temporary','held','approved','confirmed') AND (r.expires_at IS NULL OR r.expires_at>UTC_TIMESTAMP(3)) AND (s.id IS NULL OR s.status<>'cancelled') AND r.receive_date<=? AND (r.return_date>=? OR (r.phase='rental' AND rent.status='handed_over'))",
    [costumeId, size, exclude, currentDay, currentDay],
  );
}

/** Kiểm tra có lịch chụp nào dùng trang phục cùng ngày mà chưa ghi nhận giữ đồ chi tiết. */
export async function findUnknownScheduleCostumeUsage(
  unit: SqlUnit,
  costumeId: unknown,
  exclude: string,
  currentDay: string,
) {
  return unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_costumes c ON c.schedule_id=s.id WHERE c.costume_id=? AND s.id<>? AND s.status<>'cancelled' AND s.shoot_date=? AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=c.costume_id AND r.status NOT IN ('released','expired','transferred')) LIMIT 1",
    [costumeId, exclude, currentDay],
  );
}

/** Thêm mới một bản ghi lịch chụp vào bảng schedules. */
export async function insertSchedule(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('schedules', data);
}

/** Cập nhật bản ghi lịch chụp theo ID. */
export async function updateScheduleRow(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('schedules', 'id', id, data);
}

/** Xóa toàn bộ danh sách ekip gắn với lịch chụp. */
export async function deleteScheduleCrew(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedule_crew WHERE schedule_id=?', [scheduleId]);
}

/** Xóa các bản ghi giữ trang phục ở phase='schedule' của lịch chụp trong costume_reservations. */
export async function deleteSchedulePhaseCostumeReservations(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute("DELETE FROM costume_reservations WHERE schedule_id=? AND phase='schedule'", [
    scheduleId,
  ]);
}

/** Xóa toàn bộ bản ghi giữ trang phục gắn với lịch chụp. */
export async function deleteAllScheduleCostumeReservations(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM costume_reservations WHERE schedule_id=?', [scheduleId]);
}

/** Xóa danh sách trang phục liên kết với lịch chụp. */
export async function deleteScheduleCostumes(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedule_costumes WHERE schedule_id=?', [scheduleId]);
}

/** Thêm một thành viên ekip vào lịch chụp với vai trò lead hoặc support. */
export async function insertScheduleCrewMember(
  unit: SqlUnit,
  scheduleId: unknown,
  userId: unknown,
  role: 'lead' | 'support',
) {
  return unit.execute('INSERT INTO schedule_crew(schedule_id,user_id,role) VALUES(?,?,?)', [
    scheduleId,
    userId,
    role,
  ]);
}

/** Liên kết một trang phục với lịch chụp. */
export async function insertScheduleCostume(
  unit: SqlUnit,
  scheduleId: unknown,
  costumeId: unknown,
) {
  return unit.execute('INSERT INTO schedule_costumes(schedule_id,costume_id) VALUES(?,?)', [
    scheduleId,
    costumeId,
  ]);
}

/** Thêm mới một bản ghi giữ trang phục. */
export async function insertCostumeReservation(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costume_reservations', data);
}

/** Xóa bản ghi lịch chụp khỏi bảng schedules theo ID. */
export async function deleteScheduleRow(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedules WHERE id=?', [scheduleId]);
}

/** Kiểm tra người dùng có vai trò thợ chụp tồn tại theo ID. */
export async function findPhotographerUser(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3', [id]);
}

/** Lấy danh sách lịch chụp của thợ chụp trong khoảng ngày yêu cầu. */
export async function listPhotographerCalendarRows(
  unit: SqlUnit,
  photographerId: string,
  from: string,
  to: string,
) {
  return unit.rows(
    'SELECT s.*,c.role FROM schedules s JOIN schedule_crew c ON c.schedule_id=s.id WHERE c.user_id=? AND s.shoot_date>=? AND s.shoot_date<=? ORDER BY s.shoot_date,s.start_at,s.id',
    [photographerId, from, to],
  );
}

/** Truy vấn danh sách lịch chụp có phân trang theo điều kiện lọc. */
export async function querySchedules(
  unit: SqlUnit,
  filter: string,
  args: any[],
  limit: number,
  offset: number,
) {
  const [total, rows] = await Promise.all([
    unit.one(`SELECT COUNT(*) AS total FROM schedules s WHERE ${filter}`, args),
    unit.rows(
      `SELECT s.* FROM schedules s WHERE ${filter} ORDER BY s.shoot_date DESC,s.id DESC LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    ),
  ]);
  return { total, rows };
}

/** Tìm lịch chụp gần nhất của một lớp học, có lọc theo thợ chụp nếu cần. */
export async function findLatestCustomerScheduleRow(
  unit: SqlUnit,
  classId: unknown,
  photographerSqlId: string | null,
) {
  return unit.rows(
    `SELECT s.* FROM schedules s WHERE class_id=?${photographerSqlId ? ' AND EXISTS(SELECT 1 FROM schedule_crew c WHERE c.schedule_id=s.id AND c.user_id=?)' : ''} ORDER BY shoot_date DESC,id DESC LIMIT 1`,
    photographerSqlId ? [classId, photographerSqlId] : [classId],
  );
}

/** Lấy pipeline_stage và activity_logs của lớp trong classYearbook kèm khóa FOR UPDATE. */
export async function findClassPipelineForUpdate(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT id,pipeline_stage,activity_logs FROM classYearbook WHERE id=? FOR UPDATE',
    [classId],
  );
}

/** Cập nhật trạng thái quy trình chăm sóc của lớp học. */
export async function updateClassPipelineStage(
  unit: SqlUnit,
  classId: string,
  data: Record<string, unknown>,
) {
  return unit.update('classYearbook', 'id', classId, data);
}
