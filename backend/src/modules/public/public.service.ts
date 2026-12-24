import { createHash } from 'node:crypto';
import { integer, readSql, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { digest } from '../../mysql/commands';
import { publicFeedbackError, publicStudentError } from '../../utils/publicFormValidation';
import { lockActor } from '../auth/auth.service';
import { costumesDto, costumeTypes, packageDto, text } from '../catalog/catalog.dto';
import { photographerFree } from '../conceptOrders/conceptOrders.service';
import { DAY, rentalPeriod, rentalPolicy } from '../rentals/rentals.dto';
import { rentalCatalogStock } from '../rentals/rentals.service';
import { classRow, studentDto } from '../staff/staffData.service';
import { scheduleDto } from '../staff/staffSchedules.service';
import { normalizeYearbookMember } from '../yearbook/yearbookRoster';
import { feedbackDto } from '../feedback/feedback.dto';
import { findPublishedFeedbackRows } from '../feedback/feedback.repository';
import {
  photographerAvailabilityDto,
  portfolioStatsDto,
  publicCostumeDto,
  publicCustomerInfoDto,
  publicCustomerScheduleDto,
  publicPackageCostumeDto,
} from './public.dto';
import {
  countStudentsByClassId,
  findActivePhotographers,
  findAllYearbookPackages,
  findFirstScheduleByClassId,
  findNextUnlinkedStudentPosition,
  findPackageClothingCostumes,
  findPortfolioStatsCounts,
  findRentalCostumes,
  findStudentById,
  findUsedRentalCostumeTypeIds,
  findYearbookPackageById,
  insertPublicFeedback,
  insertPublicStudent,
  resolveBookingOrderId,
  resolveCostumeTypeId,
} from './public.repository';

/** Xác thực access token của lớp bằng hash SHA-256/digest; ném lỗi 404 nếu không hợp lệ hoặc trả về bản ghi lớp. */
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

/** Kết hợp DTO trang phục với số lượng tồn kho khả dụng trong khoảng thời gian. */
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

/** Lấy số liệu thống kê tổng số lớp và trường học cho portfolio. */
export async function getPortfolioStats() {
  return readSql(async (unit) => {
    const row = await findPortfolioStatsCounts(unit);
    return portfolioStatsDto(row!);
  });
}

/** Liệt kê các loại trang phục đang có sản phẩm cho thuê. */
export async function listPublicCostumeTypes() {
  return readSql(async (unit) => {
    const types = await costumeTypes(unit),
      used = await findUsedRentalCostumeTypeIds(unit);
    const allowed = await Promise.all(
      used.map((row) => unit.external('costume_types', row.costume_type_id, 'costumetypes')),
    );
    return types.filter((type) => allowed.includes(type._id));
  });
}

/** Lọc danh sách trang phục cho thuê và tính số lượng trống theo kỳ thuê. */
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
      args.push(await resolveCostumeTypeId(unit, query.categoryId));
    }
    for (const [key, operator] of [
      ['minPrice', '>='],
      ['maxPrice', '<='],
    ] as const)
      if (query[key] !== undefined) {
        where.push('rental_daily_price>0 AND rental_daily_price' + operator + '?');
        args.push(integer(query[key], 'Giá thuê', 0, 100000000));
      }
    const rows = await findRentalCostumes(unit, where, args),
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
      data.push(publicCostumeDto(row, dto, availableBySize, period.rentalDays));
    }
    return data;
  });
}

/** Lấy danh sách gói chụp kỷ yếu công khai. */
export async function listPublicPackages() {
  return readSql(async (unit) =>
    Promise.all((await findAllYearbookPackages(unit)).map((row) => packageDto(unit, row, false))),
  );
}

/** Lấy chi tiết gói chụp kỷ yếu theo packageId; ném lỗi 404 nếu không còn tồn tại. */
export async function getPublicPackage(packageId: string) {
  return readSql(async (unit) => {
    const row = await findYearbookPackageById(unit, packageId);
    if (!row) throw new SqlProblem(404, 'Gói dịch vụ không còn tồn tại.');
    return packageDto(unit, row);
  });
}

/** Lấy danh sách trang phục thuộc gói chụp và kiểm tra tồn kho trong khoảng ngày chụp. */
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
    const rows = await findPackageClothingCostumes(unit, packageId),
      data = [];
    for (const { dto, availableBySize } of await availableCostumes(unit, rows, start, end)) {
      data.push(publicPackageCostumeDto(dto, availableBySize));
    }
    return data;
  });
}

/** Lấy thông tin cơ bản của lớp học sau khi xác thực access token. */
export async function getPublicCustomerInfo(customerId: string, access: unknown) {
  return readSql(async (unit) => {
    const row = await classAccess(unit, customerId, access);
    return publicCustomerInfoDto(unit, row);
  });
}

/** Đếm số học sinh hiện có của lớp sau khi xác thực access token. */
export async function countPublicStudents(customerId: unknown, access: unknown) {
  return readSql(async (unit) => {
    const cls = await classAccess(unit, customerId, access);
    return Number((await countStudentsByClassId(unit, cls.id))!.total);
  });
}

/** Kiểm tra dữ liệu và tạo học sinh mới cho lớp qua biểu mẫu công khai. */
export async function createPublicStudent(currentActor: SqlActor, body: Record<string, any>) {
  const error = publicStudentError(body);
  if (error) throw new SqlProblem(400, error);
  return transaction(async (unit) => {
    await lockActor(unit, currentActor);
    const cls = await classAccess(unit, body.customer, body.access),
      input = normalizeYearbookMember(body),
      now = new Date();
    const position = Number((await findNextUnlinkedStudentPosition(unit, cls.id))!.position);
    const id = await insertPublicStudent(unit, {
      ...input,
      class_id: cls.id,
      order_id: null,
      position,
      created_at: now,
      updated_at: now,
    });
    return studentDto(unit, (await findStudentById(unit, id))!);
  }, true);
}

/** Lấy lịch chụp đầu tiên của lớp trong bảng schedules sau khi xác thực access token (trả về null nếu chưa có). */
export async function getPublicCustomerSchedule(customerId: string, access: unknown) {
  return readSql(async (unit) => {
    const cls = await classAccess(unit, customerId, access),
      row = await findFirstScheduleByClassId(unit, cls.id);
    if (!row) return null;
    const dto = await scheduleDto(unit, row);
    return publicCustomerScheduleDto(unit, cls, dto);
  });
}

/** Lấy tối đa 12 feedback đã được duyệt để render công khai. */
export async function listPublishedFeedbacks() {
  return readSql(async (unit) =>
    Promise.all((await findPublishedFeedbackRows(unit, 12)).map((row) => feedbackDto(unit, row))),
  );
}

/** Xác thực dữ liệu và lưu phản hồi đánh giá dịch vụ công khai. */
export async function submitPublicFeedback(currentActor: SqlActor, body: Record<string, any>) {
  const error = publicFeedbackError(body);
  if (error) throw new SqlProblem(400, error);
  return transaction(async (unit) => {
    await lockActor(unit, currentActor);
    const cls = body.customer ? await classAccess(unit, body.customer, body.access) : null,
      now = new Date();
    return insertPublicFeedback(unit, {
      class_id: cls?.id || null,
      phone: text(body.phone || '', 40, false),
      crew_rating: body.crewFeedback?.rating
        ? integer(body.crewFeedback.rating, 'Đánh giá ekip', 1, 5)
        : null,
      crew_description: text(body.crewFeedback?.description || '', 4000, false),
      album_rating: body.albumFeedback?.rating
        ? integer(body.albumFeedback.rating, 'Đánh giá album', 1, 5)
        : null,
      album_description: text(body.albumFeedback?.description || '', 4000, false),
      rating: body.rating ? integer(body.rating, 'Đánh giá', 1, 5) : null,
      comment: text(body.comment || '', 4000, false),
      content: text(body.content || '', 4000, false),
      suggestion: text(body.suggestion || '', 4000, false),
      target_type: ['studio', 'package', 'concept'].includes(body.targetType)
        ? text(body.targetType, 20)
        : 'studio',
      target_id: text(body.targetId || '', 64, false),
      target_name: text(body.targetName || '', 255, false),
      image_url: text(body.imageUrl || '', 2048, false),
      is_read: false,
      is_published: false,
      submitted_at: now,
      created_at: now,
      updated_at: now,
    });
  });
}

/** Liệt kê danh sách thợ chụp kèm trạng thái rảnh hoặc bận trong khoảng thời gian. */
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
    const exclude = bookingId ? await resolveBookingOrderId(unit, bookingId) : undefined,
      rows = await findActivePhotographers(unit),
      data = [];
    for (const row of rows) {
      const available = await photographerFree(unit, String(row.id), start, end, exclude);
      data.push(await photographerAvailabilityDto(unit, row, available));
    }
    return data.sort(
      (a, b) =>
        Number(a.status !== 'available') - Number(b.status !== 'available') ||
        a.name.localeCompare(b.name),
    );
  });
}
