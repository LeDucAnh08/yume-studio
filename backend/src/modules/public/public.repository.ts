import type { SqlUnit } from '../../mysql/database';

export async function findPortfolioStatsCounts(unit: SqlUnit) {
  return unit.one(
    "SELECT COUNT(*) AS classes,COUNT(DISTINCT NULLIF(TRIM(school),'')) AS schools FROM classYearbook",
  );
}

export async function findUsedRentalCostumeTypeIds(unit: SqlUnit) {
  return unit.rows(
    'SELECT DISTINCT costume_type_id FROM costumes WHERE is_rental_item=1 AND costume_type_id IS NOT NULL',
  );
}

export async function resolveCostumeTypeId(unit: SqlUnit, categoryId: unknown) {
  return unit.resolve('costume_types', categoryId, ['costumetypes']);
}

export async function findRentalCostumes(unit: SqlUnit, where: string[], args: unknown[]) {
  return unit.rows(
    'SELECT * FROM costumes WHERE ' + where.join(' AND ') + ' ORDER BY name,id',
    args,
  );
}

export async function findAllYearbookPackages(unit: SqlUnit) {
  return unit.rows('SELECT * FROM yearbook_packages ORDER BY price_per_member,id');
}

export async function findYearbookPackageById(unit: SqlUnit, packageId: string) {
  const id = await unit.resolve('yearbook_packages', packageId, ['packages']);
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

export async function findPackageClothingCostumes(unit: SqlUnit, packageId: string) {
  const id = await unit.resolve('yearbook_packages', packageId, ['packages']);
  return unit.rows(
    "SELECT c.* FROM costumes c JOIN yearbook_package_costume_types t ON t.costume_type_id=c.costume_type_id WHERE t.package_id=? AND c.item_kind='clothing' ORDER BY c.name,c.id",
    [id],
  );
}

export async function countStudentsByClassId(unit: SqlUnit, classId: string) {
  return unit.one('SELECT COUNT(*) AS total FROM studentYearbook WHERE class_id=?', [classId]);
}

export async function findNextUnlinkedStudentPosition(unit: SqlUnit, classId: string) {
  return unit.one(
    'SELECT COALESCE(MAX(position),-1)+1 AS position FROM studentYearbook WHERE class_id=? AND order_id IS NULL',
    [classId],
  );
}

export async function insertPublicStudent(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('studentYearbook', row);
}

export async function findStudentById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM studentYearbook WHERE id=?', [id]);
}

export async function findFirstScheduleByClassId(unit: SqlUnit, classId: string) {
  return unit.one('SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date,id LIMIT 1', [
    classId,
  ]);
}

export async function insertPublicFeedback(unit: SqlUnit, row: Record<string, unknown>) {
  return unit.insert('feedback', row);
}

export async function resolveBookingOrderId(unit: SqlUnit, bookingId: unknown) {
  return unit.resolve('orders', bookingId, ['bookings']);
}

export async function findActivePhotographers(unit: SqlUnit) {
  return unit.rows('SELECT id,name,username FROM users WHERE role_id=3 AND is_active=1');
}
