import { readJson, type SqlUnit } from '../../mysql/database';
import type { PackageImage } from '../../types/packageContent';
import { packageDto } from './catalog.dto';

/** Trích xuất danh sách ảnh thư viện từ cột nội dung chi tiết của gói chụp. */
export function extractPackageGallery(row: Record<string, any>): PackageImage[] {
  return readJson<Record<string, any>>(row.details, {}).gallery || [];
}

/** Chuyển đổi bản ghi gói chụp kèm nội dung chi tiết sang DTO. */
export async function packageContentDto(unit: SqlUnit, row: Record<string, any>) {
  return packageDto(unit, row);
}
