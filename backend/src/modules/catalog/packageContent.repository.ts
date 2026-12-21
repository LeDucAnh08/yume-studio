import type { SqlUnit } from '../../mysql/database';

/** Resolve internal ID của bản ghi yearbook_packages từ packageId đầu vào. */
export async function resolvePackageContentId(unit: SqlUnit, packageId: string) {
  return unit.resolve('yearbook_packages', packageId, ['packages']);
}

/** Tìm bản ghi yearbook_packages theo id để đọc nội dung chi tiết. */
export async function findPackageForContent(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

/** Tìm và lock bản ghi yearbook_packages bằng FOR UPDATE trước khi cập nhật details. */
export async function findPackageForContentUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [id]);
}

/** Cập nhật cột details JSON và details_version cho bản ghi yearbook_packages. */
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
