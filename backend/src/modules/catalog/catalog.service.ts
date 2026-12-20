import {
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { claimCommand, commandKey, digest } from '../../mysql/commands';
import { integer } from '../../mysql/database';
import { readCostumeInput, type CostumeInventoryInput } from '../../utils/costumeInput';
import { lockActor } from '../accounts/accounts.service';
import {
  CONCEPT_SETTINGS,
  conceptDto,
  conceptImage,
  conceptPackageDto,
  costumeDto,
  costumesDto,
  costumeTypes,
  packageDto,
  text,
  vietnamDate,
} from './catalog';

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

const defaultPrintGift = (): PrintGiftConfig => ({
  enabled: false,
  quantity: 0,
  includeFrame: false,
  includeGlass: false,
  allowCustomConfig: false,
  extraPrintPrice: 0,
  validDays: null,
});

const giftTextField = (value: unknown, max: number) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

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

async function protectInventory(unit: SqlUnit, id: string, next: CostumeInventoryInput[]) {
  const reservations = await unit.rows(
    "SELECT size,quantity,receive_date,return_date FROM costume_reservations WHERE costume_id=? AND return_date>=? AND (status IN ('approved','confirmed') OR (status IN ('temporary','held') AND expires_at>UTC_TIMESTAMP(3)))",
    [id, vietnamDate(new Date())],
  );
  const inventory = await unit.rows(
    'SELECT size,quantity FROM costume_inventory WHERE costume_id=? AND `condition`=?',
    [id, 'good'],
  );
  const legacy = await unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_costumes sc ON sc.schedule_id=s.id WHERE sc.costume_id=? AND s.shoot_date>=? AND s.status IN ('pending','confirmed','completed') AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=?) LIMIT 1",
    [id, vietnamDate(new Date()), id],
  );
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

export async function listCostumeTypes() {
  return readSql(costumeTypes);
}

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
      ? await unit.resolve('costume_types', paramId!, ['costumetypes'])
      : await unit.insert('costume_types', {
          name,
          description,
          created_at: new Date(),
          updated_at: new Date(),
        });
    if (
      editing &&
      !(await unit.update('costume_types', 'id', id, {
        name,
        description,
        updated_at: new Date(),
      }))
    )
      throw new SqlProblem(404, 'Not found');
    return { _id: await unit.external('costume_types', id, 'costumetypes'), name, description };
  });
}

export async function deleteCostumeType(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await unit.resolve('costume_types', paramId, ['costumetypes']);
    await unit.execute('DELETE FROM costume_types WHERE id=?', [id]);
  }, true);
}

export async function listCostumes() {
  return readSql(async (unit) =>
    costumesDto(unit, await unit.rows('SELECT * FROM costumes ORDER BY created_at DESC,id DESC')),
  );
}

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
    const id = editing ? await unit.resolve('costumes', paramId!, ['costumes']) : null;
    const old = id ? await unit.one('SELECT * FROM costumes WHERE id=? FOR UPDATE', [id]) : null;
    if (editing && !old) throw new SqlProblem(404, 'Not found');
    const type =
      value.type === undefined
        ? undefined
        : value.type === null
          ? null
          : await unit.resolve('costume_types', value.type, ['costumetypes']);
    if (type && !(await unit.one('SELECT id FROM costume_types WHERE id=?', [type])))
      throw new SqlProblem(400, 'Loại trang phục không tồn tại.');
    if (old && type !== undefined && String(type) !== String(old.costume_type_id)) {
      const linked = await unit.one(
          'SELECT id FROM costume_reservations WHERE costume_id=? LIMIT 1',
          [id],
        ),
        scheduled = await unit.one(
          'SELECT schedule_id FROM schedule_costumes WHERE costume_id=? LIMIT 1',
          [id],
        );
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
      (await unit.insert('costumes', {
        ...row,
        item_kind: row.item_kind ?? 'clothing',
        gender: row.gender ?? 'unisex',
        is_rental_item: row.is_rental_item ?? false,
        rental_price: row.rental_price ?? 0,
        created_at: new Date(),
      }));
    if (id) await unit.update('costumes', 'id', id, row);
    if (value.inventory) {
      await unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [saved]);
      for (const item of value.inventory)
        await unit.insert('costume_inventory', { costume_id: saved, ...item });
    }
    return costumeDto(unit, (await unit.one('SELECT * FROM costumes WHERE id=?', [saved]))!);
  }, true);
}

export async function deleteCostume(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await unit.resolve('costumes', paramId, ['costumes']);
    if (await unit.one('SELECT id FROM costume_reservations WHERE costume_id=? LIMIT 1', [id]))
      throw new SqlProblem(409, 'Trang phục đã có lịch sử sử dụng; không thể xóa.');
    await unit.execute('DELETE FROM costume_inventory WHERE costume_id=?', [id]);
    if (!(await unit.execute('DELETE FROM costumes WHERE id=?', [id])))
      throw new SqlProblem(404, 'Not found');
  }, true);
}

export async function listPackages() {
  return readSql(async (unit) =>
    Promise.all(
      (await unit.rows('SELECT * FROM yearbook_packages ORDER BY name,id')).map((row) =>
        packageDto(unit, row, false),
      ),
    ),
  );
}

export async function getPackageById(paramId: string) {
  return readSql(async (unit) => {
    const id = await unit.resolve('yearbook_packages', paramId, ['packages']),
      row = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
    if (!row) throw new SqlProblem(404, 'Not found');
    return packageDto(unit, row);
  });
}

export async function savePackage(
  currentActor: SqlActor,
  editing: boolean,
  paramId: string | undefined,
  rawBody: Record<string, any>,
) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = editing ? await unit.resolve('yearbook_packages', paramId!, ['packages']) : null;
    const old = id
      ? await unit.one('SELECT * FROM yearbook_packages WHERE id=? FOR UPDATE', [id])
      : null;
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
    const target =
      id || (await unit.insert('yearbook_packages', { ...row, created_at: new Date() }));
    if (id) await unit.update('yearbook_packages', 'id', id, row);
    if (rawBody.costumes !== undefined) {
      if (!Array.isArray(rawBody.costumes) || rawBody.costumes.length > 100)
        throw new SqlProblem(400, 'Loại trang phục không hợp lệ.');
      await unit.execute('DELETE FROM yearbook_package_costume_types WHERE package_id=?', [target]);
      for (const value of [...new Set(rawBody.costumes)]) {
        const type = await unit.resolve('costume_types', value, ['costumetypes']);
        await unit.execute(
          'INSERT INTO yearbook_package_costume_types(package_id,costume_type_id) VALUES (?,?)',
          [target, type],
        );
      }
    }
    return packageDto(
      unit,
      (await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [target]))!,
    );
  }, true);
}

export async function deletePackage(currentActor: SqlActor, paramId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const id = await unit.resolve('yearbook_packages', paramId, ['packages']);
    if (
      (await unit.one('SELECT order_id FROM yearbook_orders WHERE package_id=? LIMIT 1', [id])) ||
      (await unit.one('SELECT id FROM schedules WHERE yearbook_package_id=? LIMIT 1', [id]))
    )
      throw new SqlProblem(409, 'Gói đã có đơn hoặc lịch chụp; không thể xóa.');
    await unit.execute('DELETE FROM yearbook_package_costume_types WHERE package_id=?', [id]);
    await unit.execute('DELETE FROM yearbook_packages WHERE id=?', [id]);
  }, true);
}

export async function listConceptsCatalog(manage: boolean) {
  return readSql(async (unit) => {
    const rows = await unit.rows(
      'SELECT * FROM concepts' +
        (manage ? '' : ' WHERE active=1 AND deleted_at IS NULL') +
        ' ORDER BY name,id',
    );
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
  });
}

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
      ? await unit.resolve('concepts', body.id, ['concepts', 'concept_details'])
      : body.concept
        ? await unit.resolve('concepts', body.concept, ['concepts'])
        : null;
    const old = id ? await unit.one('SELECT * FROM concepts WHERE id=? FOR UPDATE', [id]) : null;
    if (id && !old) throw new SqlProblem(404, 'Không tìm thấy concept.');
    if (old && (body.expectedVersion ?? body.version) !== old.version)
      throw new SqlProblem(409, 'Concept đã thay đổi.');
    const previous = old ? await conceptDto(unit, old) : {};
    const merged: Record<string, any> = { ...previous, ...body };
    const content = validateConceptContent(
      body,
      old ? readJson<Record<string, any>>(old.content, {}) : {},
    );
    if (kind === 'package' && body.name !== undefined) content.serviceName = text(body.name, 120);
    const row: Record<string, unknown> = {
      name: kind === 'package' && old ? old.name : text(merged.name, 120),
      price: integer(merged.price, 'Giá concept', 1000, 100000000),
      duration_minutes: integer(merged.durationMinutes, 'Thời lượng', 30, 600),
      max_people: integer(merged.maxPeople, 'Số người', 1, 100),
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
    const target = id || (await unit.insert('concepts', { ...row, created_at: new Date() }));
    if (id) await unit.update('concepts', 'id', id, row);
    if (body.costumeTypes !== undefined) {
      if (!Array.isArray(body.costumeTypes) || body.costumeTypes.length > 100)
        throw new SqlProblem(400, 'Loại trang phục không hợp lệ.');
      await unit.execute('DELETE FROM concept_costume_types WHERE concept_id=?', [target]);
      for (const item of [...new Set(body.costumeTypes)]) {
        const type = await unit.resolve('costume_types', item, ['costumetypes']);
        await unit.execute(
          'INSERT INTO concept_costume_types(concept_id,costume_type_id) VALUES (?,?)',
          [target, type],
        );
      }
    }
  }, true);
}
