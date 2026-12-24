import {
  integer,
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { claimCommand, commandKey, digest } from '../../mysql/commands';
import { storeConceptImage } from './packageMedia';
import { readCostumeInput, type CostumeInventoryInput } from '../../utils/costumeInput';
import { lockActor } from '../auth/auth.service';
import {
  conceptDto,
  conceptImage,
  conceptPackageDto,
  conceptsCatalogDto,
  costumeDto,
  costumesDto,
  costumeTypes,
  costumeTypeSavedDto,
  packageDto,
  text,
  vietnamDate,
} from './catalog.dto';
import {
  deleteCostumeById,
  deleteCostumeInventory,
  deleteCostumeTypeById,
  deletePackageById,
  deletePackageCostumeTypes,
  externalCostumeTypeId,
  findActiveCostumeReservations,
  findAllCostumes,
  findAllPackages,
  findConceptById,
  findConceptByIdForUpdate,
  findConceptDetailLegacyAlias,
  findConceptsCatalogRows,
  findCostumeById,
  findCostumeByIdForUpdate,
  findCostumeReservationUsage,
  findCostumeScheduleUsage,
  findCostumeTypeExists,
  findGoodCostumeInventory,
  findLegacyScheduleCostumeConflict,
  findPackageById,
  findPackageByIdForUpdate,
  findPackageScheduleUsage,
  findPackageYearbookOrderUsage,
  insertConcept,
  insertCostume,
  insertCostumeType,
  insertPackage,
  replaceConceptCostumeTypes,
  replaceCostumeInventory,
  replacePackageCostumeTypes,
  resolveConceptId,
  resolveCostumeId,
  resolveCostumeTypeId,
  resolvePackageId,
  updateConceptById,
  updateCostumeById,
  updateCostumeTypeById,
  updatePackageById,
} from './catalog.repository';

export interface PrintGiftConfig {
  enabled: boolean;
  quantity: number;
  sizeId?: string;
  sizeName?: string;
  materialId?: string;
  materialName?: string;
  includeFrame: boolean;
  includeGlass: boolean;
  allowCustomConfig: boolean;
  extraPrintPrice: number;
  validDays?: number | null;
}

/** Tạo cấu hình mặc định cho quyền lợi ảnh in được tặng. */
const defaultPrintGift = (): PrintGiftConfig => ({
  enabled: false,
  quantity: 0,
  includeFrame: false,
  includeGlass: false,
  allowCustomConfig: false,
  extraPrintPrice: 0,
  validDays: null,
});

/** Trích xuất và giới hạn độ dài chuỗi văn bản tùy chọn cho cấu hình ảnh in tặng. */
const giftTextField = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/** Validate và parse payload cấu hình quyền lợi ảnh in tặng (ném 400 nếu sai kiểu hoặc vượt giới hạn). */
export function parsePrintGift(raw: unknown): PrintGiftConfig | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new SqlProblem(400, 'Cấu hình ảnh in được tặng không hợp lệ.');
  }
  const input = raw as Record<string, unknown>;
  if (input.enabled !== true) {
    return defaultPrintGift();
  }
  const quantity = Number(input.quantity ?? 0);
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 500) {
    throw new SqlProblem(400, 'Số lượng ảnh in được tặng phải là số nguyên từ 1 đến 500.');
  }
  const extraPrintPrice = Number(input.extraPrintPrice ?? 0);
  if (
    !Number.isSafeInteger(extraPrintPrice) ||
    extraPrintPrice < 0 ||
    extraPrintPrice > 100_000_000
  ) {
    throw new SqlProblem(400, 'Phí ảnh in thêm phải là số nguyên không âm.');
  }
  let validDays: number | null = null;
  if (input.validDays !== undefined && input.validDays !== null && input.validDays !== '') {
    const parsedDays = Number(input.validDays);
    if (!Number.isSafeInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
      throw new SqlProblem(400, 'Thời hạn sử dụng quyền lợi ảnh in phải từ 1 đến 3650 ngày.');
    }
    validDays = parsedDays;
  }
  return {
    enabled: true,
    quantity,
    sizeId: giftTextField(input.sizeId, 80),
    sizeName: giftTextField(input.sizeName, 120),
    materialId: giftTextField(input.materialId, 80),
    materialName: giftTextField(input.materialName, 120),
    includeFrame: input.includeFrame === true,
    includeGlass: input.includeGlass === true,
    allowCustomConfig: input.allowCustomConfig === true,
    extraPrintPrice,
    validDays,
  };
}

/** Tải gói dịch vụ concept theo ID, chặn mã legacy concept_details không còn là bản hiện hành (ném 404/409). */
export async function loadConceptPackage(unit: SqlUnit, value: unknown, active = true) {
  const id = await resolveConceptId(unit, value, ['concept_details', 'concepts']);
  const row = await findConceptById(unit, id, active);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy gói.');
  if (active && typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)) {
    const alias = await findConceptDetailLegacyAlias(unit, id, value, '');
    if (alias && !(await findConceptDetailLegacyAlias(unit, id, value, 'catalog_current')))
      throw new SqlProblem(
        409,
        'Gói đã thay đổi. Vui lòng chọn lại dịch vụ và xác nhận giá hiện tại.',
      );
  }
  return { row, pkg: await conceptPackageDto(unit, row) };
}

/** Đảm bảo tồn kho condition='good' mới không thấp hơn peak hold đang giữ hoặc tồn kho cũ khi còn lịch chưa đối soát (ném 409). */
async function protectInventory(unit: SqlUnit, id: string, next: CostumeInventoryInput[]) {
  const today = vietnamDate(new Date());
  const reservations = await findActiveCostumeReservations(unit, id, today);
  const inventory = await findGoodCostumeInventory(unit, id);
  const legacy = await findLegacyScheduleCostumeConflict(unit, id, today);
  const quantity = (size: string) =>
    next
      .filter((i) => i.size === size && i.condition === 'good')
      .reduce((n, i) => n + i.quantity, 0);
  for (const item of inventory)
    if (legacy && quantity(item.size) < item.quantity)
      throw new SqlProblem(409, 'Lịch cũ chưa đối soát kích cỡ; chỉ có thể bổ sung tồn kho.');
  const events = new Map<string, Map<string, number>>();
  for (const hold of reservations) {
    const size = events.get(hold.size) || new Map<string, number>();
    events.set(hold.size, size);
    const end = new Date(String(hold.return_date) + 'T00:00:00Z');
    end.setUTCDate(end.getUTCDate() + 1);
    const receive = String(hold.receive_date),
      returned = end.toISOString().slice(0, 10);
    size.set(receive, (size.get(receive) || 0) + hold.quantity);
    size.set(returned, (size.get(returned) || 0) - hold.quantity);
  }
  for (const [size, days] of events) {
    let used = 0,
      peak = 0;
    for (const day of [...days.keys()].sort()) {
      used += days.get(day)!;
      peak = Math.max(peak, used);
    }
    if (quantity(size) < peak)
      throw new SqlProblem(409, `Tồn kho size ${size} đang được giữ; không thể giảm dưới ${peak}.`);
  }
}

/** Validate các trường nội dung chi tiết (introduction, studioSupport, delivery, decor, showcase, printGift) và gộp vào content. */
function validateConceptContent(body: Record<string, any>, content: Record<string, any>) {
  if (body.introduction !== undefined) content.introduction = text(body.introduction, 1000, false);
  if (body.studioSupport !== undefined) {
    if (!Array.isArray(body.studioSupport) || body.studioSupport.length > 4)
      throw new SqlProblem(400, 'Tối đa bốn nội dung studio đồng hành.');
    content.studioSupport = body.studioSupport.map((item: any) => ({
      title: text(item?.title, 120),
      description: text(item?.description, 500),
    }));
  }
  for (const [field, keys] of [
    ['delivery', ['timeline', 'format', 'originals']],
    ['decor', ['backdrop', 'props', 'layout', 'included']],
  ] as const) {
    if (body[field] !== undefined) {
      if (!body[field] || typeof body[field] !== 'object' || Array.isArray(body[field]))
        throw new SqlProblem(400, 'Thông tin dịch vụ không hợp lệ.');
      content[field] = Object.fromEntries(
        keys.map((key) => [key, text(body[field][key], 1000, false)]),
      );
    }
  }
  if (body.showcase !== undefined) {
    const item = body.showcase;
    if (!item || typeof item !== 'object' || !Array.isArray(item.images) || item.images.length > 6)
      throw new SqlProblem(400, 'Bộ ảnh giới thiệu tối đa sáu ảnh.');
    content.showcase = {
      title: text(item.title, 120, false),
      description: text(item.description, 1000, false),
      images: item.images.map((image: any) => ({
        url: conceptImage(image?.url),
        caption: text(image?.caption, 200, false),
      })),
    };
  }
  if (body.printGift !== undefined) {
    content.printGift = parsePrintGift(body.printGift);
  }
  return content;
}

function contentsMinPeople(content: Record<string, any>) {
  return Number.isSafeInteger(Number(content.minPeople)) ? Number(content.minPeople) : 1;
}

/** Lấy danh sách tất cả loại trang phục. */
export async function listCostumeTypes() {
  return readSql(costumeTypes);
}

/** Tạo mới hoặc cập nhật loại trang phục trong transaction (chỉ role 1, ném 404 nếu không tìm thấy khi sửa). */
export async function saveCostumeType(
  currentActor: SqlActor,
  editing: boolean,
  paramId: string | undefined,
  body: Record<string, any>,
) {
  const name = text(body.name, 255),
    description = text(body.description, 2000, false);
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = editing
      ? await resolveCostumeTypeId(unit, paramId!)
      : await insertCostumeType(unit, {
          name,
          description,
          created_at: new Date(),
          updated_at: new Date(),
        });
    if (
      editing &&
      !(await updateCostumeTypeById(unit, id, {
        name,
        description,
        updated_at: new Date(),
      }))
    )
      throw new SqlProblem(404, 'Not found');
    return costumeTypeSavedDto(await externalCostumeTypeId(unit, id), name, description);
  });
}

/** Xóa loại trang phục theo ID trong transaction (chỉ role 1). */
export async function deleteCostumeType(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await resolveCostumeTypeId(unit, paramId);
    await deleteCostumeTypeById(unit, id);
  }, true);
}

/** Lấy danh sách tất cả trang phục kèm tồn kho. */
export async function listCostumes() {
  return readSql(async (unit) => costumesDto(unit, await findAllCostumes(unit)));
}

/** Tạo mới hoặc cập nhật trang phục và tồn kho trong transaction (chỉ role 1, chặn đổi loại khi đang dùng và chặn giảm tồn dưới mức đang giữ). */
export async function saveCostume(
  currentActor: SqlActor,
  editing: boolean,
  paramId: string | undefined,
  body: Record<string, any>,
) {
  const parsed = readCostumeInput(body, editing, (value) =>
    /^(?:[a-f0-9]{24}|[1-9]\d{0,19})$/i.test(value),
  );
  if (!parsed.ok) throw new SqlProblem(400, parsed.error);
  const value = parsed.value;
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = editing ? await resolveCostumeId(unit, paramId!) : null;
    const old = id ? await findCostumeByIdForUpdate(unit, id) : null;
    if (editing && !old) throw new SqlProblem(404, 'Not found');
    const type =
      value.type === undefined
        ? undefined
        : value.type === null
          ? null
          : await resolveCostumeTypeId(unit, value.type);
    if (type && !(await findCostumeTypeExists(unit, type)))
      throw new SqlProblem(400, 'Loại trang phục không tồn tại.');
    if (old && type !== undefined && String(type) !== String(old.costume_type_id)) {
      const linked = await findCostumeReservationUsage(unit, id!),
        scheduled = await findCostumeScheduleUsage(unit, id!);
      if (linked || scheduled)
        throw new SqlProblem(409, 'Trang phục đang được sử dụng; không thể đổi loại.');
    }
    if (old && value.inventory) await protectInventory(unit, id!, value.inventory);
    const row = {
      name: value.name,
      description: value.description,
      gender: value.gender,
      costume_type_id: type,
      item_kind: value.itemKind,
      is_rental_item: value.isRentalItem,
      rental_price: value.rentalPrice,
      rental_daily_price: value.rentalDailyPrice,
      rental_security_deposit: value.rentalSecurityDeposit,
      compensation_price: value.compensationPrice,
      updated_at: new Date(),
    };
    const saved =
      id ||
      (await insertCostume(unit, {
        ...row,
        item_kind: row.item_kind ?? 'clothing',
        gender: row.gender ?? 'unisex',
        is_rental_item: row.is_rental_item ?? false,
        rental_price: row.rental_price ?? 0,
        created_at: new Date(),
      }));
    if (id) await updateCostumeById(unit, id, row);
    if (value.inventory) await replaceCostumeInventory(unit, saved, value.inventory);
    return costumeDto(unit, (await findCostumeById(unit, saved))!);
  }, true);
}

/** Xóa trang phục và tồn kho nếu chưa phát sinh giữ chỗ trong costume_reservations (chỉ role 1, ném 409/404). */
export async function deleteCostume(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await resolveCostumeId(unit, paramId);
    if (await findCostumeReservationUsage(unit, id))
      throw new SqlProblem(409, 'Trang phục đã có lịch sử sử dụng; không thể xóa.');
    await deleteCostumeInventory(unit, id);
    if (!(await deleteCostumeById(unit, id))) throw new SqlProblem(404, 'Not found');
  }, true);
}

/** Lấy danh sách tất cả gói chụp kỷ yếu. */
export async function listPackages() {
  return readSql(async (unit) =>
    Promise.all((await findAllPackages(unit)).map((row) => packageDto(unit, row, false))),
  );
}

/** Lấy thông tin chi tiết một gói chụp kỷ yếu theo ID (ném 404 nếu không tìm thấy). */
export async function getPackageById(paramId: string) {
  return readSql(async (unit) => {
    const id = await resolvePackageId(unit, paramId),
      row = await findPackageById(unit, id);
    if (!row) throw new SqlProblem(404, 'Not found');
    return packageDto(unit, row);
  });
}

/** Tạo mới hoặc cập nhật gói chụp kỷ yếu và danh sách loại trang phục đi kèm trong transaction (chỉ role 1). */
export async function savePackage(
  currentActor: SqlActor,
  editing: boolean,
  paramId: string | undefined,
  rawBody: Record<string, any>,
) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = editing ? await resolvePackageId(unit, paramId!) : null;
    const old = id ? await findPackageByIdForUpdate(unit, id) : null;
    if (editing && !old) throw new SqlProblem(404, 'Not found');
    const prior = old ? await packageDto(unit, old, false) : {};
    const body: Record<string, any> = { ...prior, ...rawBody };
    const name = text(body.name, 255),
      price = integer(body.pricePerMember, 'Giá gói', 0),
      deposit = integer(body.depositPercent ?? 30, 'Phần trăm cọc', 1, 100),
      hours = integer(body.depositHoldHours ?? 24, 'Thời gian giữ', 1, 168);
    if (
      body.duration !== undefined &&
      body.duration !== null &&
      !['full_day', 'half_day', 'two_thirds_day'].includes(body.duration)
    )
      throw new SqlProblem(400, 'Thời lượng gói không hợp lệ.');
    if (body.editingScope !== undefined && !['full', 'partial'].includes(body.editingScope))
      throw new SqlProblem(400, 'Phạm vi chỉnh ảnh không hợp lệ.');
    const row = {
      name,
      price_per_member: price,
      deposit_percent: deposit,
      deposit_hold_hours: hours,
      duration: body.duration ?? null,
      crew_ratio:
        body.crewRatio === undefined || body.crewRatio === null
          ? null
          : text(body.crewRatio, 255, false),
      editing_scope: body.editingScope,
      delivery_days:
        body.deliveryDays === undefined || body.deliveryDays === null
          ? null
          : integer(body.deliveryDays, 'Ngày bàn giao', 0, 365),
      students_per_crew:
        body.studentsPerCrew === undefined || body.studentsPerCrew === null
          ? null
          : integer(body.studentsPerCrew, 'Số học sinh/ekip', 1, 1000),
      description:
        body.description === undefined || body.description === null
          ? null
          : text(body.description, 4000, false),
      is_popular: body.isPopular === undefined ? undefined : body.isPopular === true,
      ...(rawBody.printGift !== undefined
        ? {
            print_gift: rawBody.printGift === null ? null : json(parsePrintGift(rawBody.printGift)),
          }
        : {}),
      updated_at: new Date(),
    };
    const target = id || (await insertPackage(unit, { ...row, created_at: new Date() }));
    if (id) await updatePackageById(unit, id, row);
    if (rawBody.costumes !== undefined) {
      if (!Array.isArray(rawBody.costumes) || rawBody.costumes.length > 100)
        throw new SqlProblem(400, 'Loại trang phục không hợp lệ.');
      await replacePackageCostumeTypes(unit, target, rawBody.costumes);
    }
    return packageDto(unit, (await findPackageById(unit, target))!);
  }, true);
}

/** Xóa gói chụp kỷ yếu nếu chưa gắn với yearbook_orders hoặc schedules (chỉ role 1, ném 409 nếu đang dùng). */
export async function deletePackage(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await resolvePackageId(unit, paramId);
    if (
      (await findPackageYearbookOrderUsage(unit, id)) ||
      (await findPackageScheduleUsage(unit, id))
    )
      throw new SqlProblem(409, 'Gói đã có đơn hoặc lịch chụp; không thể xóa.');
    await deletePackageCostumeTypes(unit, id);
    await deletePackageById(unit, id);
  }, true);
}

/** Lấy toàn bộ danh mục concept và gói dịch vụ concept. */
export async function listConceptsCatalog(manage: boolean) {
  return readSql(async (unit) =>
    conceptsCatalogDto(unit, await findConceptsCatalogRows(unit, manage), manage),
  );
}

/** Tạo mới hoặc cập nhật concept/gói dịch vụ concept (kind='concept'|'package') với idempotency và optimistic locking theo version. */
export async function saveConceptCatalogItem(
  currentActor: SqlActor,
  kind: string,
  body: Record<string, any>,
  idempotencyHeader: string | undefined,
) {
  if (kind === 'settings')
    throw new SqlProblem(410, 'Studio đang dùng bộ quy tắc mặc định; không hỗ trợ chỉnh cấu hình.');
  if (kind === 'profile')
    throw new SqlProblem(410, 'Hồ sơ do thợ gửi và quản trị duyệt tại Quản lý thợ.');
  if (!['concept', 'package'].includes(kind)) throw new SqlProblem(404, 'Không có danh mục này.');
  const key = commandKey(idempotencyHeader);
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    if (
      !(await claimCommand(unit, {
        scope: 'catalog',
        dedupeKey: `${currentActor._id}:${key}`,
        fingerprint: digest({ kind, body }),
        actorId: currentActor.sqlId,
        action: kind,
      }))
    )
      return;
    const id = body.id
      ? await resolveConceptId(unit, body.id, ['concepts', 'concept_details'])
      : body.concept
        ? await resolveConceptId(unit, body.concept, ['concepts'])
        : null;
    const old = id ? await findConceptByIdForUpdate(unit, id) : null;
    if (id && !old) throw new SqlProblem(404, 'Không tìm thấy concept.');
    if (old && (body.expectedVersion ?? body.version) !== old.version)
      throw new SqlProblem(409, 'Concept đã thay đổi.');
    const previous = old ? await conceptDto(unit, old) : {};
    const merged: Record<string, any> = { ...previous, ...body };
    const content = validateConceptContent(
      body,
      old ? readJson<Record<string, any>>(old.content, {}) : {},
    );
    const maxPeople = integer(merged.maxPeople, 'Số người tối đa', 1, 100);
    const requestedMin = body.minPeople !== undefined
      ? integer(body.minPeople, 'Số người tối thiểu', 1, maxPeople)
      : integer(contentsMinPeople(content), 'Số người tối thiểu', 1, maxPeople);
    const coupleName = String(merged.name || '').normalize('NFKC').toLowerCase();
    const isCouple = coupleName.includes('cặp đôi') || coupleName.includes('doi');
    const minPeople = isCouple ? 2 : requestedMin;
    if (isCouple && maxPeople !== 2)
      throw new SqlProblem(400, 'Gói Cặp đôi phải có số người tối đa là 2.');
    content.minPeople = minPeople;
    if (kind === 'package' && body.name !== undefined) content.serviceName = text(body.name, 120);
    const row: Record<string, unknown> = {
      name: kind === 'package' && old ? old.name : text(merged.name, 120),
      price: integer(merged.price, 'Giá concept', 1000, 100000000),
      duration_minutes: integer(merged.durationMinutes, 'Thời lượng', 30, 600),
      max_people: maxPeople,
      retouch_quota: integer(merged.retouchQuota, 'Ảnh chỉnh sửa', 1, 500),
      extra_photo_price: integer(merged.extraPhotoPrice, 'Giá ảnh thêm', 1, 100000000),
      costume_count: integer(merged.costumeCount ?? 0, 'Số trang phục', 0, 100),
      active: merged.active === true,
      version: (old?.version || 0) + 1,
      content: json(content),
      updated_at: new Date(),
    };
    for (const [input, column, max] of [
      ['description', 'description', 4000],
      ['story', 'story', 6000],
      ['styleSummary', 'style_summary', 300],
      ['audience', 'audience', 1000],
      ['setting', 'setting', 1000],
      ['wardrobeGuidance', 'wardrobe_guidance', 1000],
      ['preparation', 'preparation', 2000],
    ] as const)
      if (body[input] !== undefined || !old) row[column] = text(body[input] ?? '', max, false);
    if (body.coverUrl !== undefined)
      row.cover_url = body.coverUrl ? conceptImage(body.coverUrl) : null;
    if (body.imageUrl !== undefined)
      row.service_image_url = body.imageUrl ? conceptImage(body.imageUrl) : null;
    if (body.gallery !== undefined) {
      if (!Array.isArray(body.gallery) || body.gallery.length > 24)
        throw new SqlProblem(400, 'Bộ ảnh tham khảo tối đa 24 ảnh.');
      row.gallery = json(
        body.gallery.map((image: any) => ({
          url: conceptImage(image?.url),
          caption: text(image?.caption, 200, false),
        })),
      );
    }
    if (body.deleted === true) {
      row.deleted_at = new Date();
      row.active = false;
    }
    const target = id || (await insertConcept(unit, { ...row, created_at: new Date() }));
    if (id) await updateConceptById(unit, id, row);
    if (body.costumeTypes !== undefined) {
      if (!Array.isArray(body.costumeTypes) || body.costumeTypes.length > 100)
        throw new SqlProblem(400, 'Loại trang phục không hợp lệ.');
      await replaceConceptCostumeTypes(unit, target, body.costumeTypes);
    }
  }, true);
}

/** Lưu ảnh concept tải từ máy và trả về đường dẫn công khai (ném 400 nếu ảnh không hợp lệ). */
export async function uploadConceptImage(file: Express.Multer.File, origin: string) {
  let id: string;
  try {
    id = await storeConceptImage(file.buffer);
  } catch (error) {
    throw new SqlProblem(400, error instanceof Error ? error.message : 'Ảnh không hợp lệ.');
  }
  return `${origin}/api/media/concepts/${id}`;
}
