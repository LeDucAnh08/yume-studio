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

export async function countPrintCatalogOptions(unit: SqlUnit, kind: PrintCatalogKind) {
  const table = TABLES[kind];
  const count = await unit.one<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`);
  return Number(count?.cnt || 0);
}

export async function insertPrintCatalogOption(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  row: Record<string, unknown>,
) {
  return unit.insert(TABLES[kind], row);
}

export async function updatePrintCatalogOption(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  id: string,
  row: Record<string, unknown>,
) {
  return unit.update(TABLES[kind], 'id', id, row);
}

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

export async function listAllPrintCatalogRows(unit: SqlUnit, kind: PrintCatalogKind) {
  return unit.rows(`SELECT * FROM ${TABLES[kind]}`);
}

export async function findPrintCatalogRowById(unit: SqlUnit, kind: PrintCatalogKind, id: string) {
  return unit.one(`SELECT * FROM ${TABLES[kind]} WHERE id=?`, [id]);
}

export async function findPrintCatalogRowForUpdate(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  id: string,
) {
  return unit.one(`SELECT * FROM ${TABLES[kind]} WHERE id=? AND deleted_at IS NULL FOR UPDATE`, [
    id,
  ]);
}

export async function resolvePrintCatalogId(
  unit: SqlUnit,
  kind: PrintCatalogKind,
  externalId: string,
) {
  return unit.resolve(TABLES[kind], externalId, [COLLECTIONS[kind]]);
}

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
