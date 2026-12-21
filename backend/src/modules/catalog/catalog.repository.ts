import { externalAliases, type SqlUnit } from '../../mysql/database';
import type { CostumeInventoryInput } from '../../utils/costumeInput';

/** Lấy toàn bộ bản ghi từ bảng costume_types sắp xếp theo name, id. */
export async function findAllCostumeTypes(unit: SqlUnit) {
  return unit.rows('SELECT * FROM costume_types ORDER BY name,id');
}

/** Lấy external ID của bản ghi costume_types (collection costumetypes). */
export async function externalCostumeTypeId(unit: SqlUnit, id: string) {
  return unit.external('costume_types', id, 'costumetypes');
}

/** Resolve internal ID của bản ghi costume_types từ ID hoặc alias đầu vào. */
export async function resolveCostumeTypeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costume_types', value, ['costumetypes']);
}

/** Thêm bản ghi mới vào bảng costume_types. */
export async function insertCostumeType(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costume_types', data);
}

/** Cập nhật bản ghi costume_types theo id. */
export async function updateCostumeTypeById(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('costume_types', 'id', id, data);
}

/** Xóa bản ghi costume_types theo id. */
export async function deleteCostumeTypeById(unit: SqlUnit, id: string) {
  return unit.execute('DELETE FROM costume_types WHERE id=?', [id]);
}

/** Kiểm tra bản ghi costume_types có tồn tại theo id hay không. */
export async function findCostumeTypeExists(unit: SqlUnit, typeId: string) {
  return unit.one('SELECT id FROM costume_types WHERE id=?', [typeId]);
}

/** Lấy danh sách bản ghi costume_types theo danh sách id. */
export async function findCostumeTypesByIds(unit: SqlUnit, typeIds: string[]) {
  if (!typeIds.length) return [];
  return unit.rows(
    `SELECT * FROM costume_types WHERE id IN (${typeIds.map(() => '?').join(',')})`,
    typeIds,
  );
}

/** Lấy Map ánh xạ internal id sang external ID cho danh sách trang phục. */
export async function getCostumeAliases(unit: SqlUnit, ids: string[]) {
  return externalAliases(unit, 'costumes', ids, 'costumes');
}

/** Lấy Map ánh xạ internal id sang external ID cho danh sách loại trang phục. */
export async function getCostumeTypeAliases(unit: SqlUnit, typeIds: string[]) {
  return externalAliases(unit, 'costume_types', typeIds, 'costumetypes');
}

/** Lấy dữ liệu tồn kho từ bảng costume_inventory theo danh sách costume_id. */
export async function findCostumeInventoryByCostumeIds(unit: SqlUnit, ids: string[]) {
  if (!ids.length) return [];
  return unit.rows<{
    costume_id: string;
    size: string;
    condition: string;
    quantity: number;
  }>(
    `SELECT costume_id,size,\`condition\`,quantity FROM costume_inventory WHERE costume_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
    ids,
  );
}

/** Lấy toàn bộ bản ghi từ bảng costumes sắp xếp mới nhất trước. */
export async function findAllCostumes(unit: SqlUnit) {
  return unit.rows('SELECT * FROM costumes ORDER BY created_at DESC,id DESC');
}

/** Resolve internal ID của bản ghi costumes từ ID hoặc alias đầu vào. */
export async function resolveCostumeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costumes', value, ['costumes']);
}

/** Tìm bản ghi costumes theo id. */
export async function findCostumeById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM costumes WHERE id=?', [id]);
}

/** Tìm và lock bản ghi costumes bằng FOR UPDATE trong transaction. */
export async function findCostumeByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM costumes WHERE id=? FOR UPDATE', [id]);
}

/** Kiểm tra trang phục có từng được giữ chỗ trong bảng costume_reservations hay không. */
export async function findCostumeReservationUsage(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT id FROM costume_reservations WHERE costume_id=? LIMIT 1', [costumeId]);
}

/** Kiểm tra trang phục có đang được gắn trong bảng schedule_costumes hay không. */
export async function findCostumeScheduleUsage(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT schedule_id FROM schedule_costumes WHERE costume_id=? LIMIT 1', [
    costumeId,
  ]);
}

/** Lấy các hold còn hiệu lực trong costume_reservations (approved/confirmed hoặc temporary/held chưa hết hạn) từ mốc fromDay. */
export async function findActiveCostumeReservations(
  unit: SqlUnit,
  costumeId: string,
  fromDay: string,
) {
  return unit.rows(
    "SELECT size,quantity,receive_date,return_date FROM costume_reservations WHERE costume_id=? AND return_date>=? AND (status IN ('approved','confirmed') OR (status IN ('temporary','held') AND expires_at>UTC_TIMESTAMP(3)))",
    [costumeId, fromDay],
  );
}

/** Lấy số lượng tồn kho condition='good' theo từng size trong costume_inventory. */
export async function findGoodCostumeInventory(unit: SqlUnit, costumeId: string) {
  return unit.rows(
    'SELECT size,quantity FROM costume_inventory WHERE costume_id=? AND `condition`=?',
    [costumeId, 'good'],
  );
}

/** Kiểm tra trang phục có thuộc lịch chụp (pending/confirmed/completed) từ fromDay trở đi nhưng chưa có bản ghi costume_reservations tương ứng hay không. */
export async function findLegacyScheduleCostumeConflict(
  unit: SqlUnit,
  costumeId: string,
  fromDay: string,
) {
  return unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_costumes sc ON sc.schedule_id=s.id WHERE sc.costume_id=? AND s.shoot_date>=? AND s.status IN ('pending','confirmed','completed') AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=?) LIMIT 1",
    [costumeId, fromDay, costumeId],
  );
}

/** Thêm bản ghi mới vào bảng costumes. */
export async function insertCostume(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costumes', data);
}

/** Cập nhật bản ghi costumes theo id. */
export async function updateCostumeById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('costumes', 'id', id, data);
}

/** Xóa tồn kho cũ và ghi lại toàn bộ costume_inventory cho một trang phục. */
export async function replaceCostumeInventory(
  unit: SqlUnit,
  costumeId: string,
  inventory: CostumeInventoryInput[],
) {
  await unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [costumeId]);
  for (const item of inventory)
    await unit.insert('costume_inventory', { costume_id: costumeId, ...item });
}

/** Xóa toàn bộ bản ghi costume_inventory của một trang phục. */
export async function deleteCostumeInventory(unit: SqlUnit, costumeId: string) {
  return unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [costumeId]);
}

/** Xóa bản ghi costumes theo id. */
export async function deleteCostumeById(unit: SqlUnit, costumeId: string) {
  return unit.execute('DELETE FROM costumes WHERE id=?', [costumeId]);
}

/** Lấy danh sách costume_types gắn với gói kỷ yếu qua yearbook_package_costume_types. */
export async function findPackageCostumeTypes(unit: SqlUnit, packageId: unknown) {
  return unit.rows(
    'SELECT t.* FROM costume_types t JOIN yearbook_package_costume_types p ON p.costume_type_id=t.id WHERE p.package_id=? ORDER BY t.id',
    [packageId],
  );
}

/** Lấy external ID của bản ghi yearbook_packages (collection packages). */
export async function externalPackageId(unit: SqlUnit, id: string) {
  return unit.external('yearbook_packages', id, 'packages');
}

/** Resolve internal ID của bản ghi yearbook_packages từ ID hoặc alias đầu vào. */
export async function resolvePackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

/** Lấy toàn bộ bản ghi yearbook_packages sắp xếp theo name, id. */
export async function findAllPackages(unit: SqlUnit) {
  return unit.rows('SELECT * FROM yearbook_packages ORDER BY name,id');
}

/** Tìm bản ghi yearbook_packages theo id. */
export async function findPackageById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

/** Tìm và lock bản ghi yearbook_packages bằng FOR UPDATE trong transaction. */
export async function findPackageByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [id]);
}

/** Thêm bản ghi mới vào bảng yearbook_packages. */
export async function insertPackage(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('yearbook_packages', data);
}

/** Cập nhật bản ghi yearbook_packages theo id. */
export async function updatePackageById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('yearbook_packages', 'id', id, data);
}

/** Xóa liên kết cũ và ghi lại danh sách costume_types cho gói trong yearbook_package_costume_types. */
export async function replacePackageCostumeTypes(
  unit: SqlUnit,
  packageId: string,
  rawCostumes: unknown[],
) {
  await unit.execute('DELETE FROM yearbook_package_costume_types WHERE package_id=?', [packageId]);
  for (const value of [...new Set(rawCostumes)]) {
    const type = await unit.resolve('costume_types', value, ['costumetypes']);
    await unit.execute(
      'INSERT INTO yearbook_package_costume_types(package_id,costume_type_id) VALUES (?,?)',
      [packageId, type],
    );
  }
}

/** Kiểm tra gói kỷ yếu đã được tham chiếu trong bảng yearbook_orders hay chưa. */
export async function findPackageYearbookOrderUsage(unit: SqlUnit, packageId: string) {
  return unit.one('SELECT order_id FROM yearbook_orders WHERE package_id=? LIMIT 1', [packageId]);
}

/** Kiểm tra gói kỷ yếu đã được tham chiếu trong bảng schedules hay chưa. */
export async function findPackageScheduleUsage(unit: SqlUnit, packageId: string) {
  return unit.one('SELECT id FROM schedules WHERE yearbook_package_id=? LIMIT 1', [packageId]);
}

/** Xóa các liên kết trong yearbook_package_costume_types của gói kỷ yếu. */
export async function deletePackageCostumeTypes(unit: SqlUnit, packageId: string) {
  return unit.execute('DELETE FROM yearbook_package_costume_types WHERE package_id=?', [packageId]);
}

/** Xóa bản ghi yearbook_packages theo id. */
export async function deletePackageById(unit: SqlUnit, packageId: string) {
  return unit.execute('DELETE FROM yearbook_packages WHERE id=?', [packageId]);
}

/** Lấy danh sách costume_type_id gắn với concept trong concept_costume_types. */
export async function findConceptCostumeTypeIds(unit: SqlUnit, conceptId: unknown) {
  return unit.rows<{ costume_type_id: string }>(
    'SELECT costume_type_id FROM concept_costume_types WHERE concept_id=? ORDER BY costume_type_id',
    [conceptId],
  );
}

/** Lấy external ID của bản ghi concepts (collection concepts). */
export async function externalConceptId(unit: SqlUnit, id: string) {
  return unit.external('concepts', id, 'concepts');
}

/** Lấy source_id hiện hành (source_path='catalog_current') của concept từ legacy_id_map. */
export async function findCanonicalConceptDetailSourceId(unit: SqlUnit, conceptId: unknown) {
  return unit.one<{ source_id: string }>(
    "SELECT source_id FROM legacy_id_map WHERE target_table='concepts' AND target_id=? AND source_collection='concept_details' AND source_path='catalog_current' LIMIT 1",
    [conceptId],
  );
}

/** Resolve internal ID của bản ghi concepts từ ID hoặc alias (concept_details/concepts). */
export async function resolveConceptId(
  unit: SqlUnit,
  value: unknown,
  collections: ('concept_details' | 'concepts')[] = ['concept_details', 'concepts'],
) {
  return unit.resolve('concepts', value, collections);
}

/** Tìm bản ghi concepts theo id, tùy chọn chỉ lấy bản ghi active=1 và chưa bị xóa mềm. */
export async function findConceptById(unit: SqlUnit, id: string, activeOnly: boolean) {
  return unit.one(
    'SELECT * FROM concepts WHERE id=?' +
      (activeOnly ? ' AND active=1 AND deleted_at IS NULL' : ''),
    [id],
  );
}

/** Tìm và lock bản ghi concepts bằng FOR UPDATE trong transaction. */
export async function findConceptByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM concepts WHERE id=? FOR UPDATE', [id]);
}

/** Kiểm tra bản ghi ánh xạ trong legacy_id_map của concept theo source_id và source_path. */
export async function findConceptDetailLegacyAlias(
  unit: SqlUnit,
  id: string,
  sourceId: string,
  sourcePath: string,
) {
  return unit.one(
    "SELECT source_id FROM legacy_id_map WHERE target_table='concepts' AND target_id=? AND source_id=? AND source_collection='concept_details' AND source_path=?",
    [id, sourceId, sourcePath],
  );
}

/** Lấy danh sách concepts sắp xếp theo name, id (lọc active=1 và deleted_at IS NULL nếu không phải chế độ manage). */
export async function findConceptsCatalogRows(unit: SqlUnit, manage: boolean) {
  return unit.rows(
    'SELECT * FROM concepts' +
      (manage ? '' : ' WHERE active=1 AND deleted_at IS NULL') +
      ' ORDER BY name,id',
  );
}

/** Thêm bản ghi mới vào bảng concepts. */
export async function insertConcept(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('concepts', data);
}

/** Cập nhật bản ghi concepts theo id. */
export async function updateConceptById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('concepts', 'id', id, data);
}

/** Xóa liên kết cũ và ghi lại danh sách costume_types cho concept trong concept_costume_types. */
export async function replaceConceptCostumeTypes(
  unit: SqlUnit,
  conceptId: string,
  rawTypes: unknown[],
) {
  await unit.execute('DELETE FROM concept_costume_types WHERE concept_id=?', [conceptId]);
  for (const item of [...new Set(rawTypes)]) {
    const type = await unit.resolve('costume_types', item, ['costumetypes']);
    await unit.execute(
      'INSERT INTO concept_costume_types(concept_id,costume_type_id) VALUES (?,?)',
      [conceptId, type],
    );
  }
}
