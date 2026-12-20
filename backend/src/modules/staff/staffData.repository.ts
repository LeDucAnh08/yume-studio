import { SqlProblem, type SqlUnit } from '../../mysql/database';

export async function findUserSummaryById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT id,username,name,role_id,is_active,created_at FROM users WHERE id=?', [
    id,
  ]);
}

export async function findYearbookPackageSummaryById(unit: SqlUnit, packageId: unknown) {
  return unit.one('SELECT id,name,price_per_member FROM yearbook_packages WHERE id=?', [packageId]);
}

export async function resolveClassId(unit: SqlUnit, value: unknown) {
  return unit.resolve('classYearbook', value, ['classes', 'customers']);
}

export async function findClassById(unit: SqlUnit, id: unknown, lock = false) {
  return unit.one(`SELECT * FROM classYearbook WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

export async function classRow(unit: SqlUnit, value: unknown, lock = false) {
  const id = await resolveClassId(unit, value),
    row = await findClassById(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy lớp học.');
  return row;
}

export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

export async function resolveYearbookPackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

export async function findYearbookPackageById(unit: SqlUnit, pkgId: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [pkgId]);
}

export async function findYearbookPackageExists(unit: SqlUnit, pkgId: string) {
  return unit.one('SELECT id FROM yearbook_packages WHERE id=?', [pkgId]);
}

export async function listYearbookPackageCostumeNames(unit: SqlUnit, pkgId: string) {
  return unit.rows(
    'SELECT ct.name FROM yearbook_package_costume_types yp JOIN costume_types ct ON ct.id=yp.costume_type_id WHERE yp.package_id=?',
    [pkgId],
  );
}

export async function queryClasses(
  unit: SqlUnit,
  where: string,
  args: any[],
  limit: number,
  offset: number,
) {
  const [total, rows, countRows, schoolRows] = await Promise.all([
    unit.one(`SELECT COUNT(*) AS total FROM classYearbook ${where}`, args),
    unit.rows(
      `SELECT * FROM classYearbook ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    ),
    unit.rows('SELECT pipeline_stage,COUNT(*) AS cnt FROM classYearbook GROUP BY pipeline_stage'),
    unit.rows(
      "SELECT DISTINCT TRIM(school) AS school FROM classYearbook WHERE school IS NOT NULL AND TRIM(school)<>'' ORDER BY school",
    ),
  ]);
  return { total, rows, countRows, schoolRows };
}

export async function listClassYearbookOrders(unit: SqlUnit, classId: unknown) {
  return unit.rows(
    'SELECT order_id FROM yearbook_orders WHERE class_id=? AND workflow_created_at IS NOT NULL ORDER BY workflow_created_at DESC,order_id DESC',
    [classId],
  );
}

export async function resolveOrderId(unit: SqlUnit, selectedOrder: unknown) {
  return unit.resolve('orders', selectedOrder, ['bookings', 'bookingworkflows']);
}

export async function listClassStudentRows(unit: SqlUnit, targetId: unknown, byOrder: boolean) {
  return unit.rows(
    `SELECT * FROM studentYearbook WHERE ${byOrder ? 'order_id=?' : 'class_id=? AND order_id IS NULL'} ORDER BY position,id`,
    [targetId],
  );
}

export async function findClassYearbookOrderExists(unit: SqlUnit, classId: unknown) {
  return unit.one('SELECT order_id FROM yearbook_orders WHERE class_id=? LIMIT 1', [classId]);
}

export async function insertClassYearbook(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('classYearbook', data);
}

export async function updateClassYearbook(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('classYearbook', 'id', id, data);
}

export async function externalClassId(unit: SqlUnit, id: string) {
  return unit.external('classYearbook', id, 'classes');
}

export async function findClassLatestSchedule(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date DESC,id DESC LIMIT 1',
    [classId],
  );
}

export async function hasClassLinkedRecords(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT order_id FROM yearbook_orders WHERE class_id=? UNION ALL SELECT id FROM schedules WHERE class_id=? UNION ALL SELECT id FROM finance_transactions WHERE class_id=? LIMIT 1',
    [classId, classId, classId],
  );
}

export async function deleteLegacyClassStudents(unit: SqlUnit, classId: unknown) {
  return unit.execute('DELETE FROM studentYearbook WHERE class_id=? AND order_id IS NULL', [
    classId,
  ]);
}

export async function deleteClassYearbook(unit: SqlUnit, classId: unknown) {
  return unit.execute('DELETE FROM classYearbook WHERE id=?', [classId]);
}

export async function resolveStudentId(unit: SqlUnit, id: unknown) {
  return unit.resolve('studentYearbook', id, ['students', 'bookingworkflows']);
}

export async function findStudentByIdWithClass(unit: SqlUnit, id: string, lock = false) {
  return unit.one(
    `SELECT * FROM studentYearbook WHERE id=? AND class_id IS NOT NULL${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
}

export async function queryStudents(
  unit: SqlUnit,
  where: string,
  args: any[],
  limit: number,
  offset: number,
) {
  const [total, rows] = await Promise.all([
    unit.one(
      `SELECT COUNT(*) AS total,SUM(gender='male') AS totalMale,SUM(gender='female') AS totalFemale FROM studentYearbook WHERE ${where}`,
      args,
    ),
    unit.rows(`SELECT * FROM studentYearbook WHERE ${where} ORDER BY name,id LIMIT ? OFFSET ?`, [
      ...args,
      limit,
      offset,
    ]),
  ]);
  return { total, rows };
}

export async function getNextStudentPosition(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT COALESCE(MAX(position),-1)+1 AS next FROM studentYearbook WHERE class_id=?',
    [classId],
  );
}

export async function insertStudent(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('studentYearbook', data);
}

export async function updateStudent(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('studentYearbook', 'id', id, data);
}

export async function deleteStudent(unit: SqlUnit, id: unknown) {
  return unit.execute('DELETE FROM studentYearbook WHERE id=?', [id]);
}
