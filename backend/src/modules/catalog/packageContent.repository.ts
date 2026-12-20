import type { SqlUnit } from '../../mysql/database';

export async function resolvePackageContentId(unit: SqlUnit, packageId: string) {
  return unit.resolve('yearbook_packages', packageId, ['packages']);
}

export async function findPackageForContent(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

export async function findPackageForContentUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [id]);
}

export async function updatePackageContentDetails(
  unit: SqlUnit,
  id: string,
  detailsJson: string | null,
  nextVersion: number,
) {
  return unit.update('yearbook_packages', 'id', id, {
    details: detailsJson,
    details_version: nextVersion,
    updated_at: new Date(),
  });
}
