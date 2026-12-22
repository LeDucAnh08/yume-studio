import { integer, SqlProblem, type SqlUnit } from '../../mysql/database';
import { text, vietnamDate } from '../catalog/catalog.dto';
import type { SqlActor } from '../../mysql/http';
import { yearbookClass } from './yearbookRoster';
import {
  confirmHeldPackageCrew,
  defaultSuperadminUser,
  findActiveCostumeHolds,
  findAssignedCrewIds,
  findCostumeTypeId,
  findLegacyScheduleCostumeConflict,
  findPhotographerBookingConflict,
  findScheduleForUpdate,
  findYearbookSchedule,
  getYearbookNetPaid,
  isActivePhotographer,
  loadYearbookForConfirm,
  replaceScheduleCostumeReservations,
  replaceScheduleCrew,
  resolveCostumeId,
  resolveCostumeTypeIds,
  resolveUserIds,
  saveYearbookCrew,
  sumGoodCostumeInventory,
  updateYearbookOrder,
  upsertYearbookScheduleRecord,
  yearbookEvent,
  yearbookQuote,
  type YearbookRow,
} from './yearbook.repository';
import { autoAllocatePackageCostumes } from './yearbookCostumePlan';
import { enqueueOrderStateEmail } from '../notifications/email.service';

export { saveYearbookCrew };

const HOUR = 3600000;

/** Parse và validate ngày, khung giờ HH:mm (+07:00) và địa điểm cho lịch chụp kỷ yếu. */
export function yearbookSchedule(input: any, future = true) {
  if (!input || typeof input !== 'object')
    throw new SqlProblem(400, 'Cần ngày, giờ và địa điểm chụp hợp lệ.');
  if (!Number.isFinite(+new Date(input.shootDate)))
    throw new SqlProblem(400, 'Ngày chụp không hợp lệ.');
  const day =
    typeof input.shootDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.shootDate)
      ? input.shootDate
      : vietnamDate(new Date(input.shootDate));
  const times = [input.startTime, input.endTime];
  if (times.some((value) => typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)))
    throw new SqlProblem(400, 'Giờ chụp phải theo định dạng HH:mm.');
  const start = new Date(`${day}T${input.startTime}:00+07:00`),
    end = new Date(`${day}T${input.endTime}:00+07:00`);
  if (
    !Number.isFinite(+start) ||
    !Number.isFinite(+end) ||
    end <= start ||
    (future && day < vietnamDate(new Date()))
  )
    throw new SqlProblem(400, 'Khoảng giờ hoặc ngày chụp không hợp lệ.');
  return {
    shootDate: day,
    startTime: input.startTime as string,
    endTime: input.endTime as string,
    location: text(input.location, 300),
    start,
    end,
  };
}

/** Kiểm tra 1-10 thợ chụp đang hoạt động và không trùng lịch trong khung giờ chụp (kèm buffer ±60 phút). */
export async function yearbookCrewAvailable(
  unit: SqlUnit,
  users: string[],
  start: Date,
  end: Date,
  orderId: string,
) {
  if (!users.length || users.length > 10 || new Set(users).size !== users.length)
    throw new SqlProblem(400, 'Chọn từ 1 đến 10 thợ hợp lệ, không trùng nhau.');
  for (const id of users) {
    if (!(await isActivePhotographer(unit, id)))
      throw new SqlProblem(409, 'Một thợ không còn hoạt động.');
    const windowStart = new Date(+start - HOUR),
      windowEnd = new Date(+end + HOUR);
    if (
      await findPhotographerBookingConflict(
        unit,
        id,
        orderId,
        start,
        end,
        windowStart,
        windowEnd,
        vietnamDate(start),
        vietnamDate(end),
      )
    )
      throw new SqlProblem(
        409,
        'Thợ đã có lịch hoặc giữ chỗ trong khung giờ này (gồm đệm 60 phút).',
      );
  }
}

/** Validate số lượng (1-10, không trùng) và resolve internal user ID cho ekip kỷ yếu. */
export async function resolveYearbookTeam(unit: SqlUnit, input: any) {
  if (!Array.isArray(input) || !input.length || input.length > 10)
    throw new SqlProblem(400, 'Chọn từ 1 đến 10 thợ, người đầu tiên là thợ chính.');
  const ids = await resolveUserIds(unit, input);
  if (new Set(ids).size !== ids.length)
    throw new SqlProblem(400, 'Không được phân công trùng thợ.');
  return ids;
}

/** Kiểm tra và chuẩn hóa danh sách trang phục được chọn theo gói và ngày chụp. */
export async function parseYearbookCostumes(
  unit: SqlUnit,
  row: YearbookRow,
  input: any,
  shootDate: string,
) {
  if (!Array.isArray(input) || input.length > 100)
    throw new SqlProblem(400, 'Danh sách trang phục không hợp lệ.');
  const allowed = await resolveCostumeTypeIds(unit, row.packageSnapshot.costumeIds || []),
    seen = new Set<string>(),
    result = [];
  for (const value of input) {
    const id = await resolveCostumeId(unit, value?.costumeId),
      size = text(value?.size, 20),
      quantity = integer(value?.quantity, 'Số lượng', 1, 10000);
    if (
      !Number.isFinite(+new Date(value.receiveDate)) ||
      !Number.isFinite(+new Date(value.returnDate))
    )
      throw new SqlProblem(400, 'Ngày nhận/trả trang phục không hợp lệ.');
    const receive = vietnamDate(new Date(value.receiveDate)),
      returned = vietnamDate(new Date(value.returnDate)),
      key = id + ':' + size;
    if (
      seen.has(key) ||
      receive > shootDate ||
      returned < shootDate ||
      receive > returned ||
      +new Date(returned) - +new Date(receive) > 365 * 86400000
    )
      throw new SqlProblem(
        400,
        'Ngày giữ trang phục phải bao gồm ngày chụp và không trùng mẫu/size.',
      );
    seen.add(key);
    const costume = await findCostumeTypeId(unit, id);
    if (!costume || !allowed.includes(String(costume.costume_type_id)))
      throw new SqlProblem(400, 'Trang phục không thuộc loại đi kèm gói.');
    result.push({ costumeId: id, size, quantity, receiveDate: receive, returnDate: returned });
  }
  return result;
}

/** Kiểm tra tồn kho trang phục khả dụng theo từng ngày trong khoảng thời gian nhận trả. */
export async function yearbookCostumesAvailable(
  unit: SqlUnit,
  row: YearbookRow,
  items: Record<string, any>[],
) {
  for (const item of items) {
    const good = await sumGoodCostumeInventory(unit, item.costumeId, item.size);
    const legacy = await findLegacyScheduleCostumeConflict(
      unit,
      item.costumeId,
      row.id,
      item.receiveDate,
      item.returnDate,
    );
    if (legacy)
      throw new SqlProblem(
        409,
        'Lịch cũ chưa đối soát size trang phục; cần xử lý trước khi giữ thêm.',
      );
    const holds = await findActiveCostumeHolds(
      unit,
      item.costumeId,
      item.size,
      row.id,
      item.receiveDate,
      item.returnDate,
    );
    for (
      let day = +new Date(item.receiveDate);
      day <= +new Date(item.returnDate);
      day += 86400000
    ) {
      const date = new Date(day).toISOString().slice(0, 10),
        used = holds
          .filter((hold) => hold.receive_date <= date && hold.return_date >= date)
          .reduce((sum, hold) => sum + hold.quantity, 0);
      if (used + item.quantity > good)
        throw new SqlProblem(409, `Không đủ trang phục size ${item.size} trong thời gian đã chọn.`);
    }
  }
}

/** Xác nhận lịch chụp, phân công ekip, giữ trang phục và cập nhật trạng thái đơn kỷ yếu. */
export async function updateYearbookSchedule(
  unit: SqlUnit,
  row: YearbookRow,
  schedule: ReturnType<typeof yearbookSchedule>,
  ids: string[],
  costumes: Record<string, any>[],
  user?: SqlActor,
) {
  await yearbookCrewAvailable(unit, ids, schedule.start, schedule.end, row.id);
  await yearbookCostumesAvailable(unit, row, costumes);
  const classId = await yearbookClass(unit, row),
    existing = await findScheduleForUpdate(unit, row.id);
  if (existing && !['pending', 'confirmed'].includes(existing.status))
    throw new SqlProblem(409, 'Lịch đã kết thúc hoặc hủy; không thể thay đổi tài nguyên.');
  const data = {
    class_id: classId,
    yearbook_package_id: row.package_id,
    shoot_date: schedule.shootDate,
    start_at: schedule.start,
    end_at: schedule.end,
    legacy_start_time: schedule.startTime,
    legacy_end_time: schedule.endTime,
    location: schedule.location,
    status: 'confirmed',
    updated_at: new Date(),
  };
  const superadmin = user?.sqlId ? null : await defaultSuperadminUser(unit);
  const scheduleId = await upsertYearbookScheduleRecord(
    unit,
    existing,
    row.id,
    data,
    user?.sqlId || superadmin?.id || null,
    row.note || '',
  );
  await replaceScheduleCrew(unit, scheduleId, ids);
  await saveYearbookCrew(unit, row, ids, 'assigned');
  await saveYearbookCrew(unit, row, ids, 'resource', 'confirmed', schedule.start, schedule.end);
  await confirmHeldPackageCrew(unit, row.id);
  await replaceScheduleCostumeReservations(unit, row.id, scheduleId, costumes);
  await updateYearbookOrder(unit, row.id, {
    lifecycle: 'confirmed',
    package_reservation_status: row.package_reservation_status ? 'confirmed' : null,
    member_entry_opened: false,
    member_entry_closed_at: new Date(),
  });
  row.lifecycle = 'confirmed';
  if (row.package_reservation_status) row.package_reservation_status = 'confirmed';
  if (!costumes.length) {
    await autoAllocatePackageCostumes(unit, row, user);
  }
  await yearbookEvent(
    unit,
    row,
    'resources.confirm',
    'Studio đã chốt lịch và ekip, chuẩn bị trang phục cho buổi chụp.',
    'client',
    user,
  );
  if (!existing || existing.status === 'pending')
    await enqueueOrderStateEmail(unit, row.id, 'schedule_confirmed');
  return scheduleId;
}

/** Xác nhận lịch chụp và ekip cho đơn gói đã duyệt báo giá và đủ cọc (chuyển package_reservation sang confirmed). */
export async function confirmYearbookOrder(unit: SqlUnit, orderId: string, user?: SqlActor) {
  const row = await loadYearbookForConfirm(unit, orderId);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy đơn kỉ yếu.');
  const { current: quote } = await yearbookQuote(unit, row.id);
  if (!quote?.acceptedAt) throw new SqlProblem(409, 'Chưa có báo giá được khách đồng ý.');
  const paid = await getYearbookNetPaid(unit, row.id);
  if (paid < quote.depositRequired)
    throw new SqlProblem(409, 'Chưa đủ tiền cọc để chốt tài nguyên.');
  row.packageSnapshot =
    typeof row.package_snapshot === 'string'
      ? JSON.parse(row.package_snapshot)
      : row.package_snapshot;
  if (await findYearbookSchedule(unit, row.id)) {
    await yearbookClass(unit, row);
    return;
  }
  if (!row.agreement_snapshot) return;
  if (
    row.package_reservation_status !== 'held' ||
    !row.package_reservation_expires_at ||
    +new Date(row.package_reservation_expires_at) <= Date.now()
  )
    throw new SqlProblem(409, 'Đã hết hạn giữ lịch tạm.');
  const ids = await findAssignedCrewIds(unit, row.id);
  await updateYearbookSchedule(unit, row, yearbookSchedule(quote.proposedSchedule), ids, [], user);
}
