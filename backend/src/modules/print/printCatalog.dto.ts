import { integer, type SqlUnit } from '../../mysql/database';
import { COLLECTIONS, TABLES, type PrintCatalogKind } from './printCatalog.repository';

/** Chuyển đổi bản ghi tùy chọn danh mục in sang định dạng DTO trả về client. */
export async function optionDto(unit: SqlUnit, kind: PrintCatalogKind, row: Record<string, any>) {
  const table = TABLES[kind];
  const base = {
    _id: await unit.external(table, String(row.id), COLLECTIONS[kind]),
    name: row.name,
    imageUrl: row.image_url || '',
    active: !!row.active,
    displayOrder: Number(row.display_order || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (kind === 'products') {
    return {
      ...base,
      description: row.description || '',
      basePrice: integer(row.base_price),
      defaultMaterial: row.default_material_id
        ? await unit.external('print_materials', String(row.default_material_id), 'print_materials')
        : null,
      defaultSize: row.default_size_id
        ? await unit.external('print_sizes', String(row.default_size_id), 'print_sizes')
        : null,
      defaultFrame: row.default_frame_id
        ? await unit.external('print_frames', String(row.default_frame_id), 'print_frames')
        : null,
      defaultGlass: row.default_glass_id
        ? await unit.external('print_glasses', String(row.default_glass_id), 'print_glasses')
        : null,
    };
  }
  return {
    ...base,
    extraPrice: integer(row.extra_price),
    ...(kind === 'sizes'
      ? {
          widthCm: row.width_cm != null ? Number(row.width_cm) : undefined,
          heightCm: row.height_cm != null ? Number(row.height_cm) : undefined,
        }
      : {}),
  };
}
