import type { SqlUnit } from '../../mysql/database';

/** Đếm tổng số lớp và số trường học duy nhất trong bảng lớp kỷ yếu. */
export async function findPortfolioStatsCounts(unit: SqlUnit) {
  return unit.one(
    "SELECT COUNT(*) AS classes,COUNT(DISTINCT NULLIF(TRIM(school),'')) AS schools FROM classYearbook",
  );
}

/** Lấy danh sách ID loại trang phục đang được dùng cho dịch vụ thuê. */
export async function findUsedRentalCostumeTypeIds(unit: SqlUnit) {
  return unit.rows(
    'SELECT DISTINCT costume_type_id FROM costumes WHERE is_rental_item=1 AND costume_type_id IS NOT NULL',
  );
}

/** Quy đổi mã danh mục bên ngoài sang ID nội bộ của loại trang phục. */
export async function resolveCostumeTypeId(unit: SqlUnit, categoryId: unknown) {
  return unit.resolve('costume_types', categoryId, ['costumetypes']);
}

/** Truy vấn danh sách trang phục cho thuê theo điều kiện lọc. */
export async function findRentalCostumes(unit: SqlUnit, where: string[], args: unknown[]) {
  return unit.rows(
    'SELECT * FROM costumes WHERE ' + where.join(' AND ') + ' ORDER BY name,id',
    args,
  );
}

/** Lấy toàn bộ gói chụp kỷ yếu sắp xếp theo đơn giá tăng dần. */
export async function findAllYearbookPackages(unit: SqlUnit) {
  return unit.rows('SELECT * FROM yearbook_packages ORDER BY price_per_member,id');
}

/** Tìm chi tiết một gói chụp kỷ yếu theo mã định danh. */
export async function findYearbookPackageById(unit: SqlUnit, packageId: string) {
  const id = await unit.resolve('yearbook_packages', packageId, ['packages']);
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

/** Lấy danh sách trang phục loại quần áo gắn với gói chụp kỷ yếu. */
export async function findPackageClothingCostumes(unit: SqlUnit, packageId: string) {
  const id = await unit.resolve('yearbook_packages', packageId, ['packages']);
  return unit.rows(
    "SELECT c.* FROM costumes c JOIN yearbook_package_costume_types t ON t.costume_type_id=c.costume_type_id WHERE t.package_id=? AND c.item_kind='clothing' ORDER BY c.name,c.id",
    [id],
  );
}

/** Đếm số lượng học sinh hiện có của một lớp kỷ yếu. */
export async function countStudentsByClassId(unit: SqlUnit, classId: string) {
  return unit.one('SELECT COUNT(*) AS total FROM studentYearbook WHERE class_id=?', [classId]);
}

/** Tìm vị trí kế tiếp cho học sinh chưa gắn đơn hàng trong lớp. */
export async function findNextUnlinkedStudentPosition(unit: SqlUnit, classId: string) {
  return unit.one(
    'SELECT COALESCE(MAX(position),-1)+1 AS position FROM studentYearbook WHERE class_id=? AND order_id IS NULL',
    [classId],
  );
}

/** Thêm bản ghi học sinh mới vào bảng studentYearbook. */
export async function insertPublicStudent(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('studentYearbook', row);
}

/** Tìm bản ghi học sinh theo ID nội bộ. */
export async function findStudentById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM studentYearbook WHERE id=?', [id]);
}

/** Lấy lịch chụp sớm nhất của lớp theo ID lớp. */
export async function findFirstScheduleByClassId(unit: SqlUnit, classId: string) {
  return unit.one('SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date,id LIMIT 1', [
    classId,
  ]);
}

/** Lưu phản hồi đánh giá từ biểu mẫu công khai vào bảng feedback. */
export async function insertPublicFeedback(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('feedback', row);
}

/** Quy đổi mã đơn kỷ yếu bên ngoài sang ID đơn hàng nội bộ. */
export async function resolveBookingOrderId(unit: SqlUnit, bookingId: unknown) {
  return unit.resolve('orders', bookingId, ['bookings']);
}

/** Lấy danh sách các thợ chụp đang hoạt động trong hệ thống. */
export async function findActivePhotographers(unit: SqlUnit) {
  return unit.rows('SELECT id,name,username FROM users WHERE role_id=3 AND is_active=1');
}
