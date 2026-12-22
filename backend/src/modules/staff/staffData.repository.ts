import { SqlProblem, type SqlUnit } from '../../mysql/database';

/** Truy vấn thông tin tóm tắt của người dùng theo ID. */
export async function findUserSummaryById(unit: SqlUnit, id: unknown) {
  return unit.one('SELECT id,username,name,role_id,is_active,created_at FROM users WHERE id=?', [
    id,
  ]);
}

/** Truy vấn tên và đơn giá của gói chụp kỷ yếu theo ID. */
export async function findYearbookPackageSummaryById(unit: SqlUnit, packageId: unknown) {
  return unit.one('SELECT id,name,price_per_member FROM yearbook_packages WHERE id=?', [packageId]);
}

/** Resolve external ID của lớp học (classes/customers) sang ID nội bộ trong classYearbook. */
export async function resolveClassId(unit: SqlUnit, value: unknown) {
  return unit.resolve('classYearbook', value, ['classes', 'customers']);
}

/** Tìm bản ghi trong classYearbook theo ID, hỗ trợ khóa FOR UPDATE khi lock=true. */
export async function findClassById(unit: SqlUnit, id: unknown, lock = false) {
  return unit.one(`SELECT * FROM classYearbook WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

/** Resolve ID và lấy bản ghi classYearbook (hỗ trợ FOR UPDATE), ném lỗi 404 nếu không tồn tại. */
export async function classRow(unit: SqlUnit, value: unknown, lock = false) {
  const id = await resolveClassId(unit, value),
    row = await findClassById(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy lớp học.');
  return row;
}

/** Resolve external ID của user sang ID nội bộ trong bảng users. */
export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

/** Resolve external ID của gói kỷ yếu (packages) sang ID nội bộ trong yearbook_packages. */
export async function resolveYearbookPackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

/** Truy vấn đầy đủ thông tin gói chụp kỷ yếu theo ID. */
export async function findYearbookPackageById(unit: SqlUnit, pkgId: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [pkgId]);
}

/** Kiểm tra sự tồn tại của gói chụp kỷ yếu theo ID. */
export async function findYearbookPackageExists(unit: SqlUnit, pkgId: string) {
  return unit.one('SELECT id FROM yearbook_packages WHERE id=?', [pkgId]);
}

/** Lấy danh sách tên loại trang phục thuộc gói chụp kỷ yếu. */
export async function listYearbookPackageCostumeNames(unit: SqlUnit, pkgId: string) {
  return unit.rows(
    'SELECT ct.name FROM yearbook_package_costume_types yp JOIN costume_types ct ON ct.id=yp.costume_type_id WHERE yp.package_id=?',
    [pkgId],
  );
}

/** Truy vấn danh sách lớp học phân trang kèm tổng số, thống kê giai đoạn và danh sách trường. */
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

/** Lấy danh sách đơn kỷ yếu đã khởi tạo luồng xử lý của lớp học. */
export async function listClassYearbookOrders(unit: SqlUnit, classId: unknown) {
  return unit.rows(
    'SELECT order_id FROM yearbook_orders WHERE class_id=? AND workflow_created_at IS NOT NULL ORDER BY workflow_created_at DESC,order_id DESC',
    [classId],
  );
}

/** Resolve external ID của đơn hàng (bookings/bookingworkflows) sang order ID nội bộ. */
export async function resolveOrderId(unit: SqlUnit, selectedOrder: unknown) {
  return unit.resolve('orders', selectedOrder, ['bookings', 'bookingworkflows']);
}

/** Lấy danh sách học sinh của lớp theo đơn hàng hoặc danh sách cũ chưa gắn đơn. */
export async function listClassStudentRows(unit: SqlUnit, targetId: unknown, byOrder: boolean) {
  return unit.rows(
    `SELECT * FROM studentYearbook WHERE ${byOrder ? 'order_id=?' : 'class_id=? AND order_id IS NULL'} ORDER BY position,id`,
    [targetId],
  );
}

/** Kiểm tra lớp học đã có đơn kỷ yếu liên kết hay chưa. */
export async function findClassYearbookOrderExists(unit: SqlUnit, classId: unknown) {
  return unit.one('SELECT order_id FROM yearbook_orders WHERE class_id=? LIMIT 1', [classId]);
}

/** Thêm mới một bản ghi lớp học vào bảng classYearbook. */
export async function insertClassYearbook(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('classYearbook', data);
}

/** Cập nhật thông tin bản ghi lớp học theo ID. */
export async function updateClassYearbook(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('classYearbook', 'id', id, data);
}

/** Lấy external ID của lớp học trong collection classes từ ID nội bộ. */
export async function externalClassId(unit: SqlUnit, id: string) {
  return unit.external('classYearbook', id, 'classes');
}

/** Tìm lịch chụp gần nhất của lớp học. */
export async function findClassLatestSchedule(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date DESC,id DESC LIMIT 1',
    [classId],
  );
}

/** Kiểm tra lớp học có đang liên kết với đơn hàng, lịch chụp hoặc giao dịch tài chính không. */
export async function hasClassLinkedRecords(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT order_id FROM yearbook_orders WHERE class_id=? UNION ALL SELECT id FROM schedules WHERE class_id=? UNION ALL SELECT id FROM finance_transactions WHERE class_id=? LIMIT 1',
    [classId, classId, classId],
  );
}

/** Xóa các học sinh cũ của lớp chưa gắn với đơn hàng nào. */
export async function deleteLegacyClassStudents(unit: SqlUnit, classId: unknown) {
  return unit.execute('DELETE FROM studentYearbook WHERE class_id=? AND order_id IS NULL', [
    classId,
  ]);
}

/** Xóa bản ghi lớp học khỏi bảng classYearbook theo ID. */
export async function deleteClassYearbook(unit: SqlUnit, classId: unknown) {
  return unit.execute('DELETE FROM classYearbook WHERE id=?', [classId]);
}

/** Resolve external ID của học sinh (students/bookingworkflows) sang ID nội bộ trong studentYearbook. */
export async function resolveStudentId(unit: SqlUnit, id: unknown) {
  return unit.resolve('studentYearbook', id, ['students', 'bookingworkflows']);
}

/** Tìm học sinh có class_id trong studentYearbook theo ID, hỗ trợ FOR UPDATE khi lock=true. */
export async function findStudentByIdWithClass(unit: SqlUnit, id: string, lock = false) {
  return unit.one(
    `SELECT * FROM studentYearbook WHERE id=? AND class_id IS NOT NULL${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
}

/** Truy vấn danh sách học sinh phân trang kèm thống kê tổng số nam và nữ. */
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

/** Lấy vị trí thứ tự tiếp theo cho học sinh mới trong lớp. */
export async function getNextStudentPosition(unit: SqlUnit, classId: unknown) {
  return unit.one(
    'SELECT COALESCE(MAX(position),-1)+1 AS next FROM studentYearbook WHERE class_id=?',
    [classId],
  );
}

/** Thêm mới một bản ghi học sinh vào bảng studentYearbook. */
export async function insertStudent(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('studentYearbook', data);
}

/** Cập nhật thông tin học sinh trong bảng studentYearbook theo ID. */
export async function updateStudent(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('studentYearbook', 'id', id, data);
}

/** Xóa bản ghi học sinh khỏi bảng studentYearbook theo ID. */
export async function deleteStudent(unit: SqlUnit, id: unknown) {
  return unit.execute('DELETE FROM studentYearbook WHERE id=?', [id]);
}
