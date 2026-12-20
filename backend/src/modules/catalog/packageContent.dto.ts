import { readJson, type SqlUnit } from '../../mysql/database';
import type { PackageImage } from '../../types/packageContent';
import { packageDto } from './catalog.dto';

export function extractPackageGallery(row: Record<string, any>): PackageImage[] {
  return readJson<Record<string, any>>(row.details, {}).gallery || [];
}

export async function packageContentDto(unit: SqlUnit, row: Record<string, any>) {
  return packageDto(unit, row);
}
