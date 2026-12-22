import { entityId, integer, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import type { PrintCatalogLookup } from './printPricing';
import { storePrintCatalogImage } from './printStorage';
import { optionDto } from './printCatalog.dto';
import {
  countPrintCatalogOptions,
  findPrintCatalogRowById,
  findPrintCatalogRowForUpdate,
  insertPrintCatalogOption,
  listPrintCatalogRows,
  loadSqlPrintCatalogLookupRows,
  resolvePrintCatalogId,
  TABLES,
  updatePrintCatalogOption,
  type PrintCatalogKind,
} from './printCatalog.repository';

export { optionDto, type PrintCatalogKind };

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

/** Validate loại danh mục in từ tham số; ném lỗi 404 nếu không thuộc danh mục hợp lệ. */
function parseKind(raw: string): PrintCatalogKind {
  if (!(raw in TABLES)) throw new SqlProblem(404, 'Không có danh mục sản phẩm in này.');
  return raw as PrintCatalogKind;
}

/** Validate và cắt tối đa 500 ký tự cho URL ảnh minh họa (chỉ nhận ảnh upload nội bộ hoặc HTTPS). */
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

/** Khởi tạo dữ liệu mặc định cho các bảng danh mục in nếu còn trống. */
export async function ensureSqlPrintCatalog(unit: SqlUnit) {
  const now = new Date();
  for (const kind of ['materials', 'sizes', 'frames', 'glasses'] as const) {
    const count = await countPrintCatalogOptions(unit, kind);
    if (!count) {
      for (const row of DEFAULT_PRINT_CATALOG[kind] as readonly Record<string, any>[]) {
        await insertPrintCatalogOption(unit, kind, {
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

/** Tải dữ liệu tra cứu danh mục in phục vụ tính báo giá. */
export async function loadSqlPrintCatalogLookup(unit: SqlUnit): Promise<PrintCatalogLookup> {
  return loadSqlPrintCatalogLookupRows(unit);
}

/** Khởi tạo dữ liệu mặc định nếu trống và trả về toàn bộ danh mục in (chỉ Admin xem được mục đã tắt). */
export async function getPrintCatalog(currentActor: SqlActor, includeInactiveRequested: boolean) {
  const includeInactive = currentActor.roles.some((r) => r === 1) && includeInactiveRequested;
  return transaction(async (unit) => {
    await ensureSqlPrintCatalog(unit);
    const load = async (kind: PrintCatalogKind) => {
      const rows = await listPrintCatalogRows(unit, kind, includeInactive);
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

/** Lưu tệp ảnh minh họa danh mục in và trả về đường dẫn truy cập. */
export async function uploadPrintCatalogImage(file: Express.Multer.File) {
  return storePrintCatalogImage(file);
}

/** Tạo mới hoặc cập nhật một tùy chọn trong danh mục sản phẩm in. */
export async function savePrintCatalogOption(
  currentActor: SqlActor,
  editing: boolean,
  rawKind: string,
  paramId: string | undefined,
  body: Record<string, any>,
) {
  const kind = parseKind(rawKind);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 160) throw new SqlProblem(400, 'Vui lòng nhập tên lựa chọn hợp lệ.');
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
    const id = editing ? await resolvePrintCatalogId(unit, kind, paramId!) : null;
    if (id) {
      const old = await findPrintCatalogRowForUpdate(unit, kind, id);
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
        ? await resolvePrintCatalogId(unit, 'materials', entityId(body.defaultMaterial))
        : null;
      row.default_size_id = body.defaultSize
        ? await resolvePrintCatalogId(unit, 'sizes', entityId(body.defaultSize))
        : null;
      row.default_frame_id = body.defaultFrame
        ? await resolvePrintCatalogId(unit, 'frames', entityId(body.defaultFrame))
        : null;
      row.default_glass_id = body.defaultGlass
        ? await resolvePrintCatalogId(unit, 'glasses', entityId(body.defaultGlass))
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
    const target =
      id ||
      (await insertPrintCatalogOption(unit, kind, { ...row, deleted_at: null, created_at: now }));
    if (id) await updatePrintCatalogOption(unit, kind, id, row);
    return optionDto(unit, kind, (await findPrintCatalogRowById(unit, kind, target))!);
  }, true);
}

/** Xóa mềm một tùy chọn trong danh mục sản phẩm in. */
export async function deletePrintCatalogOption(
  currentActor: SqlActor,
  rawKind: string,
  paramId: string,
) {
  const kind = parseKind(rawKind);
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await resolvePrintCatalogId(unit, kind, paramId);
    const old = await findPrintCatalogRowForUpdate(unit, kind, id);
    if (!old) throw new SqlProblem(404, 'Không tìm thấy mục danh mục in.');
    await updatePrintCatalogOption(unit, kind, id, {
      deleted_at: new Date(),
      active: false,
      updated_at: new Date(),
    });
  }, true);
}
