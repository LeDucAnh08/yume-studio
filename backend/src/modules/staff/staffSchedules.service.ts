import { randomUUID } from 'node:crypto';
import path from 'node:path';
import PDFDocument from 'pdfkit';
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
import { acceptedContractTerms, selectAcceptedContractQuote } from '../../utils/workflowContract';
import { lockActor } from '../auth/auth.service';
import { text, vietnamDate } from '../catalog/catalog.dto';
import { createFolderAndLog, deleteFolderAndRow } from './googleSheet.service';
import { classRow, staffDate } from './staffData.service';
import { yearbookQuote } from '../yearbook/yearbook.repository';
import { photographerCalendarItemDto, scheduleDto } from './staffSchedules.dto';
import {
  deleteAllScheduleCostumeReservations,
  deleteScheduleCostumes,
  deleteScheduleCrew,
  deleteSchedulePhaseCostumeReservations,
  deleteScheduleRow,
  findActiveCoordinatorById,
  findActivePhotographerById,
  findClassPipelineForUpdate,
  findCostumeExists,
  findLatestCustomerScheduleRow,
  findPhotographerConceptConflict,
  findPhotographerOrderCrewHold,
  findPhotographerScheduleConflict,
  findPhotographerUnavailability,
  findPhotographerUser,
  findScheduleById,
  findScheduleCrewMember,
  findUnknownScheduleCostumeUsage,
  findYearbookPackageExists,
  insertCostumeReservation,
  insertSchedule,
  insertScheduleCostume,
  insertScheduleCrewMember,
  listGoodCostumeInventorySizes,
  listPhotographerCalendarRows,
  querySchedules,
  resolveCostumeId,
  resolveScheduleId,
  resolveUserId,
  resolveYearbookPackageId,
  sumGoodCostumeInventory,
  sumUsedCostumeReservations,
  updateClassPipelineStage,
  updateScheduleRow,
} from './staffSchedules.repository';

export { scheduleDto };

const HOUR = 3600000,
  DAY = 86400000;

/** Chuẩn hóa giá trị ngày chụp sang định dạng chuỗi YYYY-MM-DD theo giờ Việt Nam. */
export function scheduleDay(value: unknown) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = staffDate(value + 'T00:00:00Z');
    if (parsed.toISOString().slice(0, 10) !== value)
      throw new SqlProblem(400, 'Ngày không hợp lệ.');
    return value;
  }
  return vietnamDate(staffDate(value));
}

/** Trích xuất mã định danh từ giá trị chuỗi hoặc đối tượng có thuộc tính _id. */
const identity = (value: any) => (value && typeof value === 'object' ? value._id : value);

/** Resolve ID và lấy lịch chụp (hỗ trợ FOR UPDATE); nếu là thợ chụp thì phải thuộc ekip, ngược lại ném lỗi 404. */
async function scheduleRow(unit: SqlUnit, value: unknown, user: SqlActor, lock = false) {
  const id = await resolveScheduleId(unit, value),
    row = await findScheduleById(unit, id, lock);
  if (!row || (user.roles.includes(3) && !(await findScheduleCrewMember(unit, id, user.sqlId))))
    throw new SqlProblem(404, 'Không tìm thấy lịch chụp.');
  return row;
}

/** Kiểm tra toàn bộ ekip thợ chụp không bị trùng lịch hay báo bận trong khung giờ. */
async function crewAvailable(
  unit: SqlUnit,
  ids: string[],
  start: Date,
  end: Date,
  exclude: string,
) {
  const paddedStart = new Date(+start - HOUR),
    paddedEnd = new Date(+end + HOUR);
  for (const id of ids) {
    if (!(await findActivePhotographerById(unit, id)))
      throw new SqlProblem(409, 'Thợ chụp không còn hoạt động.');
    const conflict = await findPhotographerScheduleConflict(
      unit,
      exclude,
      id,
      paddedEnd,
      paddedStart,
      vietnamDate(start),
    );
    const absent = await findPhotographerUnavailability(unit, id, end, start);
    const held = await findPhotographerOrderCrewHold(unit, id, paddedEnd, paddedStart);
    const concept = await findPhotographerConceptConflict(unit, id, paddedEnd, paddedStart);
    if (conflict || absent || held || concept)
      throw new SqlProblem(
        409,
        'Thợ đã có lịch hoặc giữ chỗ trong khung giờ này (gồm đệm 60 phút).',
      );
  }
}

/** Parse và validate payload lịch chụp (ngày, giờ, ekip, trang phục, giữ đồ) trước khi lưu. */
export async function parseSchedule(unit: SqlUnit, body: any, existing?: Record<string, any>) {
  const shoot = scheduleDay(body.shootDate),
    startTime = text(body.startTime || '', 20, false),
    endTime = text(body.endTime || '', 20, false),
    validClock = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const start = validClock(startTime) ? new Date(shoot + 'T' + startTime + ':00+07:00') : null,
    end = validClock(endTime) ? new Date(shoot + 'T' + endTime + ':00+07:00') : null;
  const lead = body.leadPhotographer
      ? await resolveUserId(unit, identity(body.leadPhotographer))
      : null,
    support = await Promise.all(
      (Array.isArray(body.supportPhotographers) ? body.supportPhotographers : []).map(
        (value: any) => resolveUserId(unit, identity(value)),
      ),
    ),
    crew = lead ? [lead, ...support] : support;
  if (crew.length > 10 || new Set(crew).size !== crew.length)
    throw new SqlProblem(400, 'Danh sách thợ bị trùng hoặc vượt giới hạn.');
  if (
    (crew.length && (!start || !end || +end <= +start)) ||
    ((start || end) && (!start || !end || +end <= +start))
  )
    throw new SqlProblem(409, 'Lịch có thợ chụp cần khung giờ hợp lệ để kiểm tra xung đột.');
  const status = body.status || 'pending';
  if (!['pending', 'confirmed', 'completed', 'cancelled'].includes(status))
    throw new SqlProblem(400, 'Trạng thái lịch không hợp lệ.');
  const cls = await classRow(unit, identity(body.customer)),
    packageId = body.package ? await resolveYearbookPackageId(unit, identity(body.package)) : null;
  if (packageId && !(await findYearbookPackageExists(unit, packageId)))
    throw new SqlProblem(400, 'Không tìm thấy gói.');
  const bookedBy = body.bookedBy ? await resolveUserId(unit, identity(body.bookedBy)) : null;
  if (
    bookedBy &&
    String(existing?.booked_by) !== bookedBy &&
    !(await findActiveCoordinatorById(unit, bookedBy))
  )
    throw new SqlProblem(400, 'Người phụ trách phải là nhân sự điều phối đang hoạt động.');
  const costumeIds = await Promise.all(
    (Array.isArray(body.costumes) ? body.costumes : []).map((value: any) =>
      resolveCostumeId(unit, identity(value)),
    ),
  );
  if (new Set(costumeIds).size !== costumeIds.length)
    throw new SqlProblem(400, 'Danh sách trang phục bị trùng.');
  const explicit = Array.isArray(body.costumeReservations) ? body.costumeReservations : [],
    entries: Array<Record<string, any>> = [];
  for (const id of costumeIds) {
    const costume = await findCostumeExists(unit, id);
    if (!costume) throw new SqlProblem(409, 'Trang phục không còn tồn tại.');
  }
  if (explicit.length) {
    const seen = new Set<string>();
    for (const input of explicit) {
      const id = await resolveCostumeId(unit, identity(input.costume)),
        size = text(input.size, 20),
        receive = scheduleDay(input.receiveDate),
        returned = scheduleDay(input.returnDate),
        key = id + ':' + size;
      if (
        !costumeIds.includes(id) ||
        seen.has(key) ||
        receive > shoot ||
        returned < shoot ||
        receive > returned ||
        +new Date(returned) - +new Date(receive) > 365 * DAY
      )
        throw new SqlProblem(400, 'Khoảng ngày và kích cỡ giữ trang phục không hợp lệ.');
      seen.add(key);
      entries.push({
        costume_id: id,
        size,
        quantity: integer(input.quantity, 'Số lượng', 1, 100000),
        receive_date: receive,
        return_date: returned,
      });
    }
    if (costumeIds.some((id) => !entries.some((item) => item.costume_id === id)))
      throw new SqlProblem(400, 'Cần khai báo kích cỡ cho toàn bộ trang phục đã chọn.');
  } else
    for (const id of costumeIds) {
      const sizes = await listGoodCostumeInventorySizes(unit, id);
      for (const size of sizes)
        entries.push({
          costume_id: id,
          size: size.size,
          quantity: Number(size.quantity),
          receive_date: shoot,
          return_date: shoot,
        });
    }
  return {
    row: {
      class_id: cls.id,
      yearbook_package_id: packageId,
      shoot_date: shoot,
      start_at: start,
      end_at: end,
      legacy_start_time: startTime || null,
      legacy_end_time: endTime || null,
      location: text(body.location || '', 5000, false),
      booked_by: bookedBy,
      status,
      notes: text(body.notes || '', 10000, false),
      contract_url: text(body.contractUrl || '', 2000, false),
      drive_folder_url: text(body.driveFolderUrl || '', 2000, false),
      drive_folder_id: text(body.driveFolderId || '', 255, false),
      updated_at: new Date(),
    },
    crew,
    lead,
    entries,
    costumeIds,
  };
}

/** Kiểm tra tồn kho trang phục còn đủ cho toàn bộ khoảng ngày giữ đồ của lịch chụp. */
async function stockAvailable(unit: SqlUnit, entries: Array<Record<string, any>>, exclude: string) {
  for (const item of entries) {
    const stock = await sumGoodCostumeInventory(unit, item.costume_id, item.size),
      good = Number(stock!.good);
    for (let at = +new Date(item.receive_date); at <= +new Date(item.return_date); at += DAY) {
      const current = new Date(at).toISOString().slice(0, 10),
        used = await sumUsedCostumeReservations(unit, item.costume_id, item.size, exclude, current);
      const unknown = await findUnknownScheduleCostumeUsage(
        unit,
        item.costume_id,
        exclude,
        current,
      );
      if (unknown || Number(used!.used) + item.quantity > good)
        throw new SqlProblem(409, `Không đủ số lượng trang phục còn trống cỡ ${item.size}.`);
    }
  }
}

/** Lưu lịch chụp cùng danh sách ekip, trang phục và giữ đồ sau khi kiểm tra xung đột. */
export async function saveSchedule(
  unit: SqlUnit,
  payload: Awaited<ReturnType<typeof parseSchedule>>,
  id?: string,
) {
  const exclude = id || '0';
  if (payload.row.status !== 'cancelled') {
    if (payload.crew.length && ['pending', 'confirmed'].includes(payload.row.status))
      await crewAvailable(unit, payload.crew, payload.row.start_at!, payload.row.end_at!, exclude);
    await stockAvailable(unit, payload.entries, exclude);
  }
  if (id) await updateScheduleRow(unit, id, payload.row);
  else id = await insertSchedule(unit, { ...payload.row, created_at: new Date() });
  await deleteScheduleCrew(unit, id);
  await deleteSchedulePhaseCostumeReservations(unit, id);
  await deleteScheduleCostumes(unit, id);
  for (const userId of payload.crew)
    await insertScheduleCrewMember(unit, id, userId, userId === payload.lead ? 'lead' : 'support');
  for (const costumeId of payload.costumeIds) await insertScheduleCostume(unit, id, costumeId);
  if (payload.row.status !== 'cancelled')
    for (const item of payload.entries)
      await insertCostumeReservation(unit, {
        ...item,
        schedule_id: id,
        phase: 'schedule',
        status: 'confirmed',
      });
  return id;
}

/** Lấy danh sách lịch chụp theo khoảng ngày tối đa 42 ngày cho một thợ chụp. */
export async function getPhotographerCalendar(
  currentActor: SqlActor,
  mine: boolean,
  paramPhotographerId: string | undefined,
  rawFrom: unknown,
  rawTo: unknown,
) {
  const from = scheduleDay(rawFrom),
    to = scheduleDay(rawTo),
    count = (+new Date(to) - +new Date(from)) / DAY + 1;
  if (count < 1 || count > 42)
    throw new SqlProblem(400, 'Lịch cá nhân chỉ tải tối đa 42 ngày mỗi lần.');
  return readSql(async (unit) => {
    const photographerId = mine
      ? currentActor.sqlId
      : await resolveUserId(unit, paramPhotographerId);
    if (!(await findPhotographerUser(unit, photographerId)))
      throw new SqlProblem(404, 'Không tìm thấy thợ chụp.');
    const rows = await listPhotographerCalendarRows(unit, photographerId, from, to);
    return Promise.all(
      rows.map(async (row) =>
        photographerCalendarItemDto(await scheduleDto(unit, row), row.role, mine),
      ),
    );
  });
}

/** Lấy danh sách lịch chụp có phân trang và lọc theo lớp, thợ, trạng thái, ngày. */
export async function listSchedules(
  currentActor: SqlActor,
  paging: { page: number; limit: number; offset: number },
  query: Record<string, any>,
) {
  return readSql(async (unit) => {
    const where = ['1=1'],
      args: any[] = [];
    if (query.customer) {
      where.push('s.class_id=?');
      args.push((await classRow(unit, query.customer)).id);
    }
    if (query.status) {
      where.push('s.status=?');
      args.push(text(query.status, 20));
    }
    const photographer = currentActor.roles.includes(3)
      ? currentActor.sqlId
      : query.photographer
        ? await resolveUserId(unit, query.photographer)
        : null;
    if (photographer) {
      where.push('EXISTS(SELECT 1 FROM schedule_crew c WHERE c.schedule_id=s.id AND c.user_id=?)');
      args.push(photographer);
    }
    if (query.dateFrom) {
      where.push('s.shoot_date>=?');
      args.push(scheduleDay(query.dateFrom));
    }
    if (query.dateTo) {
      where.push('s.shoot_date<=?');
      args.push(scheduleDay(query.dateTo));
    }
    const filter = where.join(' AND '),
      { total, rows } = await querySchedules(unit, filter, args, paging.limit, paging.offset);
    return {
      data: await Promise.all(rows.map((row) => scheduleDto(unit, row))),
      total: Number(total!.total),
    };
  });
}

/** Lấy lịch chụp gần nhất của một lớp học theo quyền xem của người dùng hiện tại. */
export async function getLatestCustomerSchedule(currentActor: SqlActor, customerId: string) {
  return readSql(async (unit) => {
    const cls = await classRow(unit, customerId),
      rows = await findLatestCustomerScheduleRow(
        unit,
        cls.id,
        currentActor.roles.includes(3) ? currentActor.sqlId : null,
      );
    return rows[0] ? scheduleDto(unit, rows[0]) : null;
  });
}

/** Lấy dữ liệu lịch chụp và báo giá đã chấp nhận để xuất hợp đồng PDF. */
export async function getScheduleContractPdfData(
  currentActor: SqlActor,
  scheduleId: string,
  method: string,
  body: Record<string, any>,
  rawQuoteVersion: unknown,
) {
  return readSql(async (unit) => {
    const row = await scheduleRow(unit, scheduleId, currentActor),
      dto = await scheduleDto(unit, row);
    let quote = null;
    if (dto.conceptOrder) throw new SqlProblem(409, 'Quản lý lịch này qua hồ sơ concept.');
    if (
      method !== 'GET' &&
      currentActor.roles.includes(7) &&
      (!row.order_id || Object.keys(body).some((key) => !['notes', 'bookedBy'].includes(key)))
    )
      throw new SqlProblem(
        403,
        'Sale chỉ cập nhật ghi chú và người phụ trách; đổi lịch qua hồ sơ đơn.',
      );
    if (row.order_id) {
      const quotes = await yearbookQuote(unit, row.order_id),
        version =
          rawQuoteVersion === undefined
            ? undefined
            : integer(rawQuoteVersion, 'Phiên bản báo giá', 1);
      quote = selectAcceptedContractQuote(quotes.current, quotes.history, version);
      if (!quote)
        throw new SqlProblem(409, 'Chưa có báo giá đã được khách chấp nhận cho phiên bản này.');
    }
    return { dto, quote };
  });
}

/** Tạo tài liệu PDF hợp đồng chụp ảnh kỷ yếu từ thông tin lịch và báo giá. */
export function buildScheduleContractPdf(
  dto: Awaited<ReturnType<typeof scheduleDto>>,
  quote: ReturnType<typeof selectAcceptedContractQuote>,
) {
  const doc = new PDFDocument({ size: 'A4', margin: 50 });
  doc
    .registerFont(
      'Regular',
      path.resolve(__dirname, '../../../src/assets/fonts/Roboto-Regular.ttf'),
    )
    .registerFont('Bold', path.resolve(__dirname, '../../../src/assets/fonts/Roboto-Bold.ttf'));
  doc.font('Bold').fontSize(18).text('YUME STUDIO', { align: 'center' }).moveDown();
  doc.fontSize(16).text('HỢP ĐỒNG CHỤP ẢNH KỶ YẾU', { align: 'center' }).moveDown();
  doc.font('Regular').fontSize(11);
  for (const line of [
    `Số hợp đồng: HD-${dto._id.slice(-6).toUpperCase()}`,
    `Đại diện lớp: ${dto.customer?.contactName || ''}`,
    `Lớp / Trường: ${dto.customer?.className || ''} – ${dto.customer?.school || ''}`,
    `Số điện thoại: ${dto.customer?.contactPhone || ''}`,
    `Ngày chụp: ${new Date(quote?.proposedSchedule.shootDate || dto.shootDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
    `Khung giờ: ${quote?.proposedSchedule.startTime || dto.startTime || ''} – ${quote?.proposedSchedule.endTime || dto.endTime || ''}`,
    `Địa điểm: ${quote?.proposedSchedule.location || dto.location}`,
    `Thợ leader: ${dto.leadPhotographer?.name || dto.leadPhotographer?.username || '—'}`,
    `Thợ support: ${dto.supportPhotographers.map((person) => person?.name || person?.username).join(', ') || '—'}`,
    `Số lượng học sinh: ${dto.customer?.total || 0}`,
  ])
    doc.text(line).moveDown(0.3);
  doc.moveDown();
  const terms = quote
    ? acceptedContractTerms(quote)
    : [
        '1. Studio cam kết thực hiện đúng lịch chụp đã thoả thuận. Trường hợp bất khả kháng sẽ thông báo trước ít nhất 24 giờ.',
        '2. Bên B cần xác nhận lịch chụp trước 48 giờ. Nếu huỷ sau thời hạn này, khoản đặt cọc sẽ không được hoàn lại.',
        '3. Ảnh gốc sẽ được bàn giao sau khi bên B thanh toán đầy đủ.',
        '4. Thời gian bàn giao ảnh chỉnh sửa: trong vòng 30 ngày làm việc kể từ ngày chụp.',
        '5. Mọi tranh chấp phát sinh sẽ được giải quyết trên tinh thần thương lượng, hoà giải.',
      ];
  for (const term of terms) doc.text(term).moveDown(0.4);
  if (dto.notes) doc.text(dto.notes).moveDown();
  doc
    .moveDown()
    .text('ĐẠI DIỆN BÊN A                                        ĐẠI DIỆN BÊN B')
    .moveDown()
    .text('(Ký và ghi rõ họ tên)                                    (Ký và ghi rõ họ tên)');
  return doc;
}

/** Lấy thông tin chi tiết một lịch chụp theo ID dưới dạng DTO. */
export async function getScheduleById(currentActor: SqlActor, scheduleId: string) {
  return readSql(async (unit) =>
    scheduleDto(unit, await scheduleRow(unit, scheduleId, currentActor)),
  );
}

/** Tạo mới lịch chụp và đồng bộ tạo thư mục Drive cùng dòng Google Sheet. */
export async function createSchedule(currentActor: SqlActor, body: Record<string, any>) {
  if ('workflowBooking' in body || 'conceptOrder' in body)
    throw new SqlProblem(400, 'Liên kết đơn chỉ được quản lý qua luồng dịch vụ.');
  let result = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1]),
      id = await saveSchedule(unit, await parseSchedule(unit, body));
    return scheduleDto(unit, await scheduleRow(unit, id, user));
  }, true);
  const full = result;
  try {
    const drive = await createFolderAndLog({
      scheduleId: full._id,
      school: full.customer?.school || '',
      className: full.customer?.className || '',
      shootDate: full.shootDate.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      startTime: full.startTime,
      location: full.location,
      leadPhotographer: full.leadPhotographer?.name || undefined,
      supportPhotographers: full.supportPhotographers
        .map((person) => person?.name)
        .filter((name): name is string => !!name),
      contractUrl: full.contractUrl,
      status: full.status,
    });
    if (drive)
      result = await transaction(async (unit) => {
        const user = await lockActor(unit, currentActor, [1]);
        const row = await scheduleRow(unit, full._id, user, true);
        if (+new Date(row.updated_at) !== +new Date(full.updatedAt) || row.drive_folder_id)
          return scheduleDto(unit, row);
        await updateScheduleRow(unit, row.id, {
          drive_folder_id: drive.folderId,
          drive_folder_url: drive.folderUrl,
          updated_at: new Date(),
        });
        return scheduleDto(unit, await scheduleRow(unit, row.id, currentActor));
      });
  } catch {
    console.error('[MySQL schedules] Không tạo được thư mục Drive.');
  }
  return result;
}

/** Cập nhật lịch chụp và tự động chuyển giai đoạn lớp khi lịch hoàn thành. */
export async function updateSchedule(
  currentActor: SqlActor,
  scheduleId: string,
  method: string,
  body: Record<string, any>,
) {
  if ('workflowBooking' in body || 'conceptOrder' in body)
    throw new SqlProblem(400, 'Liên kết đơn chỉ được quản lý qua luồng dịch vụ.');
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]),
      row = await scheduleRow(unit, scheduleId, user, true),
      resourceFields = [
        'customer',
        'package',
        'costumes',
        'costumeReservations',
        'shootDate',
        'startTime',
        'endTime',
        'location',
        'leadPhotographer',
        'supportPhotographers',
        'status',
      ];
    if (
      method !== 'GET' &&
      currentActor.roles.includes(7) &&
      (!row.order_id || Object.keys(body).some((key) => !['notes', 'bookedBy'].includes(key)))
    )
      throw new SqlProblem(
        403,
        'Sale chỉ cập nhật ghi chú và người phụ trách; đổi lịch qua hồ sơ đơn.',
      );
    if (row.order_id) {
      if (resourceFields.some((field) => field in body))
        throw new SqlProblem(409, 'Lịch liên kết với đơn phải thay đổi qua luồng dịch vụ.');
      const update: Record<string, any> = { updated_at: new Date() };
      for (const [input, column, max] of [
        ['notes', 'notes', 10000],
        ['contractUrl', 'contract_url', 2000],
        ['driveFolderUrl', 'drive_folder_url', 2000],
        ['driveFolderId', 'drive_folder_id', 255],
      ] as const)
        if (input in body) update[column] = text(body[input], max, false);
      if ('bookedBy' in body) {
        const id = body.bookedBy ? await resolveUserId(unit, body.bookedBy) : null;
        if (id && String(row.booked_by) !== id && !(await findActiveCoordinatorById(unit, id)))
          throw new SqlProblem(400, 'Người phụ trách phải là nhân sự điều phối đang hoạt động.');
        update.booked_by = id;
      }
      await updateScheduleRow(unit, row.id, update);
    } else {
      await saveSchedule(
        unit,
        await parseSchedule(unit, { ...(await scheduleDto(unit, row)), ...body }, row),
        String(row.id),
      );
      if (body.status === 'completed' && row.class_id) {
        const cls = await findClassPipelineForUpdate(unit, row.class_id);
        if (cls && (cls.pipeline_stage === 'not_shot' || cls.pipeline_stage === 'deposited')) {
          const logs = readJson<any[]>(cls.activity_logs, []);
          const nowIso = new Date().toISOString();
          const actorName = user.name || user.username;
          const nextLogs = [
            {
              _id: randomUUID(),
              type: 'stage_change',
              fromStage: 'shot',
              toStage: 'printing_pending',
              note: 'Tự động chuyển sang Chưa trả ảnh in khi lịch chụp hoàn thành',
              actorId: user._id,
              actorName: 'Hệ thống',
              at: nowIso,
            },
            {
              _id: randomUUID(),
              type: 'stage_change',
              fromStage: cls.pipeline_stage,
              toStage: 'shot',
              note: 'Hoàn tất buổi chụp',
              actorId: user._id,
              actorName,
              at: nowIso,
            },
            ...(Array.isArray(logs) ? logs : []),
          ].slice(0, 200);
          await updateClassPipelineStage(unit, cls.id, {
            pipeline_stage: 'printing_pending',
            activity_logs: json(nextLogs),
            updated_at: new Date(),
          });
        }
      }
    }
    return scheduleDto(unit, await scheduleRow(unit, row.id, user));
  }, true);
}

/** Xóa lịch chụp độc lập và kích hoạt xóa thư mục Drive, dòng Google Sheet tương ứng. */
export async function deleteSchedule(currentActor: SqlActor, scheduleId: string) {
  const deleted = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]),
      row = await scheduleRow(unit, scheduleId, user, true);
    if (row.order_id)
      throw new SqlProblem(409, 'Lịch liên kết với đơn không được xóa qua đường dẫn cũ.');
    const dto = await scheduleDto(unit, row);
    await deleteAllScheduleCostumeReservations(unit, row.id);
    await deleteScheduleCostumes(unit, row.id);
    await deleteScheduleCrew(unit, row.id);
    await deleteScheduleRow(unit, row.id);
    return dto;
  }, true);
  void deleteFolderAndRow({
    scheduleId: deleted._id,
    folderId: deleted.driveFolderId || undefined,
  }).catch(() => console.error('[MySQL schedules] Không xóa được thư mục Drive.'));
}
