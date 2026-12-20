import { createHash } from 'node:crypto';
import { integer, readSql, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { digest } from '../../mysql/commands';
import { publicFeedbackError, publicStudentError } from '../../utils/publicFormValidation';
import { lockActor } from '../accounts/accounts.service';
import { costumesDto, costumeTypes, packageDto, text } from '../catalog/catalog';
import { photographerFree } from '../conceptOrders/conceptOrderStore';
import { DAY, rentalCatalogStock, rentalPeriod, rentalPolicy } from '../rentals/rentalStore';
import { classRow, studentDto } from '../staff/staffData.service';
import { scheduleDto } from '../staff/staffSchedules.service';
import { normalizeYearbookMember } from '../yearbook/yearbookRoster';

async function classAccess(unit: SqlUnit, id: unknown, token: unknown) {
  const row = await classRow(unit, id);
  if (
    typeof token !== 'string' ||
    !token ||
    (row.access_token_hash !== createHash('sha256').update(token).digest('hex') &&
      row.access_token_hash !== digest(token))
  )
    throw new SqlProblem(404, 'Không tìm thấy form hoặc link không hợp lệ.');
  return row;
}

async function availableCostumes(
  unit: SqlUnit,
  rows: Record<string, any>[],
  start: Date,
  end: Date,
) {
  const dtos = await costumesDto(unit, rows),
    stock = await rentalCatalogStock(
      unit,
      rows.map((row) => String(row.id)),
      start,
      end,
    );
  return rows.map((row, index) => ({
    row,
    dto: dtos[index],
    availableBySize: stock.get(String(row.id)) || {},
  }));
}

export async function getPortfolioStats() {
  return readSql(async (unit) => {
    const row = await unit.one(
      "SELECT COUNT(*) AS classes,COUNT(DISTINCT NULLIF(TRIM(school),'')) AS schools FROM classYearbook",
    );
    return { classes: Number(row!.classes), schools: Number(row!.schools) };
  });
}

export async function listPublicCostumeTypes() {
  return readSql(async (unit) => {
    const types = await costumeTypes(unit),
      used = await unit.rows(
        'SELECT DISTINCT costume_type_id FROM costumes WHERE is_rental_item=1 AND costume_type_id IS NOT NULL',
      );
    const allowed = await Promise.all(
      used.map((row) => unit.external('costume_types', row.costume_type_id, 'costumetypes')),
    );
    return types.filter((type) => allowed.includes(type._id));
  });
}

export async function listPublicCostumes(query: Record<string, any>) {
  const period = rentalPeriod(query.receiveDate, query.returnDate),
    policy = rentalPolicy();
  return readSql(async (unit) => {
    const where = ['is_rental_item=1'],
      args: unknown[] = [];
    if (query.itemKind !== undefined) {
      if (!['clothing', 'accessory'].includes(String(query.itemKind)))
        throw new SqlProblem(400, 'Loại sản phẩm không hợp lệ.');
      where.push('item_kind=?');
      args.push(query.itemKind);
    }
    if (query.categoryId) {
      where.push('costume_type_id=?');
      args.push(await unit.resolve('costume_types', query.categoryId, ['costumetypes']));
    }
    for (const [key, operator] of [
      ['minPrice', '>='],
      ['maxPrice', '<='],
    ] as const)
      if (query[key] !== undefined) {
        where.push('rental_daily_price>0 AND rental_daily_price' + operator + '?');
        args.push(integer(query[key], 'Giá thuê', 0, 100000000));
      }
    const rows = await unit.rows(
        'SELECT * FROM costumes WHERE ' + where.join(' AND ') + ' ORDER BY name,id',
        args,
      ),
      data = [];
    const available = await availableCostumes(
      unit,
      rows,
      period.receiveDate,
      new Date(+period.returnDate + policy.turnaroundDays * DAY),
    );
    for (const { row, dto, availableBySize } of available) {
      const sizes = Object.keys(availableBySize).sort();
      if (!sizes.length || (query.size && !availableBySize[String(query.size)])) continue;
      data.push({
        _id: dto._id,
        name: dto.name,
        description: dto.description,
        imageUrl: row.image_url || undefined,
        gender: dto.gender,
        itemKind: dto.itemKind,
        categoryId: dto.type?._id || null,
        category: dto.type?.name || null,
        rentalPrice: dto.rentalPrice,
        rentalDailyPrice: dto.rentalDailyPrice,
        rentalSecurityDeposit: dto.rentalSecurityDeposit,
        compensationPrice: dto.compensationPrice,
        rentalDays: period.rentalDays,
        availableBySize,
        sizes,
      });
    }
    return data;
  });
}

export async function listPublicPackages() {
  return readSql(async (unit) =>
    Promise.all(
      (await unit.rows('SELECT * FROM yearbook_packages ORDER BY price_per_member,id')).map((row) =>
        packageDto(unit, row, false),
      ),
    ),
  );
}

export async function getPublicPackage(packageId: string) {
  return readSql(async (unit) => {
    const id = await unit.resolve('yearbook_packages', packageId, ['packages']),
      row = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
    if (!row) throw new SqlProblem(404, 'Gói dịch vụ không còn tồn tại.');
    return packageDto(unit, row);
  });
}

export async function listPublicPackageCostumes(
  packageId: string,
  rawStartAt: unknown,
  rawEndAt: unknown,
) {
  const start = new Date(String(rawStartAt || '')),
    end = new Date(String(rawEndAt || ''));
  if (
    !Number.isFinite(+start) ||
    !Number.isFinite(+end) ||
    start <= new Date() ||
    end <= start ||
    +end - +start > 7 * DAY
  )
    throw new SqlProblem(400, 'Chọn gói và thời gian trong tương lai, tối đa 7 ngày.');
  return readSql(async (unit) => {
    const id = await unit.resolve('yearbook_packages', packageId, ['packages']),
      rows = await unit.rows(
        "SELECT c.* FROM costumes c JOIN yearbook_package_costume_types t ON t.costume_type_id=c.costume_type_id WHERE t.package_id=? AND c.item_kind='clothing' ORDER BY c.name,c.id",
        [id],
      ),
      data = [];
    for (const { dto, availableBySize } of await availableCostumes(unit, rows, start, end)) {
      data.push({
        _id: dto._id,
        name: dto.name,
        description: dto.description,
        gender: dto.gender,
        typeId: dto.type?._id,
        typeName: dto.type?.name,
        availableBySize,
        sizes: Object.keys(availableBySize),
      });
    }
    return data;
  });
}

export async function getPublicCustomerInfo(customerId: string, access: unknown) {
  return readSql(async (unit) => {
    const row = await classAccess(unit, customerId, access);
    return {
      _id: await unit.external('classYearbook', row.id, 'classes'),
      className: row.class_name,
      school: row.school,
    };
  });
}

export async function countPublicStudents(customerId: unknown, access: unknown) {
  return readSql(async (unit) => {
    const cls = await classAccess(unit, customerId, access);
    return Number(
      (await unit.one('SELECT COUNT(*) AS total FROM studentYearbook WHERE class_id=?', [cls.id]))!
        .total,
    );
  });
}

export async function createPublicStudent(currentActor: SqlActor, body: Record<string, any>) {
  const error = publicStudentError(body);
  if (error) throw new SqlProblem(400, error);
  return transaction(async (unit) => {
    await lockActor(unit, currentActor);
    const cls = await classAccess(unit, body.customer, body.access),
      input = normalizeYearbookMember(body),
      now = new Date();
    const position = Number(
      (await unit.one(
        'SELECT COALESCE(MAX(position),-1)+1 AS position FROM studentYearbook WHERE class_id=? AND order_id IS NULL',
        [cls.id],
      ))!.position,
    );
    const id = await unit.insert('studentYearbook', {
      ...input,
      class_id: cls.id,
      order_id: null,
      position,
      created_at: now,
      updated_at: now,
    });
    return studentDto(unit, (await unit.one('SELECT * FROM studentYearbook WHERE id=?', [id]))!);
  }, true);
}

export async function getPublicCustomerSchedule(customerId: string, access: unknown) {
  return readSql(async (unit) => {
    const cls = await classAccess(unit, customerId, access),
      row = await unit.one(
        'SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date,id LIMIT 1',
        [cls.id],
      );
    if (!row) return null;
    const dto = await scheduleDto(unit, row);
    return {
      _id: dto._id,
      shootDate: dto.shootDate,
      startTime: dto.startTime,
      endTime: dto.endTime,
      location: dto.location,
      status: dto.status,
      package: dto.package ? { _id: dto.package._id, name: dto.package.name } : null,
      customer: {
        _id: await unit.external('classYearbook', cls.id, 'classes'),
        className: cls.class_name,
        school: cls.school,
      },
      costumes: dto.costumes.map(({ inventory: _inventory, ...value }) => value),
    };
  });
}

export async function submitPublicFeedback(currentActor: SqlActor, body: Record<string, any>) {
  const error = publicFeedbackError(body);
  if (error) throw new SqlProblem(400, error);
  return transaction(async (unit) => {
    await lockActor(unit, currentActor);
    const cls = body.customer ? await classAccess(unit, body.customer, body.access) : null,
      now = new Date();
    return unit.insert('feedback', {
      class_id: cls?.id || null,
      phone: text(body.phone || '', 40, false),
      crew_rating: integer(body.crewFeedback?.rating, 'Đánh giá ekip', 1, 5),
      crew_description: text(body.crewFeedback?.description, 4000),
      album_rating: integer(body.albumFeedback?.rating, 'Đánh giá album', 1, 5),
      album_description: text(body.albumFeedback?.description, 4000),
      content: text(body.content || '', 4000, false),
      suggestion: text(body.suggestion || '', 4000, false),
      is_read: false,
      submitted_at: now,
      created_at: now,
      updated_at: now,
    });
  });
}

export async function listPhotographerAvailability(
  rawStartAt: unknown,
  rawEndAt: unknown,
  bookingId: unknown,
) {
  const start = new Date(String(rawStartAt || '')),
    end = new Date(String(rawEndAt || ''));
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || end <= start || +end - +start > 7 * DAY)
    throw new SqlProblem(400, 'Khoảng thời gian chụp không hợp lệ.');
  return readSql(async (unit) => {
    const exclude = bookingId ? await unit.resolve('orders', bookingId, ['bookings']) : undefined,
      rows = await unit.rows('SELECT id,name,username FROM users WHERE role_id=3 AND is_active=1'),
      data = [];
    for (const row of rows) {
      const available = await photographerFree(unit, String(row.id), start, end, exclude);
      data.push({
        _id: await unit.external('users', row.id, 'users'),
        name: row.name || row.username,
        status: available ? 'available' : 'busy',
        conflicts: available ? [] : ['Thợ có lịch hoặc đang giữ lịch trong khoảng này.'],
        schedules: [],
      });
    }
    return data.sort(
      (a, b) =>
        Number(a.status !== 'available') - Number(b.status !== 'available') ||
        a.name.localeCompare(b.name),
    );
  });
}
