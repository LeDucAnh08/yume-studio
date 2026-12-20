import { externalAliases, type SqlUnit } from '../../mysql/database';
import type { CostumeInventoryInput } from '../../utils/costumeInput';

export async function findAllCostumeTypes(unit: SqlUnit) {
  return unit.rows('SELECT * FROM costume_types ORDER BY name,id');
}

export async function externalCostumeTypeId(unit: SqlUnit, id: string) {
  return unit.external('costume_types', id, 'costumetypes');
}

export async function resolveCostumeTypeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costume_types', value, ['costumetypes']);
}

export async function insertCostumeType(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costume_types', data);
}

export async function updateCostumeTypeById(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('costume_types', 'id', id, data);
}

export async function deleteCostumeTypeById(unit: SqlUnit, id: string) {
  return unit.execute('DELETE FROM costume_types WHERE id=?', [id]);
}

export async function findCostumeTypeExists(unit: SqlUnit, typeId: string) {
  return unit.one('SELECT id FROM costume_types WHERE id=?', [typeId]);
}

export async function findCostumeTypesByIds(unit: SqlUnit, typeIds: string[]) {
  if (!typeIds.length) return [];
  return unit.rows(
    `SELECT * FROM costume_types WHERE id IN (${typeIds.map(() => '?').join(',')})`,
    typeIds,
  );
}

export async function getCostumeAliases(unit: SqlUnit, ids: string[]) {
  return externalAliases(unit, 'costumes', ids, 'costumes');
}

export async function getCostumeTypeAliases(unit: SqlUnit, typeIds: string[]) {
  return externalAliases(unit, 'costume_types', typeIds, 'costumetypes');
}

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

export async function findAllCostumes(unit: SqlUnit) {
  return unit.rows('SELECT * FROM costumes ORDER BY created_at DESC,id DESC');
}

export async function resolveCostumeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costumes', value, ['costumes']);
}

export async function findCostumeById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM costumes WHERE id=?', [id]);
}

export async function findCostumeByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM costumes WHERE id=? FOR UPDATE', [id]);
}

export async function findCostumeReservationUsage(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT id FROM costume_reservations WHERE costume_id=? LIMIT 1', [costumeId]);
}

export async function findCostumeScheduleUsage(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT schedule_id FROM schedule_costumes WHERE costume_id=? LIMIT 1', [
    costumeId,
  ]);
}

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

export async function findGoodCostumeInventory(unit: SqlUnit, costumeId: string) {
  return unit.rows(
    'SELECT size,quantity FROM costume_inventory WHERE costume_id=? AND `condition`=?',
    [costumeId, 'good'],
  );
}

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

export async function insertCostume(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('costumes', data);
}

export async function updateCostumeById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('costumes', 'id', id, data);
}

export async function replaceCostumeInventory(
  unit: SqlUnit,
  costumeId: string,
  inventory: CostumeInventoryInput[],
) {
  await unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [costumeId]);
  for (const item of inventory)
    await unit.insert('costume_inventory', { costume_id: costumeId, ...item });
}

export async function deleteCostumeInventory(unit: SqlUnit, costumeId: string) {
  return unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [costumeId]);
}

export async function deleteCostumeById(unit: SqlUnit, costumeId: string) {
  return unit.execute('DELETE FROM costumes WHERE id=?', [costumeId]);
}

export async function findPackageCostumeTypes(unit: SqlUnit, packageId: unknown) {
  return unit.rows(
    'SELECT t.* FROM costume_types t JOIN yearbook_package_costume_types p ON p.costume_type_id=t.id WHERE p.package_id=? ORDER BY t.id',
    [packageId],
  );
}

export async function externalPackageId(unit: SqlUnit, id: string) {
  return unit.external('yearbook_packages', id, 'packages');
}

export async function resolvePackageId(unit: SqlUnit, value: unknown) {
  return unit.resolve('yearbook_packages', value, ['packages']);
}

export async function findAllPackages(unit: SqlUnit) {
  return unit.rows('SELECT * FROM yearbook_packages ORDER BY name,id');
}

export async function findPackageById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

export async function findPackageByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [id]);
}

export async function insertPackage(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('yearbook_packages', data);
}

export async function updatePackageById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('yearbook_packages', 'id', id, data);
}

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

export async function findPackageYearbookOrderUsage(unit: SqlUnit, packageId: string) {
  return unit.one('SELECT order_id FROM yearbook_orders WHERE package_id=? LIMIT 1', [packageId]);
}

export async function findPackageScheduleUsage(unit: SqlUnit, packageId: string) {
  return unit.one('SELECT id FROM schedules WHERE yearbook_package_id=? LIMIT 1', [packageId]);
}

export async function deletePackageCostumeTypes(unit: SqlUnit, packageId: string) {
  return unit.execute('DELETE FROM yearbook_package_costume_types WHERE package_id=?', [packageId]);
}

export async function deletePackageById(unit: SqlUnit, packageId: string) {
  return unit.execute('DELETE FROM yearbook_packages WHERE id=?', [packageId]);
}

export async function findConceptCostumeTypeIds(unit: SqlUnit, conceptId: unknown) {
  return unit.rows<{ costume_type_id: string }>(
    'SELECT costume_type_id FROM concept_costume_types WHERE concept_id=? ORDER BY costume_type_id',
    [conceptId],
  );
}

export async function externalConceptId(unit: SqlUnit, id: string) {
  return unit.external('concepts', id, 'concepts');
}

export async function findCanonicalConceptDetailSourceId(unit: SqlUnit, conceptId: unknown) {
  return unit.one<{ source_id: string }>(
    "SELECT source_id FROM legacy_id_map WHERE target_table='concepts' AND target_id=? AND source_collection='concept_details' AND source_path='catalog_current' LIMIT 1",
    [conceptId],
  );
}

export async function resolveConceptId(
  unit: SqlUnit,
  value: unknown,
  collections: ('concept_details' | 'concepts')[] = ['concept_details', 'concepts'],
) {
  return unit.resolve('concepts', value, collections);
}

export async function findConceptById(unit: SqlUnit, id: string, activeOnly: boolean) {
  return unit.one(
    'SELECT * FROM concepts WHERE id=?' +
      (activeOnly ? ' AND active=1 AND deleted_at IS NULL' : ''),
    [id],
  );
}

export async function findConceptByIdForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM concepts WHERE id=? FOR UPDATE', [id]);
}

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

export async function findConceptsCatalogRows(unit: SqlUnit, manage: boolean) {
  return unit.rows(
    'SELECT * FROM concepts' +
      (manage ? '' : ' WHERE active=1 AND deleted_at IS NULL') +
      ' ORDER BY name,id',
  );
}

export async function insertConcept(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('concepts', data);
}

export async function updateConceptById(unit: SqlUnit, id: string, data: Record<string, unknown>) {
  return unit.update('concepts', 'id', id, data);
}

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
