import {
  entityId,
  integer,
  readSql,
  runThrottledExpiry,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { advanceVersion, claimCommand, commandKey, digest } from '../../mysql/commands';
import { lockActor } from '../auth/auth.service';
import { packageDto, text, vietnamDate } from '../catalog/catalog.dto';
import { enqueueServiceEmail } from '../notifications/email.service';
import { isOperator } from '../sale/salePolicy';
import { expireYearbookBookings, runYearbookAction } from './yearbookActions';
import {
  bookingRecordDto,
  yearbookDto,
  yearbookFeedDto,
  yearbookNotificationDto,
  yearbookStageSql,
} from './yearbook.dto';
import { listOrderDeadlineNotifications } from './orderDeadlineNotifications';
import {
  allowedYearbookCostumes,
  externalOrderId,
  findCostumeWithType,
  findMemberIntakeOrderId,
  findPriorYearbookOrder,
  findYearbookPackageByExternalId,
  findYearbookNotifications,
  findYearbookSchedule,
  insertIntakeCostumeReservation,
  insertYearbookOrder,
  loadYearbook,
  markYearbookNotificationsReadAt,
  queryYearbookFeed,
  releaseIntakeCostumeHold,
  updateIntakeCostumeReservationsOnReview,
  updateYearbookOrder,
  yearbookAccess,
  yearbookEvent,
  yearbookQuote,
} from './yearbook.repository';
import {
  confirmYearbookOrder,
  parseYearbookCostumes,
  yearbookCostumesAvailable,
} from './yearbookResources';
import {
  canCollectYearbookMembers,
  normalizeYearbookMember,
  replaceYearbookRoster,
  submitYearbookMember,
} from './yearbookRoster';

export { confirmYearbookOrder, expireYearbookBookings };

/** Kiểm tra điều kiện nghiệp vụ (assert) và ném SqlProblem với HTTP status nếu không đạt. */
function requireState(ok: unknown, message: string, status = 409): asserts ok {
  if (!ok) throw new SqlProblem(status, message);
}

/** Validate và tạo agreement snapshot cho đơn theo gói (kiểm tra khớp giá, detailsVersion và cùng ngày chụp). */
export function readAgreement(
  input: any,
  pkg: Record<string, any>,
  members: number,
  start: Date,
  end: Date,
) {
  if (input === undefined) return null;
  requireState(
    input && typeof input === 'object' && !Array.isArray(input) && input.accepted === true,
    'Vui lòng đồng ý thông tin gói và tiền cọc.',
    400,
  );
  requireState(
    input.pricePerMember === pkg.pricePerMember &&
      input.depositPercent === pkg.depositPercent &&
      input.holdHours === pkg.depositHoldHours &&
      input.detailsVersion === pkg.detailsVersion &&
      (!pkg.updatedAt || input.updatedAt === new Date(pkg.updatedAt).toISOString()),
    'Thông tin gói đã thay đổi. Tải lại, kiểm tra giá và xác nhận lại.',
  );
  requireState(
    vietnamDate(start) === vietnamDate(end) &&
      !start.getUTCSeconds() &&
      !end.getUTCSeconds() &&
      !start.getUTCMilliseconds() &&
      !end.getUTCMilliseconds(),
    'Đơn theo gói cần cùng một ngày và giờ chính xác đến phút.',
    400,
  );
  const total = integer(pkg.pricePerMember * members, 'Tổng tiền gói', 1, 1000000000000),
    depositPercent = integer(pkg.depositPercent, 'Tỷ lệ cọc', 1, 100),
    holdHours = integer(pkg.depositHoldHours, 'Thời hạn giữ', 1, 168),
    details = pkg.details || {};
  return {
    version: 1,
    total,
    depositRequired: Math.ceil((total * depositPercent) / 100),
    depositPercent,
    holdHours,
    detailsVersion: pkg.detailsVersion,
    acceptedAt: new Date(),
    terms: [
      `Giá gói ${pkg.pricePerMember.toLocaleString('vi-VN')} đ/người × ${members} thành viên.`,
      `Đặt cọc ${depositPercent}%; giữ lịch ${holdHours} giờ sau khi studio duyệt, tối đa đến giờ chụp.`,
      'Hết hạn chưa đủ cọc: tự hủy, giải phóng lịch và hoàn lại số tiền đã ghi nhận theo đối soát.',
      ...[
        'deliverables',
        'shootScope',
        'pricingConditions',
        'depositPolicy',
        'cancellationPolicy',
        'priceNotes',
      ].flatMap((key) =>
        typeof details[key] === 'string' && details[key].trim() ? [details[key].trim()] : [],
      ),
    ],
    editingTerms: [
      pkg.editingScope === 'partial' ? 'Hậu kỳ ảnh chọn lọc' : 'Hậu kỳ toàn bộ ảnh đạt chất lượng',
    ],
  };
}

/** Truy vấn danh sách đơn kỷ yếu có phân trang và bộ lọc theo quyền người dùng. */
export async function yearbookFeed(
  unit: SqlUnit,
  user: SqlActor,
  options: {
    page?: unknown;
    limit?: unknown;
    stage?: unknown;
    view?: unknown;
    status?: unknown;
    photographerOnly?: boolean;
  } = {},
) {
  const page = integer(options.page ?? 1, 'Trang', 1, 100000),
    limit = integer(options.limit ?? 20, 'Số bản ghi', 1, 100),
    stageSql = yearbookStageSql(),
    where = ["o.service_type='yearbook'"],
    values: unknown[] = [];
  if (user.roles.includes(6)) {
    where.push('o.client_id=?');
    values.push(user.sqlId);
  } else if (!isOperator(user) || options.photographerOnly) {
    where.push(
      "EXISTS(SELECT 1 FROM order_crew crew WHERE crew.order_id=o.id AND crew.user_id=? AND crew.phase IN ('assigned','resource'))",
    );
    values.push(user.sqlId);
  }
  if (options.status !== undefined) {
    requireState(
      ['pending', 'approved', 'rejected', 'cancelled'].includes(String(options.status)),
      'Trạng thái lọc không hợp lệ.',
      400,
    );
    where.push('y.intake_status=?');
    values.push(options.status);
  }
  if (options.stage !== undefined && options.stage !== '') {
    requireState(
      [
        'pending',
        'awaiting_confirmation',
        'confirmed',
        'active',
        'editing',
        'delivered',
        'completed',
        'cancelled',
        'rejected',
      ].includes(String(options.stage)),
      'Giai đoạn đơn không hợp lệ.',
      400,
    );
    where.push(stageSql + '=?');
    values.push(options.stage);
  }
  const view = options.view ?? '';
  requireState(
    ['', 'active', 'completed', 'cancelled', 'rejected'].includes(String(view)),
    'Bộ lọc đơn không hợp lệ.',
    400,
  );
  if (view === 'completed') where.push("y.lifecycle='completed'");
  if (view === 'cancelled') where.push("(y.intake_status='cancelled' OR y.lifecycle='cancelled')");
  if (view === 'rejected') where.push("y.intake_status='rejected'");
  if (view === 'active')
    where.push(
      "y.intake_status NOT IN ('cancelled','rejected') AND COALESCE(y.lifecycle,'intake') NOT IN ('cancelled','completed')",
    );
  const { total, rows, crew, orderIds, userIds } = await queryYearbookFeed(unit, {
    whereSql: where.join(' AND '),
    values,
    stageSql,
    page,
    limit,
  });
  return {
    data: yearbookFeedDto(rows, crew, orderIds, userIds, user),
    pagination: { total, page, limit },
  };
}

/** Validate payload, kiểm tra idempotency theo creation_key và tạo đơn kỷ yếu kèm costume hold tạm thời 15 phút. */
export async function createYearbook(
  unit: SqlUnit,
  user: SqlActor,
  input: any,
  key?: string,
  createdBy: SqlActor = user,
) {
  const packageValue = entityId(input.packageId),
    members = integer(input.members, 'Sĩ số', 1, 1000),
    contactName = text(input.contactName, 100),
    phone = text(input.phone, 25),
    location = text(input.location, 300),
    note = text(input.note || '', 2000, false),
    className = text(input.className || '', 120, false),
    school = text(input.school || '', 160, false);
  if (process.env.NODE_ENV !== 'test') {
    requireState(
      members >= 20,
      'Dịch vụ chụp kỷ yếu chỉ nhận lớp có từ 20 thành viên trở lên.',
      400,
    );
  }
  requireState(
    /^(?:0|\+84)[1-9]\d{8}$/.test(phone.replace(/[ ().-]/g, '')),
    'Nhập số điện thoại hợp lệ, ví dụ 0901234567.',
    400,
  );
  const start = new Date(input.startAt),
    end = new Date(input.endAt);
  requireState(
    Number.isFinite(+start) &&
      Number.isFinite(+end) &&
      +start > Date.now() &&
      end > start &&
      +end - +start <= 7 * 86400000,
    'Kiểm tra khoảng thời gian mong muốn, tối đa 7 ngày.',
    400,
  );
  const intake = input.students || [];
  requireState(
    Array.isArray(intake) && intake.length <= members,
    'Danh sách học sinh không được vượt quá sĩ số.',
    400,
  );
  const students = intake.map((item: any) => {
    const member = normalizeYearbookMember(item);
    if (member.contact)
      requireState(
        /^(?:0|\+84)[1-9]\d{8}$/.test(member.contact.replace(/[ ().-]/g, '')),
        'Số điện thoại học sinh không hợp lệ.',
        400,
      );
    return {
      name: member.name,
      contact: member.contact,
      height: member.height_cm ?? undefined,
      weight: member.weight_kg ?? undefined,
      pantsSize: member.pants_size,
      shirtSize: member.shirt_size,
      ...(member.notes ? { notes: member.notes } : {}),
    };
  });
  const selections = input.costumeSelections ?? [];
  requireState(
    Array.isArray(selections) && selections.length <= 100,
    'Tối đa 100 dòng trang phục.',
    400,
  );
  const normalizedSelections = selections
    .map((item: any) => ({
      costumeId: entityId(item?.costumeId),
      size: text(item?.size, 12),
      quantity: integer(item?.quantity, 'Số lượng', 1, 1000),
    }))
    .sort(
      (a: any, b: any) => a.costumeId.localeCompare(b.costumeId) || a.size.localeCompare(b.size),
    );
  requireState(
    new Set(normalizedSelections.map((item: any) => item.costumeId + ':' + item.size)).size ===
      normalizedSelections.length,
    'Mỗi mẫu/size chỉ được chọn một lần.',
    400,
  );
  requireState(
    input.packageAgreement === undefined || !selections.length,
    'Đơn theo gói đã bao gồm trang phục; studio chuẩn bị sau khi chốt lịch.',
    400,
  );
  const fingerprint = digest([
    packageValue,
    members,
    contactName,
    phone,
    start.toISOString(),
    end.toISOString(),
    location,
    note,
    ...(selections.length ? [normalizedSelections] : []),
    ...(input.packageAgreement !== undefined ? [input.packageAgreement] : []),
    ...(students.length ? [students] : []),
  ]);
  if (key) {
    const prior = await findPriorYearbookOrder(unit, user.sqlId, key);
    if (prior) {
      requireState(
        prior.creation_fingerprint === fingerprint,
        'Mã gửi yêu cầu đã được dùng cho nội dung khác.',
      );
      return { id: await externalOrderId(unit, prior.id), created: false };
    }
  }
  const { packageId, pkg } = await findYearbookPackageByExternalId(unit, packageValue);
  requireState(pkg, 'Gói dịch vụ không còn tồn tại.', 404);
  const packageView = await packageDto(unit, pkg!),
    agreement = readAgreement(input.packageAgreement, packageView, members, start, end),
    snapshot = {
      name: pkg!.name,
      pricePerMember: integer(pkg!.price_per_member),
      duration: pkg!.duration || undefined,
      costumeIds: packageView.costumes.map((item) => item._id),
      crewRatio: pkg!.crew_ratio || undefined,
      editingScope: pkg!.editing_scope || undefined,
      deliveryDays: pkg!.delivery_days || undefined,
      studentsPerCrew: pkg!.students_per_crew || undefined,
      description: pkg!.description || '',
      printGift: packageView.printGift ?? { enabled: false },
    };
  const id = await insertYearbookOrder(
    unit,
    {
      client_id: user.sqlId,
      creation_key: key || null,
      creation_fingerprint: fingerprint,
      contact_name: contactName,
      phone,
      note,
    },
    {
      packageId,
      snapshot,
      agreement,
      students,
      members,
      className,
      school,
      start,
      end,
      location,
    },
  );
  const row = await loadYearbook(unit, id);
  if (selections.length) {
    const counts = new Map<string, number>(),
      items = await parseYearbookCostumes(
        unit,
        row,
        normalizedSelections.map((item: any) => ({ ...item, receiveDate: start, returnDate: end })),
        vietnamDate(start),
      );
    await yearbookCostumesAvailable(unit, row, items);
    for (const item of items) {
      const costume = await findCostumeWithType(unit, item.costumeId);
      requireState(costume?.item_kind === 'clothing', 'Trang phục gói phải là quần áo.', 400);
      counts.set(
        costume!.costume_type_id,
        (counts.get(costume!.costume_type_id) || 0) + item.quantity,
      );
      requireState(
        counts.get(costume!.costume_type_id)! <= members,
        'Số lượng mỗi loại trang phục không được vượt quá sĩ số.',
        400,
      );
      await insertIntakeCostumeReservation(unit, {
        order_id: id,
        costume_id: item.costumeId,
        size: item.size,
        quantity: item.quantity,
        receive_date: item.receiveDate,
        return_date: item.returnDate,
        expires_at: new Date(Date.now() + 15 * 60000),
        name_snapshot: costume!.name,
        costume_type_id: costume!.costume_type_id,
        type_name_snapshot: costume!.type_name,
      });
    }
  }
  await yearbookEvent(
    unit,
    row,
    'booking.create',
    'Đã nhận yêu cầu chụp kỉ yếu. Studio sẽ kiểm tra và phản hồi; thời gian này chưa được giữ chỗ.',
    'client',
    createdBy,
    'booking',
  );
  await yearbookEvent(
    unit,
    row,
    'booking.create',
    createdBy.sqlId === user.sqlId
      ? `${contactName} gửi yêu cầu ${snapshot.name}. Cần kiểm tra và phản hồi.`
      : `${createdBy.name || createdBy.username} tạo yêu cầu ${snapshot.name} cho ${contactName}. Cần kiểm tra và phản hồi.`,
    'admin',
    createdBy,
    'booking',
  );
  return { id, created: true };
}

/** Chạy expireYearbookBookings (throttled) rồi truy vấn danh sách workflow kỷ yếu theo query. */
export async function listYearbookWorkflows(user: SqlActor, query: Record<string, any>) {
  await runThrottledExpiry('yearbook-bookings', () => expireYearbookBookings());
  return readSql((unit) => yearbookFeed(unit, user, query));
}

/** Lấy danh sách thông báo của các đơn kỷ yếu phù hợp với quyền người dùng. */
export async function listYearbookNotifications(user: SqlActor) {
  const admin = isOperator(user);
  return readSql(async (unit) => {
    const { events, bookingIds } = await findYearbookNotifications(unit, admin, user.sqlId);
    const base = yearbookNotificationDto(events, bookingIds, user);
    if (!admin) return base;
    const deadlineAlerts = await listOrderDeadlineNotifications(unit, user);
    return [...deadlineAlerts, ...base];
  });
}

/** Cập nhật mốc thời gian đã đọc thông báo cho người dùng hiện tại. */
export async function markYearbookNotificationsRead(currentActor: SqlActor, rawAt: unknown) {
  const at = new Date(String(rawAt));
  requireState(
    typeof rawAt === 'string' && Number.isFinite(+at) && +at <= Date.now(),
    'Thời điểm không hợp lệ.',
    400,
  );
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1, 6]);
    await markYearbookNotificationsReadAt(unit, currentActor.sqlId, at);
  });
}

/** Chạy expireYearbookBookings (throttled) và lấy danh sách booking kỷ yếu dạng bookingRecordDto. */
export async function listYearbookBookings(user: SqlActor, query: Record<string, any>) {
  await runThrottledExpiry('yearbook-bookings', () => expireYearbookBookings());
  return readSql(async (unit) => {
    const feed = await yearbookFeed(unit, user, {
      page: query.page,
      limit: query.limit,
      status: query.status,
    });
    const rows = await Promise.all(
      feed.data.map((entry) =>
        loadYearbook(unit, entry._id).then((row) => bookingRecordDto(unit, row, user)),
      ),
    );
    return { ...feed, data: rows };
  });
}

/** Tạo booking kỷ yếu cho khách (role 6) trong transaction có kiểm tra Idempotency-Key. */
export async function createYearbookBooking(
  currentActor: SqlActor,
  body: any,
  rawIdempotencyKey: string | undefined,
) {
  const key = rawIdempotencyKey === undefined ? undefined : commandKey(rawIdempotencyKey);
  return transaction(
    async (unit) => createYearbook(unit, await lockActor(unit, currentActor, [6]), body, key),
    true,
  );
}

/** Chạy expireYearbookBookings (throttled) và trả về chi tiết workflow dạng yearbookDto. */
export async function getYearbookWorkflowById(user: SqlActor, id: string) {
  await runThrottledExpiry('yearbook-bookings', () => expireYearbookBookings());
  return readSql(async (unit) => yearbookDto(unit, await loadYearbook(unit, id), user));
}

/** Thay thế toàn bộ roster học sinh trong transaction với Idempotency-Key và optimistic locking (expectedVersion). */
export async function replaceYearbookMembers(
  currentActor: SqlActor,
  bookingId: string,
  body: Record<string, any>,
  rawIdempotencyKey: string | undefined,
) {
  const key = rawIdempotencyKey ? commandKey(rawIdempotencyKey) : undefined;
  const id = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [6, 7]),
      row = await loadYearbook(unit, bookingId, true);
    requireState(
      row.client_id === user.sqlId || user.roles.includes(7),
      'Chỉ người đặt hoặc Sale được sửa danh sách học sinh.',
      403,
    );
    requireState(row.workflow_created_at, 'Chưa có workflow.', 404);
    if (
      key &&
      !(await claimCommand(unit, {
        scope: 'workflow',
        dedupeKey: `${await externalOrderId(unit, row.id)}:${user._id}:${key}`,
        fingerprint: digest(body.members),
        orderId: row.id,
        actorId: user.sqlId,
        action: 'members.replace',
      }))
    )
      return row.id;
    requireState(
      row.version === body.expectedVersion,
      'Dữ liệu đã thay đổi. Tải lại trước khi sửa.',
    );
    const quote = await yearbookQuote(unit, row.id),
      schedule = await findYearbookSchedule(unit, row.id);
    requireState(
      row.intake_status === 'approved' &&
        !row.member_entry_opened &&
        canCollectYearbookMembers(row, quote.current, schedule),
      'Đóng liên kết nhập học sinh trước khi chỉnh sửa; danh sách chỉ sửa ở giai đoạn cho phép.',
    );
    const billingUpdate = await replaceYearbookRoster(unit, row, body.members, user.sqlId);
    await advanceVersion(unit, row.id, body.expectedVersion);
    const actorLabel = user.roles.includes(7) ? 'Nhân sự Sale' : 'Người đại diện';
    const message = billingUpdate
      ? `${actorLabel} đã cập nhật danh sách học sinh (${body.members.length} thành viên); tổng tiền tính theo ${billingUpdate.nextBilled} thành viên là ${billingUpdate.nextTotal.toLocaleString('vi-VN')} đ.`
      : `${actorLabel} đã cập nhật danh sách học sinh.`;
    await yearbookEvent(unit, row, 'members.replace', message, 'client', user);
    return row.id;
  }, true);
  return readSql(async (unit) => yearbookDto(unit, await loadYearbook(unit, id), currentActor));
}

/** Duyệt hoặc từ chối booking kỷ yếu (ủy quyền qua package.approve nếu có agreement hoặc cập nhật intake_status và gửi email). */
export async function reviewYearbookBooking(
  currentActor: SqlActor,
  bookingId: string,
  body: Record<string, any>,
) {
  const status = body.status,
    note = text(body.note, 2000);
  requireState(['approved', 'rejected'].includes(status), 'Chọn quyết định duyệt hợp lệ.', 400);
  const source = await readSql((unit) => loadYearbook(unit, bookingId));
  if (status === 'approved' && source.agreement) {
    await runYearbookAction(
      bookingId,
      currentActor,
      { action: 'package.approve', expectedVersion: source.version, note },
      `package-approve-${bookingId}`,
    );
    return { message: 'Đã duyệt gói và giữ lịch tạm, chờ đặt cọc.', data: { _id: bookingId } };
  }
  await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]),
      row = await loadYearbook(unit, bookingId, true);
    requireState(
      row.intake_status === 'pending' && +new Date(row.requested_start_at) > Date.now(),
      'Yêu cầu đã xử lý hoặc thời gian mong muốn đã qua.',
    );
    await updateYearbookOrder(unit, row.id, {
      intake_status: status,
      review_note: note,
      reviewed_by: user.sqlId,
      reviewed_at: new Date(),
    });
    await updateIntakeCostumeReservationsOnReview(unit, row.id, status);
    await yearbookEvent(
      unit,
      row,
      'booking.review',
      `${status === 'approved' ? 'Studio đã duyệt yêu cầu; lịch chính thức sẽ được liên hệ xác nhận.' : 'Studio đã từ chối yêu cầu.'} ${note}`,
      'client',
      user,
      'booking',
    );
    await yearbookEvent(unit, row, 'booking.review', note, 'admin', user, 'booking');
    if (status === 'approved') await enqueueServiceEmail(unit, row.id, 'service_approved');
  }, true);
  return { message: 'Đã phản hồi yêu cầu', data: { _id: bookingId } };
}

/** Giải phóng costume hold giai đoạn intake của đơn (chỉ admin role 1) và ghi order_events. */
export async function releaseYearbookCostumeHold(
  currentActor: SqlActor,
  bookingId: string,
  rawNote: unknown,
) {
  const note = text(rawNote, 2000);
  const row = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1]),
      row = await loadYearbook(unit, bookingId, true);
    const affected = await releaseIntakeCostumeHold(unit, row.id, note);
    requireState(affected, 'Không có giữ trang phục hiện hành để bỏ giữ.');
    await yearbookEvent(unit, row, 'costume.release', note, 'client', user, 'booking');
    return row;
  }, true);
  const dto = await readSql((unit) => bookingRecordDto(unit, row, currentActor));
  return { costumeSelections: dto.costumeSelections, costumeHold: dto.costumeHold };
}

/** Lấy thông tin chi tiết booking kỷ yếu theo mã đơn sau khi kiểm tra quyền truy cập. */
export async function getYearbookBookingById(user: SqlActor, bookingId: string) {
  return readSql(async (unit) => {
    const row = await loadYearbook(unit, bookingId);
    await yearbookAccess(unit, row, user);
    return bookingRecordDto(unit, row, user);
  });
}

/** Tìm và xác thực đơn kỷ yếu đang mở link tự nhập học sinh theo hash của token (hoặc ném 404). */
async function findMemberIntake(unit: SqlUnit, token: string, lock = false) {
  requireState(
    token.length >= 32 && token.length <= 128,
    'Liên kết nhập học sinh không khả dụng.',
    404,
  );
  const found = await findMemberIntakeOrderId(unit, digest(token));
  requireState(found, 'Liên kết nhập học sinh không khả dụng.', 404);
  const row = await loadYearbook(unit, String(found!.order_id), lock),
    quote = await yearbookQuote(unit, row.id),
    schedule = await findYearbookSchedule(unit, row.id);
  requireState(
    row.member_entry_opened &&
      row.intake_status === 'approved' &&
      canCollectYearbookMembers(row, quote.current, schedule),
    'Liên kết nhập học sinh không khả dụng.',
    404,
  );
  return row;
}

/** Lấy thông tin gói, lớp và trang phục cho trang tự nhập danh sách học sinh qua token. */
export async function getMemberIntakeContext(token: string) {
  return readSql(async (unit) => {
    const row = await findMemberIntake(unit, token);
    return {
      bookingTitle: row.class_name || row.contact_name,
      packageName: row.packageSnapshot.name,
      requestedMembers: row.members_count,
      allowedCostumes: await allowedYearbookCostumes(unit, row),
    };
  });
}

/** Lưu thông tin học sinh tự nộp qua token và tăng version workflow nếu roster có thay đổi. */
export async function submitMemberIntake(
  currentActor: SqlActor,
  token: string,
  body: Record<string, any>,
) {
  await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor),
      row = await findMemberIntake(unit, token, true);
    if (await submitYearbookMember(unit, row, body)) {
      await advanceVersion(unit, row.id, row.version);
      await updateYearbookOrder(unit, row.id, {
        workflow_updated_at: new Date(),
      });
      await yearbookEvent(
        unit,
        row,
        'member.submit',
        'Một học sinh đã gửi thông tin.',
        'client',
        user,
      );
    }
  }, true);
}
