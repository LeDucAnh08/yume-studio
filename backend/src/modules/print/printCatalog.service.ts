import { entityId, integer, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
import type { PrintCatalogLookup } from './printPricing';
import { storePrintCatalogImage } from './printStorage';

export type PrintCatalogKind = 'materials' | 'sizes' | 'frames' | 'glasses' | 'products';

export const DEFAULT_PRINT_CATALOG = {
  materials: [
    { name: 'Ảnh giấy lụa', extraPrice: 15000, displayOrder: 1 },
    { name: 'Ảnh giấy bóng', extraPrice: 15000, displayOrder: 2 },
    { name: 'Ảnh gỗ', extraPrice: 65000, displayOrder: 3 },
    { name: 'Ảnh canvas', extraPrice: 85000, displayOrder: 4 },
    { name: 'Ảnh mica', extraPrice: 95000, displayOrder: 5 },
  ],
  sizes: [
    { name: '10x15', extraPrice: 0, widthCm: 10, heightCm: 15, displayOrder: 1 },
    { name: '13x18', extraPrice: 5000, widthCm: 13, heightCm: 18, displayOrder: 2 },
    { name: '15x21', extraPrice: 15000, widthCm: 15, heightCm: 21, displayOrder: 3 },
    { name: '20x30', extraPrice: 35000, widthCm: 20, heightCm: 30, displayOrder: 4 },
    { name: '30x40', extraPrice: 70000, widthCm: 30, heightCm: 40, displayOrder: 5 },
  ],
  frames: [
    { name: 'Không khung', extraPrice: 0, displayOrder: 1 },
    { name: 'Viền trắng', extraPrice: 20000, displayOrder: 2 },
    { name: 'Viền đen', extraPrice: 20000, displayOrder: 3 },
    { name: 'Khung gỗ', extraPrice: 75000, displayOrder: 4 },
    { name: 'Khung nhựa', extraPrice: 45000, displayOrder: 5 },
    { name: 'Khung composite', extraPrice: 60000, displayOrder: 6 },
  ],
  glasses: [
    { name: 'Không kính', extraPrice: 0, displayOrder: 1 },
    { name: 'Kính thường', extraPrice: 20000, displayOrder: 2 },
    { name: 'Kính mờ', extraPrice: 35000, displayOrder: 3 },
    { name: 'Kính chống lóa', extraPrice: 50000, displayOrder: 4 },
  ],
} as const;

const TABLES: Record<PrintCatalogKind, string> = {
  materials: 'print_materials',
  sizes: 'print_sizes',
  frames: 'print_frames',
  glasses: 'print_glasses',
  products: 'print_products',
};

const COLLECTIONS: Record<PrintCatalogKind, string> = {
  materials: 'print_materials',
  sizes: 'print_sizes',
  frames: 'print_frames',
  glasses: 'print_glasses',
  products: 'print_products',
};

function parseKind(raw: string): PrintCatalogKind {
  if (!(raw in TABLES)) throw new SqlProblem(404, 'Không có danh mục sản phẩm in này.');
  return raw as PrintCatalogKind;
}

function safeImageUrl(raw: unknown) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw !== 'string') throw new SqlProblem(400, 'Đường dẫn ảnh minh họa không hợp lệ.');
  const trimmed = raw.trim();
  if (
    /^\/api\/media\/print-catalog\/[a-f0-9-]{36}\.webp$/.test(trimmed) ||
    /^https:\/\//i.test(trimmed)
  ) {
    return trimmed.slice(0, 500);
  }
  throw new SqlProblem(400, 'Chỉ nhận ảnh minh họa tải lên hoặc URL HTTPS.');
}

async function optionDto(unit: SqlUnit, kind: PrintCatalogKind, row: Record<string, any>) {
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

export async function ensureSqlPrintCatalog(unit: SqlUnit) {
  const now = new Date();
  for (const kind of ['materials', 'sizes', 'frames', 'glasses'] as const) {
    const table = TABLES[kind];
    const count = await unit.one<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM ${table}`);
    if (!Number(count?.cnt || 0)) {
      for (const row of DEFAULT_PRINT_CATALOG[kind] as readonly Record<string, any>[]) {
        await unit.insert(table, {
          name: row.name,
          image_url: '',
          extra_price: row.extraPrice,
          ...(kind === 'sizes' ? { width_cm: row.widthCm, height_cm: row.heightCm } : {}),
          active: true,
          display_order: row.displayOrder,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        });
      }
    }
  }
}

export async function loadSqlPrintCatalogLookup(unit: SqlUnit): Promise<PrintCatalogLookup> {
  const toMap = async (kind: 'materials' | 'sizes' | 'frames' | 'glasses') => {
    const rows = await unit.rows(`SELECT * FROM ${TABLES[kind]}`);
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

export async function getPrintCatalog(currentActor: SqlActor, includeInactiveRequested: boolean) {
  const includeInactive = currentActor.roles.some((r) => r === 1) && includeInactiveRequested;
  return transaction(async (unit) => {
    await ensureSqlPrintCatalog(unit);
    const where = includeInactive
      ? 'WHERE deleted_at IS NULL'
      : 'WHERE deleted_at IS NULL AND active=1';
    const load = async (kind: PrintCatalogKind) => {
      const rows = await unit.rows(
        `SELECT * FROM ${TABLES[kind]} ${where} ORDER BY display_order, name, id`,
      );
      return Promise.all(rows.map((r) => optionDto(unit, kind, r)));
    };
    return {
      materials: await load('materials'),
      sizes: await load('sizes'),
      frames: await load('frames'),
      glasses: await load('glasses'),
      products: await load('products'),
    };
  });
}

export async function uploadPrintCatalogImage(file: Express.Multer.File) {
  return storePrintCatalogImage(file);
}

export async function savePrintCatalogOption(
  currentActor: SqlActor,
  editing: boolean,
  rawKind: string,
  paramId: string | undefined,
  body: Record<string, any>,
) {
  const kind = parseKind(rawKind);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 160)
    throw new SqlProblem(400, 'Vui lòng nhập tên lựa chọn hợp lệ.');
  const price = integer(
    body[kind === 'products' ? 'basePrice' : 'extraPrice'] ??
      body.extraPrice ??
      body.basePrice ??
      0,
    'Giá',
    0,
    100_000_000,
  );
  const displayOrder = integer(body.displayOrder ?? 0, 'Thứ tự hiển thị', 0, 10000);
  const active = body.active !== false;
  const imageUrl = safeImageUrl(body.imageUrl);

  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const table = TABLES[kind];
    const id = editing ? await unit.resolve(table, paramId!, [COLLECTIONS[kind]]) : null;
    if (id) {
      const old = await unit.one(
        `SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL FOR UPDATE`,
        [id],
      );
      if (!old) throw new SqlProblem(404, 'Không tìm thấy mục danh mục in.');
    }
    const now = new Date();
    const row: Record<string, unknown> = {
      name,
      image_url: imageUrl,
      active,
      display_order: displayOrder,
      updated_at: now,
    };
    if (kind === 'products') {
      row.description =
        typeof body.description === 'string' ? body.description.trim().slice(0, 1000) : '';
      row.base_price = price;
      row.default_material_id = body.defaultMaterial
        ? await unit.resolve('print_materials', entityId(body.defaultMaterial), ['print_materials'])
        : null;
      row.default_size_id = body.defaultSize
        ? await unit.resolve('print_sizes', entityId(body.defaultSize), ['print_sizes'])
        : null;
      row.default_frame_id = body.defaultFrame
        ? await unit.resolve('print_frames', entityId(body.defaultFrame), ['print_frames'])
        : null;
      row.default_glass_id = body.defaultGlass
        ? await unit.resolve('print_glasses', entityId(body.defaultGlass), ['print_glasses'])
        : null;
    } else {
      row.extra_price = price;
      if (kind === 'sizes') {
        row.width_cm =
          body.widthCm !== undefined && body.widthCm !== null && body.widthCm !== ''
            ? Number(body.widthCm)
            : null;
        row.height_cm =
          body.heightCm !== undefined && body.heightCm !== null && body.heightCm !== ''
            ? Number(body.heightCm)
            : null;
      }
    }
    const target = id || (await unit.insert(table, { ...row, deleted_at: null, created_at: now }));
    if (id) await unit.update(table, 'id', id, row);
    return optionDto(unit, kind, (await unit.one(`SELECT * FROM ${table} WHERE id=?`, [target]))!);
  }, true);
}

export async function deletePrintCatalogOption(
  currentActor: SqlActor,
  rawKind: string,
  paramId: string,
) {
  const kind = parseKind(rawKind);
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const table = TABLES[kind];
    const id = await unit.resolve(table, paramId, [COLLECTIONS[kind]]);
    const old = await unit.one(
      `SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL FOR UPDATE`,
      [id],
    );
    if (!old) throw new SqlProblem(404, 'Không tìm thấy mục danh mục in.');
    await unit.update(table, 'id', id, {
      deleted_at: new Date(),
      active: false,
      updated_at: new Date(),
    });
  }, true);
}
