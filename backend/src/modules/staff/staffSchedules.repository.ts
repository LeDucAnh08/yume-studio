import type { SqlUnit } from '../../mysql/database';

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

export async function resolveScheduleId(unit: SqlUnit, value: unknown) {
  return unit.resolve('schedules', value, ['schedules']);
}

export async function findScheduleById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM schedules WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

export async function findScheduleCrewMember(unit: SqlUnit, scheduleId: string, userId: string) {
  return unit.one('SELECT schedule_id FROM schedule_crew WHERE schedule_id=? AND user_id=?', [
    scheduleId,
    userId,
  ]);
}

export async function findActivePhotographerById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1', [id]);
}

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

export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

export async function resolveYearbookPackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

export async function findYearbookPackageExists(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM yearbook_packages WHERE id=?', [id]);
}

export async function findActiveCoordinatorById(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id IN (1,7) AND is_active=1', [id]);
}

export async function resolveCostumeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costumes', value, ['costumes']);
}

export async function findCostumeExists(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM costumes WHERE id=?', [id]);
}

export async function listGoodCostumeInventorySizes(unit: SqlUnit, costumeId: string) {
  return unit.rows(
    "SELECT size,SUM(quantity) AS quantity FROM costume_inventory WHERE costume_id=? AND `condition`='good' GROUP BY size HAVING SUM(quantity)>0",
    [costumeId],
  );
}

export async function sumGoodCostumeInventory(unit: SqlUnit, costumeId: unknown, size: unknown) {
  return unit.one(
    "SELECT COALESCE(SUM(quantity),0) AS good FROM costume_inventory WHERE costume_id=? AND size=? AND `condition`='good'",
    [costumeId, size],
  );
}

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

export async function insertSchedule(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('schedules', data);
}

export async function updateScheduleRow(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('schedules', 'id', id, data);
}

export async function deleteScheduleCrew(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedule_crew WHERE schedule_id=?', [scheduleId]);
}

export async function deleteSchedulePhaseCostumeReservations(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute("DELETE FROM costume_reservations WHERE schedule_id=? AND phase='schedule'", [
    scheduleId,
  ]);
}

export async function deleteAllScheduleCostumeReservations(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM costume_reservations WHERE schedule_id=?', [scheduleId]);
}

export async function deleteScheduleCostumes(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedule_costumes WHERE schedule_id=?', [scheduleId]);
}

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

export async function insertCostumeReservation(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costume_reservations', data);
}

export async function deleteScheduleRow(unit: SqlUnit, scheduleId: unknown) {
  return unit.execute('DELETE FROM schedules WHERE id=?', [scheduleId]);
}

export async function findPhotographerUser(unit: SqlUnit, id: string) {
  return unit.one('SELECT id FROM users WHERE id=? AND role_id=3', [id]);
}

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

export async function findClassPipelineForUpdate(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT id,pipeline_stage,activity_logs FROM classYearbook WHERE id=? FOR UPDATE',
    [classId],
  );
}

export async function updateClassPipelineStage(
  unit: SqlUnit,
  classId: string,
  data: Record<string, unknown>,
) {
  return unit.update('classYearbook', 'id', classId, data);
}
