import {
  entityId,
  externalAliases,
  integer,
  json,
  readJson,
  readSql,
  runThrottledExpiry,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { advanceVersion, claimCommand, commandKey, digest } from '../../mysql/commands';
import { lockActor } from '../accounts/accounts.service';
import { packageDto, text, vietnamDate } from '../catalog/catalog';
import { enqueueServiceEmail } from '../notifications/email';
import { isOperator } from '../sale/salePolicy';
import { expireYearbookBookings, runYearbookAction } from './yearbookActions';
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
import {
  allowedYearbookCostumes,
  loadYearbook,
  yearbookAccess,
  yearbookDto,
  yearbookEvent,
  yearbookQuote,
  type YearbookRow,
  yearbookStageSql,
} from './yearbookStore';

export { confirmYearbookOrder, expireYearbookBookings };

function requireState(ok: unknown, message: string, status = 409): asserts ok {
  if (!ok) throw new SqlProblem(status, message);
}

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

async function bookingRecordDto(unit: SqlUnit, row: YearbookRow, user: SqlActor) {
  const dto = await yearbookDto(unit, row, user),
    access = await yearbookAccess(unit, row, user),
    holds = await unit.rows(
      "SELECT * FROM costume_reservations WHERE order_id=? AND phase='intake' ORDER BY id",
      [row.id],
    );
  return {
    ...dto.booking,
    client: await unit.external('users', row.client_id, 'users'),
    package: await unit.external('yearbook_packages', row.package_id, 'packages'),
    packageSnapshot: row.packageSnapshot,
    students: row.intakeStudents,
    reviewNote: row.review_note || '',
    assignedPhotographer: dto.workflow.assignedPhotographer,
    assignedSupportPhotographers: dto.workflow.assignedSupportPhotographers,
    events: (
      await unit.rows(
        "SELECT * FROM order_events WHERE order_id=? AND source='booking' AND audience=? ORDER BY occurred_at,id",
        [row.id, access.admin ? 'admin' : 'client'],
      )
    ).map((event) => ({
      _id: String(event.id),
      audience: event.audience,
      message: event.message,
      at: event.occurred_at,
    })),
    costumeSelections: await Promise.all(
      holds.map(async (hold) => ({
        costumeId: await unit.external('costumes', hold.costume_id, 'costumes'),
        name: hold.name_snapshot || '',
        typeId: hold.type_id_snapshot || undefined,
        typeName: hold.type_name_snapshot || '',
        size: hold.size,
        quantity: hold.quantity,
      })),
    ),
    costumeHold: holds[0]
      ? {
          status:
            holds[0].status === 'temporary' && +new Date(holds[0].expires_at) <= Date.now()
              ? 'expired'
              : holds[0].status,
          receiveDate: holds[0].receive_date,
          returnDate: holds[0].return_date,
          expiresAt: holds[0].expires_at,
          releasedAt: holds[0].released_at,
          releaseReason: holds[0].release_reason,
        }
      : null,
  };
}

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
    where.push(yearbookStageSql() + '=?');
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
  const from =
    'FROM orders o JOIN yearbook_orders y ON y.order_id=o.id LEFT JOIN schedules s ON s.order_id=o.id LEFT JOIN quotes q ON q.order_id=o.id AND q.is_current=1 JOIN yearbook_packages pkg ON pkg.id=y.package_id LEFT JOIN order_changes change_row ON change_row.order_id=o.id AND change_row.is_current=1 WHERE ' +
    where.join(' AND ');
  const total = Number((await unit.one('SELECT COUNT(*) AS total ' + from, values))!.total);
  const rows = await unit.rows(
    `SELECT o.*,y.*,s.shoot_date,s.start_at AS confirmed_start,s.end_at AS confirmed_end,s.legacy_start_time,s.legacy_end_time,q.proposed_schedule,pkg.details,${yearbookStageSql()} AS stage,
    COALESCE((SELECT SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END) FROM payments p WHERE p.order_id=o.id),0) AS net_received,
    CASE WHEN y.package_reservation_status='expired' THEN 0 WHEN change_row.status='applied' AND change_row.final_payable IS NOT NULL THEN change_row.final_payable ELSE COALESCE((SELECT SUM(l.quantity*l.unit_price) FROM quote_lines l WHERE l.quote_id=q.id),0) END AS payable
    ${from} ORDER BY o.updated_at DESC,o.id DESC LIMIT ? OFFSET ?`,
    [...values, limit, (page - 1) * limit],
  );
  const crew = rows.length
    ? await unit.rows(
        `SELECT c.order_id,c.role,u.id,u.name,u.username FROM order_crew c JOIN users u ON u.id=c.user_id WHERE c.order_id IN (${rows.map(() => '?').join(',')}) AND c.phase='assigned' ORDER BY c.id`,
        rows.map((row) => row.id),
      )
    : [];
  const orderIds = await externalAliases(
    unit,
    'orders',
    rows.map((row) => String(row.id)),
    'bookings',
  );
  const userIds = await externalAliases(
    unit,
    'users',
    [...rows.map((row) => String(row.client_id)), ...crew.map((person) => String(person.id))],
    'users',
  );
  const data = rows.map((row) => {
    const snapshot = readJson<Record<string, any>>(row.package_snapshot, {}),
      details = readJson<Record<string, any>>(row.details, {}),
      proposed = readJson<Record<string, any>>(row.proposed_schedule, {}),
      team = crew.filter((person) => String(person.order_id) === String(row.id));
    const person = (value: any) =>
      value
        ? {
            _id: userIds.get(String(value.id))!,
            name: value.name || value.username,
            username: value.username,
          }
        : null;
    const lead = team.find((value) => value.role === 'lead'),
      image = details.gallery?.[0]?.id,
      net = integer(row.net_received),
      payable = integer(row.payable);
    return {
      _id: orderIds.get(String(row.id))!,
      bookingId: orderIds.get(String(row.id))!,
      service: 'yearbook',
      type: 'yearbook',
      clientId: userIds.get(String(row.client_id))!,
      contactName: row.contact_name,
      phone: row.phone,
      packageName: snapshot.name || '',
      className: row.class_name,
      school: row.school,
      startAt: row.requested_start_at,
      endAt: row.requested_end_at,
      shootDate: row.shoot_date || proposed.shootDate || row.requested_start_at,
      startTime: row.confirmed_start
        ? new Date(+new Date(row.confirmed_start) + 25200000).toISOString().slice(11, 16)
        : row.legacy_start_time || proposed.startTime,
      updatedAt: row.workflow_updated_at || row.updated_at,
      createdAt: row.created_at,
      bookingStatus: row.intake_status,
      status: row.intake_status,
      lifecycle: row.lifecycle || 'intake',
      orderStage: row.stage,
      shootWindow:
        row.confirmed_start && row.confirmed_end
          ? {
              startAt: new Date(row.confirmed_start).toISOString(),
              endAt: new Date(row.confirmed_end).toISOString(),
            }
          : null,
      progressStatus: row.progress_status,
      version: row.version,
      assignedPhotographer: person(lead),
      assignedSupportPhotographers: team.filter((value) => value.role === 'support').map(person),
      packageReservation: row.package_reservation_status
        ? { status: row.package_reservation_status, expiresAt: row.package_reservation_expires_at }
        : null,
      thumbnailUrl: image ? '/api/media/packages/' + encodeURIComponent(image) : undefined,
      ...(isOperator(user) || String(row.client_id) === user.sqlId
        ? {
            payment: {
              netReceived: net,
              totalDue: Math.max(0, payable - net),
              refundDue: Math.max(0, net - payable),
            },
          }
        : {}),
    };
  });
  return { data, pagination: { total, page, limit } };
}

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
    const prior = await unit.one(
      "SELECT id,creation_fingerprint FROM orders WHERE service_type='yearbook' AND client_id=? AND creation_key=?",
      [user.sqlId, key],
    );
    if (prior) {
      requireState(
        prior.creation_fingerprint === fingerprint,
        'Mã gửi yêu cầu đã được dùng cho nội dung khác.',
      );
      return { id: await unit.external('orders', prior.id, 'bookings'), created: false };
    }
  }
  const packageId = await unit.resolve('yearbook_packages', packageValue, ['packages']),
    pkg = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [packageId]);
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
  const id = await unit.insert('orders', {
    service_type: 'yearbook',
    client_id: user.sqlId,
    creation_key: key || null,
    creation_fingerprint: fingerprint,
    contact_name: contactName,
    phone,
    note,
    version: 0,
    created_at: new Date(),
    updated_at: new Date(),
  });
  await unit.execute(
    'INSERT INTO yearbook_orders(order_id,package_id,package_snapshot,agreement_snapshot,intake_students_snapshot,members_count,class_name,school,requested_start_at,requested_end_at,location,intake_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      id,
      packageId,
      json(snapshot),
      json(agreement),
      json(students),
      members,
      className,
      school,
      start,
      end,
      location,
      'pending',
    ],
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
      const costume = await unit.one(
        'SELECT c.name,c.costume_type_id,t.name AS type_name,c.item_kind FROM costumes c JOIN costume_types t ON t.id=c.costume_type_id WHERE c.id=?',
        [item.costumeId],
      );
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
      await unit.insert('costume_reservations', {
        order_id: id,
        costume_id: item.costumeId,
        size: item.size,
        quantity: item.quantity,
        receive_date: item.receiveDate,
        return_date: item.returnDate,
        phase: 'intake',
        status: 'temporary',
        expires_at: new Date(Date.now() + 15 * 60000),
        name_snapshot: costume!.name,
        type_id_snapshot: await unit.external(
          'costume_types',
          costume!.costume_type_id,
          'costumetypes',
        ),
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

export async function listYearbookWorkflows(user: SqlActor, query: Record<string, any>) {
  await runThrottledExpiry('yearbook-bookings', () => expireYearbookBookings());
  return readSql((unit) => yearbookFeed(unit, user, query));
}

export async function listYearbookNotifications(user: SqlActor) {
  const admin = isOperator(user);
  return readSql(async (unit) => {
    const events = await unit.rows(
      `SELECT e.*,o.client_id FROM order_events e JOIN orders o ON o.id=e.order_id WHERE o.service_type='yearbook' AND e.audience=?${admin ? '' : ' AND o.client_id=?'} ORDER BY e.occurred_at DESC,e.id DESC LIMIT 100`,
      [admin ? 'admin' : 'client', ...(admin ? [] : [user.sqlId])],
    );
    return Promise.all(
      events.map(async (event) => ({
        _id: String(event.id),
        bookingId: await unit.external('orders', event.order_id, 'bookings'),
        message: event.message,
        at: event.occurred_at,
        unread: +new Date(event.occurred_at) > +(user.notificationReadAt || 0),
      })),
    );
  });
}

export async function markYearbookNotificationsRead(currentActor: SqlActor, rawAt: unknown) {
  const at = new Date(String(rawAt));
  requireState(
    typeof rawAt === 'string' && Number.isFinite(+at) && +at <= Date.now(),
    'Thời điểm không hợp lệ.',
    400,
  );
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1, 6]);
    await unit.execute(
      'UPDATE users SET notification_read_at=GREATEST(COALESCE(notification_read_at,?),?) WHERE id=?',
      [at, at, currentActor.sqlId],
    );
  });
}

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

export async function getYearbookWorkflowById(user: SqlActor, id: string) {
  await runThrottledExpiry('yearbook-bookings', () => expireYearbookBookings());
  return readSql(async (unit) => yearbookDto(unit, await loadYearbook(unit, id), user));
}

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
        dedupeKey: `${await unit.external('orders', row.id, 'bookings')}:${user._id}:${key}`,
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
      schedule = await unit.one('SELECT id FROM schedules WHERE order_id=?', [row.id]);
    requireState(
      row.intake_status === 'approved' &&
        !row.member_entry_opened &&
        canCollectYearbookMembers(row, quote.current, schedule),
      'Đóng liên kết nhập học sinh trước khi chỉnh sửa; danh sách chỉ sửa ở giai đoạn cho phép.',
    );
    await replaceYearbookRoster(unit, row, body.members, user.sqlId);
    await advanceVersion(unit, row.id, body.expectedVersion);
    await yearbookEvent(
      unit,
      row,
      'members.replace',
      'Người đại diện đã cập nhật danh sách học sinh.',
      'client',
      user,
    );
    return row.id;
  }, true);
  return readSql(async (unit) => yearbookDto(unit, await loadYearbook(unit, id), currentActor));
}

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
    await unit.update('yearbook_orders', 'order_id', row.id, {
      intake_status: status,
      review_note: note,
      reviewed_by: user.sqlId,
      reviewed_at: new Date(),
    });
    await unit.execute(
      "UPDATE costume_reservations SET status=?,expires_at=NULL,released_at=? WHERE order_id=? AND phase='intake' AND status IN ('temporary','approved')",
      [
        status === 'approved' ? 'approved' : 'released',
        status === 'approved' ? null : new Date(),
        row.id,
      ],
    );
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

export async function releaseYearbookCostumeHold(
  currentActor: SqlActor,
  bookingId: string,
  rawNote: unknown,
) {
  const note = text(rawNote, 2000);
  const row = await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1]),
      row = await loadYearbook(unit, bookingId, true);
    const affected = await unit.execute(
      "UPDATE costume_reservations SET status='released',released_at=UTC_TIMESTAMP(3),release_reason=? WHERE order_id=? AND phase='intake' AND status IN ('temporary','approved')",
      [note, row.id],
    );
    requireState(affected, 'Không có giữ trang phục hiện hành để bỏ giữ.');
    await yearbookEvent(unit, row, 'costume.release', note, 'client', user, 'booking');
    return row;
  }, true);
  const dto = await readSql((unit) => bookingRecordDto(unit, row, currentActor));
  return { costumeSelections: dto.costumeSelections, costumeHold: dto.costumeHold };
}

export async function getYearbookBookingById(user: SqlActor, bookingId: string) {
  return readSql(async (unit) => {
    const row = await loadYearbook(unit, bookingId);
    await yearbookAccess(unit, row, user);
    return bookingRecordDto(unit, row, user);
  });
}

async function findMemberIntake(unit: SqlUnit, token: string, lock = false) {
  requireState(
    token.length >= 32 && token.length <= 128,
    'Liên kết nhập học sinh không khả dụng.',
    404,
  );
  const found = await unit.one(
    'SELECT order_id FROM yearbook_orders WHERE member_entry_token_hash=? AND member_entry_opened=1',
    [digest(token)],
  );
  requireState(found, 'Liên kết nhập học sinh không khả dụng.', 404);
  const row = await loadYearbook(unit, String(found!.order_id), lock),
    quote = await yearbookQuote(unit, row.id),
    schedule = await unit.one('SELECT id FROM schedules WHERE order_id=?', [row.id]);
  requireState(
    row.member_entry_opened &&
      row.intake_status === 'approved' &&
      canCollectYearbookMembers(row, quote.current, schedule),
    'Liên kết nhập học sinh không khả dụng.',
    404,
  );
  return row;
}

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
      await unit.update('yearbook_orders', 'order_id', row.id, {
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
