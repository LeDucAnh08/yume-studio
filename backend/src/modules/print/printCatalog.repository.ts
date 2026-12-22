import { integer, type SqlUnit } from '../../mysql/database';
import type { PrintCatalogLookup } from './printPricing';

export type PrintCatalogKind = 'materials' | 'sizes' | 'frames' | 'glasses' | 'products';

export const TABLES: Record<PrintCatalogKind, string> = {
  materials: 'print_materials',
  sizes: 'print_sizes',
  frames: 'print_frames',
  glasses: 'print_glasses',
  products: 'print_products',
};

export const COLLECTIONS: Record<PrintCatalogKind, string> = {
  materials: 'print_materials',
  sizes: 'print_sizes',
  frames: 'print_frames',
  glasses: 'print_glasses',
  products: 'print_products',
};

/** Đếm tổng số tùy chọn hiện có trong bảng danh mục in tương ứng. */
export async function countPrintCatalogOptions(unit: SqlUnit, kind: PrintCatalogKind) {
  const table = TABLES[kind];
  const count = await unit.one<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`);
  return Number(count?.cnt || 0);
}

/** Thêm mới một bản ghi tùy chọn vào bảng danh mục in. */
export async function insertPrintCatalogOption(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  row: Record<string, unknown>,
) {
  return unit.insert(TABLES[kind], row);
}

/** Cập nhật thông tin bản ghi tùy chọn trong bảng danh mục in. */
export async function updatePrintCatalogOption(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update(TABLES[kind], 'id', id, row);
}

/** Liệt kê các bản ghi tùy chọn chưa xóa của danh mục in theo trạng thái hoạt động. */
export async function listPrintCatalogRows(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  includeInactive: boolean,
) {
  const where = includeInactive
    ? 'WHERE deleted_at IS NULL'
    : 'WHERE deleted_at IS NULL AND active=1';
  return unit.rows(`SELECT * FROM ${TABLES[kind]} ${where} ORDER BY display_order, name, id`);
}

/** Lấy toàn bộ bản ghi tùy chọn của một loại danh mục in. */
export async function listAllPrintCatalogRows(unit: SqlUnit, kind: PrintCatalogKind) {
  return unit.rows(`SELECT * FROM ${TABLES[kind]}`);
}

/** Tìm bản ghi tùy chọn danh mục in theo ID nội bộ. */
export async function findPrintCatalogRowById(unit: SqlUnit, kind: PrintCatalogKind, id: string) {
  return unit.one(`SELECT * FROM ${TABLES[kind]} WHERE id=?`, [id]);
}

/** Lock FOR UPDATE bản ghi tùy chọn danh mục in chưa xóa (deleted_at IS NULL). */
export async function findPrintCatalogRowForUpdate(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  id: string,
) {
  return unit.one(`SELECT * FROM ${TABLES[kind]} WHERE id=? AND deleted_at IS NULL FOR UPDATE`, [
    id,
  ]);
}

/** Quy đổi ID bên ngoài sang ID nội bộ của bảng danh mục in. */
export async function resolvePrintCatalogId(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  externalId: string,
) {
  return unit.resolve(TABLES[kind], externalId, [COLLECTIONS[kind]]);
}

/** Tải bảng tra cứu chất liệu, kích thước, khung và kính để tính giá in. */
export async function loadSqlPrintCatalogLookupRows(unit: SqlUnit): Promise<PrintCatalogLookup> {
  const toMap = async (kind: 'materials' | 'sizes' | 'frames' | 'glasses') => {
    const rows = await listAllPrintCatalogRows(unit, kind);
    const entries = await Promise.all(
      rows.map(async (row) => {
        const ext = await unit.external(TABLES[kind], String(row.id), COLLECTIONS[kind]);
        return [
          ext,
          {
            id: ext,
            name: row.name,
            extraPrice: integer(row.extra_price),
            active: !!row.active,
            deletedAt: row.deleted_at,
          },
        ] as const;
      }),
    );
    return new Map(entries);
  };
  const [materials, sizes, frames, glasses] = await Promise.all([
    toMap('materials'),
    toMap('sizes'),
    toMap('frames'),
    toMap('glasses'),
  ]);
  return { materials, sizes, frames, glasses };
}
