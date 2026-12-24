import { integer, readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import {
  externalConceptId,
  externalCostumeTypeId,
  externalPackageId,
  findAllCostumeTypes,
  findCanonicalConceptDetailSourceId,
  findConceptCostumeTypeIds,
  findCostumeInventoryByCostumeIds,
  findCostumeTypesByIds,
  findPackageCostumeTypes,
  getCostumeAliases,
  getCostumeTypeAliases,
} from './catalog.repository';

export const CONCEPT_SETTINGS = Object.freeze({
  openMinutes: 540,
  closeMinutes: 1140,
  stepMinutes: 30,
  bufferMinutes: 60,
  horizonDays: 90,
  minAdvanceDays: 3,
  closedWeekdays: [] as number[],
  version: 0,
});

/** Validate và trim chuỗi đầu vào theo độ dài tối đa (ném 400 nếu vượt quá hoặc rỗng khi required). */
export function text(value: unknown, max: number, required = true): string {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim()))
    throw new SqlProblem(
      400,
      `Nội dung ${required ? 'bắt buộc và ' : ''}không được vượt quá ${max} ký tự.`,
    );
  return value.trim();
}

/** Kiểm tra URL ảnh concept (/images/concepts/*.webp, HTTPS không kèm credentials, hoặc ảnh tải lên local ngoài production; ném 400 nếu sai). */
export function conceptImage(value: unknown): string {
  if (typeof value === 'string' && /^\/images\/concepts\/[a-z0-9][a-z0-9-]*\.webp$/.test(value))
    return value;
  const raw = text(value, 1000);
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
    // Ảnh tải lên khi chạy local (http://localhost) chỉ được chấp nhận ngoài production.
    if (
      process.env.NODE_ENV !== 'production' &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      !url.username &&
      !url.password &&
      /^\/api\/media\/concepts\/[a-f0-9-]{36}\.webp$/.test(url.pathname)
    )
      return url.href;
  } catch {}
  throw new SqlProblem(400, 'Dùng đường dẫn HTTPS hợp lệ.');
}

/** Chuyển đổi mốc thời gian sang chuỗi ngày YYYY-MM-DD theo múi giờ Việt Nam. */
export const vietnamDate = (value: Date | string | number) =>
  new Date(+new Date(value) + 7 * 3600000).toISOString().slice(0, 10);

/** Validate thời gian chụp concept (kèm múi giờ, trước 3–90 ngày, khung 09:00–19:00, bước 30 phút) và tính { start, end, cfg }. */
export function conceptRange(
  pkg: { durationMinutes: number },
  value: unknown,
  now = new Date(),
  newDate = true,
) {
  if (typeof value !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value))
    throw new SqlProblem(400, 'Ngày giờ cần kèm múi giờ.');
  const start = new Date(value),
    end = new Date(+start + pkg.durationMinutes * 60000);
  if (!Number.isFinite(+start)) throw new SqlProblem(400, 'Ngày giờ không hợp lệ.');
  const shifted = new Date(+start + 7 * 3600000),
    minutes = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
  const minDay = new Date(vietnamDate(now) + 'T00:00:00Z');
  minDay.setUTCDate(minDay.getUTCDate() + 3);
  if (
    (newDate && vietnamDate(start) < minDay.toISOString().slice(0, 10)) ||
    +start <= +now ||
    +start > +now + 90 * 86400000 ||
    minutes < 540 ||
    minutes + pkg.durationMinutes > 1140 ||
    (minutes - 540) % 30 ||
    shifted.getUTCSeconds() ||
    shifted.getUTCMilliseconds()
  )
    throw new SqlProblem(
      400,
      'Chọn lịch trước tối thiểu 3 ngày, trong giờ 09:00–19:00 và lịch được đặt.',
    );
  return { start, end, cfg: CONCEPT_SETTINGS };
}

/** Tạo DTO phản hồi sau khi lưu loại trang phục. */
export function costumeTypeSavedDto(_id: string, name: string, description: string) {
  return { _id, name, description };
}

/** Lấy và chuyển đổi toàn bộ loại trang phục sang danh sách DTO. */
export async function costumeTypes(unit: SqlUnit) {
  return Promise.all(
    (await findAllCostumeTypes(unit)).map(async (row) => ({
      _id: await externalCostumeTypeId(unit, row.id),
      name: row.name,
      description: row.description || '',
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
  );
}

/** Chuyển đổi một bản ghi trang phục sang DTO. */
export async function costumeDto(unit: SqlUnit, row: Record<string, any>) {
  return (await costumesDto(unit, [row]))[0];
}

/** Chuyển đổi danh sách bản ghi trang phục kèm loại và tồn kho sang DTO. */
export async function costumesDto(unit: SqlUnit, rows: Record<string, any>[]) {
  if (!rows.length) return [];
  const ids = rows.map((row) => String(row.id)),
    typeIds = [
      ...new Set(
        rows.filter((row) => row.costume_type_id).map((row) => String(row.costume_type_id)),
      ),
    ];
  const types = await findCostumeTypesByIds(unit, typeIds);
  const aliases = await getCostumeAliases(unit, ids),
    typeAliases = await getCostumeTypeAliases(unit, typeIds);
  const inventory = await findCostumeInventoryByCostumeIds(unit, ids);
  return rows.map((row) => {
    const type = types.find((type) => String(type.id) === String(row.costume_type_id));
    return {
      _id: aliases.get(String(row.id))!,
      name: row.name,
      description: row.description || '',
      gender: row.gender,
      itemKind: row.item_kind,
      isRentalItem: !!row.is_rental_item,
      rentalPrice: integer(row.rental_price),
      rentalDailyPrice: row.rental_daily_price === null ? null : integer(row.rental_daily_price),
      rentalSecurityDeposit:
        row.rental_security_deposit === null ? null : integer(row.rental_security_deposit),
      compensationPrice:
        row.compensation_price === null || row.compensation_price === undefined
          ? null
          : integer(row.compensation_price),
      type: type ? { _id: typeAliases.get(String(type.id))!, name: type.name } : null,
      inventory: inventory
        .filter((value) => String(value.costume_id) === String(row.id))
        .map(({ size, condition, quantity }) => ({ size, condition, quantity: integer(quantity) })),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

/** Chuyển đổi bản ghi gói chụp kỷ yếu sang DTO. */
export async function packageDto(unit: SqlUnit, row: Record<string, any>, details = true) {
  const types = await findPackageCostumeTypes(unit, row.id);
  return {
    _id: await externalPackageId(unit, row.id),
    name: row.name,
    pricePerMember: integer(row.price_per_member),
    depositPercent: row.deposit_percent,
    depositHoldHours: row.deposit_hold_hours,
    duration: row.duration || undefined,
    crewRatio: row.crew_ratio || undefined,
    editingScope: row.editing_scope || undefined,
    deliveryDays: row.delivery_days ?? undefined,
    studentsPerCrew: row.students_per_crew ?? undefined,
    description: row.description || '',
    isPopular: !!row.is_popular,
    costumes: await Promise.all(
      types.map(async (type) => ({
        _id: await externalCostumeTypeId(unit, type.id),
        name: type.name,
        description: type.description || '',
      })),
    ),
    detailsVersion: row.details_version,
    printGift: readJson(row.print_gift, undefined),
    ...(details ? { details: readJson(row.details, undefined) } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Chuyển đổi bản ghi concept sang DTO. */
export async function conceptDto(unit: SqlUnit, row: Record<string, any>) {
  const types = await findConceptCostumeTypeIds(unit, row.id);
  const contents = readJson<Record<string, any>>(row.content, {});
  return {
    _id: await externalConceptId(unit, row.id),
    name: row.name,
    description: row.description || '',
    coverUrl: row.cover_url || '',
    story: row.story || '',
    styleSummary: row.style_summary || '',
    audience: row.audience || '',
    setting: row.setting || '',
    wardrobeGuidance: row.wardrobe_guidance || '',
    preparation: row.preparation || '',
    gallery: readJson(row.gallery, []),
    active: !!row.active,
    version: row.version,
    price: integer(row.price),
    durationMinutes: row.duration_minutes,
    minPeople: Number(contents.minPeople) >= 1 ? Number(contents.minPeople) : 1,
    maxPeople: row.max_people,
    retouchQuota: row.retouch_quota,
    extraPhotoPrice: integer(row.extra_photo_price),
    costumeCount: row.costume_count,
    costumeTypes: await Promise.all(
      types.map((type) => externalCostumeTypeId(unit, type.costume_type_id)),
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Chuyển đổi bản ghi gói dịch vụ concept sang DTO. */
export async function conceptPackageDto(unit: SqlUnit, row: Record<string, any>) {
  const contents = readJson<Record<string, any>>(row.content, {}),
    types = await findConceptCostumeTypeIds(unit, row.id);
  const canonical = await findCanonicalConceptDetailSourceId(unit, row.id);
  return {
    ...contents,
    _id: canonical?.source_id || String(row.id),
    concept: await externalConceptId(unit, row.id),
    name: contents.serviceName || row.name,
    imageUrl: row.service_image_url || '',
    price: integer(row.price),
    durationMinutes: row.duration_minutes,
    minPeople: Number(contents.minPeople) >= 1 ? Number(contents.minPeople) : 1,
    maxPeople: row.max_people,
    retouchQuota: row.retouch_quota,
    extraPhotoPrice: integer(row.extra_photo_price),
    costumeCount: row.costume_count,
    costumeTypes: await Promise.all(
      types.map((type) => externalCostumeTypeId(unit, type.costume_type_id)),
    ),
    active: !!row.active,
    version: row.version,
  };
}

/** Tổng hợp DTO danh mục concept, gói dịch vụ và cấu hình liên quan. */
export async function conceptsCatalogDto(
  unit: SqlUnit,
  rows: Record<string, any>[],
  manage: boolean,
) {
  return {
    concepts: await Promise.all(rows.map((row) => conceptDto(unit, row))),
    packages: await Promise.all(rows.map((row) => conceptPackageDto(unit, row))),
    settings: CONCEPT_SETTINGS,
    ...(manage
      ? {
          costumeTypes: await costumeTypes(unit),
          capabilities: { conceptServicesInline: true },
        }
      : {}),
  };
}
