import {
  externalAliases,
  integer,
  json,
  readJson,
  SqlProblem,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { isOperator } from '../sale/salePolicy';

export type YearbookRow = Record<string, any>;

/** Kiểm tra actor có role admin (role_id = 1) hay không. */
export const isYearbookAdmin = (user: SqlActor) => user.roles.some((role) => role === 1);

/** Load đơn từ orders + yearbook_orders (có thể FOR UPDATE), parse các snapshot JSON hoặc ném 404. */
export async function loadYearbook(
  unit: SqlUnit,
  value: unknown,
  lock = false,
): Promise<YearbookRow> {
  const id = await unit.resolve('orders', value, ['bookings', 'bookingworkflows']);
  const row = await unit.one(
    `SELECT o.*,y.* FROM orders o JOIN yearbook_orders y ON y.order_id=o.id WHERE o.id=? AND o.service_type='yearbook'${lock ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!row) throw new SqlProblem(404, 'Không tìm thấy booking');
  row.packageSnapshot = readJson(row.package_snapshot, {});
  row.agreement = readJson(row.agreement_snapshot, null);
  row.intakeStudents = readJson(row.intake_students_snapshot, []);
  return row;
}

/** Kiểm tra quyền truy cập của actor đối với đơn kỷ yếu (operator, owner hoặc assigned crew) hoặc ném 404. */
export async function yearbookAccess(unit: SqlUnit, row: YearbookRow, user: SqlActor) {
  const admin = isYearbookAdmin(user),
    owner = String(row.client_id) === user.sqlId;
  const assigned =
    user.roles.includes(3) &&
    !!(await unit.one(
      "SELECT id FROM order_crew WHERE order_id=? AND user_id=? AND phase IN ('assigned','resource') LIMIT 1",
      [row.id, user.sqlId],
    ));
  if (!isOperator(user) && !owner && !assigned) throw new SqlProblem(404, 'Không tìm thấy booking');
  return { admin, owner, assigned, operator: isOperator(user) };
}

/** Ghi một bản ghi sự kiện vào order_events cho đơn kỷ yếu (kèm tiền tố Sale nếu actor có role 7). */
export async function yearbookEvent(
  unit: SqlUnit,
  row: YearbookRow,
  action: string,
  message: string,
  audience = 'client',
  user?: SqlActor,
  source = 'workflow',
) {
  await unit.insert('order_events', {
    order_id: row.id,
    source,
    action,
    message: user?.roles.includes(7) ? `Sale ${user.name || user.username}: ${message}` : message,
    audience,
    actor_id: user?.sqlId || null,
    occurred_at: new Date(),
  });
}

/** Lấy báo giá hiện hành và lịch sử báo giá kèm các dòng chi tiết của đơn kỷ yếu. */
export async function yearbookQuote(unit: SqlUnit, orderId: string) {
  const rows = await unit.rows(
    'SELECT * FROM quotes WHERE order_id=? ORDER BY is_current DESC,version DESC,id DESC',
    [orderId],
  );
  const result: YearbookRow[] = [];
  for (const row of rows) {
    const lines = (
      await unit.rows(
        'SELECT label,quantity,unit_price FROM quote_lines WHERE quote_id=? ORDER BY position,id',
        [row.id],
      )
    ).map((line) => ({
      label: line.label,
      quantity: Number(line.quantity),
      unitPrice: integer(line.unit_price),
    }));
    result.push({
      ...row,
      _id: String(row.id),
      currency: row.currency,
      lines,
      total: lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0),
      depositRequired: integer(row.deposit_required),
      proposedSchedule: readJson(row.proposed_schedule, null),
      delivery: readJson(row.delivery_terms, {}),
      editingTerms: readJson(row.editing_terms, []),
      terms: readJson(row.terms, []),
      paymentInstructions: readJson(row.payment_instructions, {}),
      proposedAt: row.proposed_at,
      acceptedAt: row.accepted_at,
    });
  }
  return {
    current: result.find((row) => !!row.is_current) || null,
    history: result.filter((row) => !row.is_current),
  };
}

/** Lưu báo giá mới làm báo giá hiện hành và ghi các dòng chi tiết báo giá. */
export async function saveYearbookQuote(
  unit: SqlUnit,
  row: YearbookRow,
  quote: Record<string, any>,
  user: SqlActor,
  accepted = false,
  defaultPaymentInstructions: Record<string, any> = {},
) {
  const previous = await unit.one(
    'SELECT COALESCE(MAX(version),0) AS version FROM quotes WHERE order_id=?',
    [row.id],
  );
  await unit.execute('UPDATE quotes SET is_current=0 WHERE order_id=? AND is_current=1', [row.id]);
  const id = await unit.insert('quotes', {
    order_id: row.id,
    version: Number(previous!.version) + 1,
    is_current: true,
    currency: 'VND',
    deposit_required: quote.depositRequired,
    proposed_schedule: json(quote.proposedSchedule),
    delivery_terms: json(quote.delivery || {}),
    editing_terms: json(quote.editingTerms || []),
    terms: json(quote.terms || []),
    payment_instructions: json(quote.paymentInstructions || defaultPaymentInstructions),
    proposed_by: user.sqlId,
    proposed_at: new Date(),
    accepted_by: accepted ? row.client_id : null,
    accepted_at: accepted ? new Date(row.agreement?.acceptedAt || Date.now()) : null,
  });
  for (const [position, line] of quote.lines.entries())
    await unit.insert('quote_lines', {
      quote_id: id,
      position,
      label: line.label,
      quantity: line.quantity,
      unit_price: line.unitPrice,
    });
  return id;
}

/** Lấy danh sách giao dịch thanh toán và tổng hợp số tiền đã thu, đã hoàn của đơn. */
export async function yearbookPayments(unit: SqlUnit, id: string) {
  const rows = await unit.rows('SELECT * FROM payments WHERE order_id=? ORDER BY received_at,id', [
    id,
  ]);
  const entries = await Promise.all(
    rows.map(async (row) => ({
      _id: await unit.external('payments', row.id, 'bookingworkflows'),
      kind: row.kind,
      amount: integer(row.amount),
      method: row.method || undefined,
      reference: row.reference || undefined,
      source: row.source || undefined,
      receivedAt: row.received_at,
    })),
  );
  const totalReceived = entries.reduce(
      (sum, row) => sum + (row.kind !== 'refund' ? row.amount : 0),
      0,
    ),
    totalRefunded = entries.reduce((sum, row) => sum + (row.kind === 'refund' ? row.amount : 0), 0);
  return { entries, totalReceived, totalRefunded, netReceived: totalReceived - totalRefunded };
}

/** Lấy yêu cầu thay đổi hoặc hủy hiện hành cùng lịch sử thay đổi của đơn. */
export async function yearbookChanges(unit: SqlUnit, id: string) {
  const rows = await unit.rows(
    'SELECT * FROM order_changes WHERE order_id=? ORDER BY is_current DESC,id DESC',
    [id],
  );
  const result: YearbookRow[] = await Promise.all(
    rows.map(async (row) => ({
      ...row,
      _id: await unit.external('order_changes', row.id, 'bookingworkflows'),
      requested: readJson(row.requested, {}),
      proposed: readJson(row.proposed, {}),
      terms: readJson(row.terms, []),
      previousLifecycle: row.previous_lifecycle,
      finalPayable: row.final_payable === null ? undefined : integer(row.final_payable),
      refundDue: row.refund_due === null ? undefined : integer(row.refund_due),
      priceDelta: row.price_delta === null ? undefined : Number(row.price_delta),
      at: row.requested_at,
    })),
  );
  return {
    current: result.find((row) => !!row.is_current) || null,
    history: result.filter((row) => !row.is_current),
  };
}

/** Lấy danh sách học sinh hiện hành của đơn kỷ yếu hoặc fallback từ snapshot ban đầu. */
export async function yearbookRoster(unit: SqlUnit, row: YearbookRow) {
  if (!row.workflow_created_at)
    return row.intakeStudents.map((member: any, position: number) => ({
      ...member,
      _id: String(member._id || `intake-${position}`),
      contact: member.contact ?? member.phone ?? '',
      costumeSizes: [],
    }));
  const members = await unit.rows(
    'SELECT * FROM studentYearbook WHERE order_id=? ORDER BY position,id',
    [row.id],
  );
  const ids = members.map((member) => String(member.id));
  const workflowIds = await externalAliases(unit, 'studentYearbook', ids, 'bookingworkflows');
  const studentIds = await externalAliases(unit, 'studentYearbook', ids, 'students');
  return Promise.all(
    members.map(async (member) => ({
      _id: workflowIds.get(String(member.id))!,
      sqlId: member.id,
      studentId: member.class_id ? studentIds.get(String(member.id))! : null,
      name: member.name,
      gender: member.gender || undefined,
      contact: member.contact || '',
      height: member.height_cm === null ? undefined : Number(member.height_cm),
      weight: member.weight_kg === null ? undefined : Number(member.weight_kg),
      pantsSize: member.pants_size || '',
      shirtSize: member.shirt_size || '',
      notes: member.notes || '',
      requestId: member.request_id || undefined,
      requestFingerprint: member.request_fingerprint || undefined,
      costumeSizes: [],
    })),
  );
}

/** Lấy danh sách trang phục và size khả dụng thuộc các loại đi kèm gói kỷ yếu. */
export async function allowedYearbookCostumes(unit: SqlUnit, row: YearbookRow) {
  const ids: string[] = [];
  for (const value of row.packageSnapshot.costumeIds || [])
    ids.push(await unit.resolve('costume_types', String(value), ['costumetypes']));
  if (!ids.length) return [];
  const rows = await unit.rows(
    `SELECT c.id,c.name FROM costumes c WHERE costume_type_id IN (${ids.map(() => '?').join(',')}) ORDER BY c.name,c.id`,
    ids,
  );
  if (!rows.length) return [];
  const costumeIds = await externalAliases(
    unit,
    'costumes',
    rows.map((costume) => String(costume.id)),
    'costumes',
  );
  const sizes = await unit.rows<{ costume_id: string; size: string }>(
    `SELECT DISTINCT costume_id,size FROM costume_inventory WHERE costume_id IN (${rows.map(() => '?').join(',')}) AND \`condition\`='good' AND quantity>0 ORDER BY size`,
    rows.map((costume) => costume.id),
  );
  return rows.map((costume) => ({
    costumeId: costumeIds.get(String(costume.id))!,
    name: costume.name,
    sizes: sizes
      .filter((value) => String(value.costume_id) === String(costume.id))
      .map((value) => value.size),
  }));
}

/** Lấy danh sách ảnh thuộc một lần bàn giao của đơn kỷ yếu. */
export async function findYearbookDeliveryItems(unit: SqlUnit, deliveryId: string) {
  return unit.rows(
    'SELECT i.*,u.name,u.width,u.height,u.original_photo_id,a.drive_metadata,a.version AS photo_version FROM delivery_items i LEFT JOIN uploaded_delivery_files u ON u.id=i.uploaded_file_id LEFT JOIN album_photos a ON a.id=i.album_photo_id WHERE i.delivery_id=? ORDER BY i.position,i.id',
    [deliveryId],
  );
}

/** Tìm bản ghi lịch chụp theo mã đơn kỷ yếu. */
export async function findYearbookSchedule(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM schedules WHERE order_id=?', [orderId]);
}

/** Query và lock (FOR UPDATE) bản ghi schedules theo order_id trong transaction. */
export async function findScheduleForUpdate(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM schedules WHERE order_id=? FOR UPDATE', [orderId]);
}

/** Lấy toàn bộ sự kiện nhật ký của đơn theo thứ tự thời gian. */
export async function findYearbookEvents(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM order_events WHERE order_id=? ORDER BY occurred_at,id', [
    orderId,
  ]);
}

/** Lấy danh sách sự kiện giai đoạn booking theo đối tượng người xem. */
export async function findYearbookBookingEvents(unit: SqlUnit, orderId: string, audience: string) {
  return unit.rows(
    "SELECT * FROM order_events WHERE order_id=? AND source='booking' AND audience=? ORDER BY occurred_at,id",
    [orderId, audience],
  );
}

/** Lấy danh sách thành viên ekip kèm thông tin người dùng được gắn cho đơn. */
export async function findYearbookCrewWithUsers(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT c.*,u.name,u.username FROM order_crew c JOIN users u ON u.id=c.user_id WHERE c.order_id=? ORDER BY CASE c.phase WHEN 'resource' THEN 0 WHEN 'assigned' THEN 1 ELSE 2 END,c.id",
    [orderId],
  );
}

/** Lấy danh sách các phiên bản bàn giao ảnh của đơn. */
export async function findYearbookDeliveries(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM deliveries WHERE order_id=? ORDER BY version', [orderId]);
}

/** Lấy danh sách yêu cầu chỉnh sửa ảnh của đơn kỷ yếu. */
export async function findYearbookRevisions(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT * FROM revision_requests WHERE order_id=? AND kind='yearbook' ORDER BY id",
    [orderId],
  );
}

/** Lấy đánh giá dịch vụ của khách hàng theo mã đơn. */
export async function findYearbookFeedback(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM feedback WHERE order_id=?', [orderId]);
}

/** Lấy các costume_reservations đang active ở phase 'workflow' (chưa released/expired). */
export async function findYearbookWorkflowCostumes(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT * FROM costume_reservations WHERE order_id=? AND phase='workflow' AND status NOT IN ('released','expired') ORDER BY id",
    [orderId],
  );
}

/** Lấy danh sách costume_reservations ở phase 'intake' của đơn. */
export async function findYearbookIntakeHolds(unit: SqlUnit, orderId: string) {
  return unit.rows(
    "SELECT * FROM costume_reservations WHERE order_id=? AND phase='intake' ORDER BY id",
    [orderId],
  );
}

/** Query danh sách đơn kỷ yếu phân trang kèm tổng tiền, crew phase 'assigned' và external ID. */
export async function queryYearbookFeed(
  unit: SqlUnit,
  params: {
    whereSql: string;
    values: unknown[];
    stageSql: string;
    page: number;
    limit: number;
  },
) {
  const from =
    'FROM orders o JOIN yearbook_orders y ON y.order_id=o.id LEFT JOIN schedules s ON s.order_id=o.id LEFT JOIN quotes q ON q.order_id=o.id AND q.is_current=1 JOIN yearbook_packages pkg ON pkg.id=y.package_id LEFT JOIN order_changes change_row ON change_row.order_id=o.id AND change_row.is_current=1 WHERE ' +
    params.whereSql;
  const total = Number((await unit.one('SELECT COUNT(*) AS total ' + from, params.values))!.total);
  const rows = await unit.rows(
    `SELECT o.*,y.*,s.shoot_date,s.start_at AS confirmed_start,s.end_at AS confirmed_end,s.legacy_start_time,s.legacy_end_time,q.proposed_schedule,pkg.details,${params.stageSql} AS stage,
    COALESCE((SELECT SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END) FROM payments p WHERE p.order_id=o.id),0) AS net_received,
    EXISTS(SELECT 1 FROM payments pm WHERE pm.order_id=o.id AND pm.source='manual' AND pm.method IN ('cash','other') AND pm.kind IN ('deposit','balance')) AS has_manual_cash,
    CASE WHEN y.package_reservation_status='expired' THEN 0 WHEN change_row.status='applied' AND change_row.final_payable IS NOT NULL THEN change_row.final_payable ELSE COALESCE((SELECT SUM(l.quantity*l.unit_price) FROM quote_lines l WHERE l.quote_id=q.id),0) END AS payable
    ${from} ORDER BY o.updated_at DESC,o.id DESC LIMIT ? OFFSET ?`,
    [...params.values, params.limit, (params.page - 1) * params.limit],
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
  return { total, rows, crew, orderIds, userIds };
}

/** Lấy tối đa 100 thông báo gần nhất của dịch vụ kỷ yếu (và thông báo đột xuất đơn concept của khách) theo quyền người dùng. */
export async function findYearbookNotifications(unit: SqlUnit, admin: boolean, userId: string) {
  const events = admin
    ? await unit.rows(
        `SELECT e.*,o.client_id,o.service_type FROM order_events e JOIN orders o ON o.id=e.order_id WHERE o.service_type='yearbook' AND e.audience='admin' ORDER BY e.occurred_at DESC,e.id DESC LIMIT 100`,
        [],
      )
    : await unit.rows(
        `SELECT e.*,o.client_id,o.service_type FROM order_events e JOIN orders o ON o.id=e.order_id WHERE o.client_id=? AND ((o.service_type='yearbook' AND e.audience='client') OR (o.service_type='concept' AND e.action IN ('photographer-emergency','swap-photographer','emergency-refund'))) ORDER BY e.occurred_at DESC,e.id DESC LIMIT 100`,
        [userId],
      );
  const bookingIds = await Promise.all(
    events.map((event) =>
      unit.external(
        'orders',
        event.order_id,
        event.service_type === 'concept' ? 'conceptorders' : 'bookings',
      ),
    ),
  );
  return { events, bookingIds };
}

/** Cập nhật mốc thời gian đã đọc thông báo của người dùng nếu mới hơn hiện tại. */
export async function markYearbookNotificationsReadAt(unit: SqlUnit, userId: string, at: Date) {
  await unit.execute(
    'UPDATE users SET notification_read_at=GREATEST(COALESCE(notification_read_at,?),?) WHERE id=?',
    [at, at, userId],
  );
}

/** Tìm đơn kỷ yếu đã tạo trước đó theo client_id và creation_key để kiểm tra idempotency. */
export async function findPriorYearbookOrder(unit: SqlUnit, clientId: string, key: string) {
  return unit.one(
    "SELECT id,creation_fingerprint FROM orders WHERE service_type='yearbook' AND client_id=? AND creation_key=?",
    [clientId, key],
  );
}

/** Resolve external ID gói chụp và lấy bản ghi từ yearbook_packages. */
export async function findYearbookPackageByExternalId(unit: SqlUnit, packageValue: string) {
  const packageId = await unit.resolve('yearbook_packages', packageValue, ['packages']);
  const pkg = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [packageId]);
  return { packageId, pkg };
}

/** Insert bản ghi mới vào orders và yearbook_orders (intake_status='pending', version=0). */
export async function insertYearbookOrder(
  unit: SqlUnit,
  order: {
    client_id: string;
    creation_key: string | null;
    creation_fingerprint: string;
    contact_name: string;
    phone: string;
    note: string;
  },
  yearbook: {
    packageId: string;
    snapshot: Record<string, any>;
    agreement: Record<string, any> | null;
    students: Record<string, any>[];
    members: number;
    className: string;
    school: string;
    start: Date;
    end: Date;
    location: string;
  },
) {
  const id = await unit.insert('orders', {
    service_type: 'yearbook',
    client_id: order.client_id,
    creation_key: order.creation_key,
    creation_fingerprint: order.creation_fingerprint,
    contact_name: order.contact_name,
    phone: order.phone,
    note: order.note,
    version: 0,
    created_at: new Date(),
    updated_at: new Date(),
  });
  await unit.execute(
    'INSERT INTO yearbook_orders(order_id,package_id,package_snapshot,agreement_snapshot,intake_students_snapshot,members_count,class_name,school,requested_start_at,requested_end_at,location,intake_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    [
      id,
      yearbook.packageId,
      json(yearbook.snapshot),
      json(yearbook.agreement),
      json(yearbook.students),
      yearbook.members,
      yearbook.className,
      yearbook.school,
      yearbook.start,
      yearbook.end,
      yearbook.location,
      'pending',
    ],
  );
  return id;
}

/** Lấy thông tin trang phục kèm tên loại và phân loại mặt hàng theo ID. */
export async function findCostumeWithType(unit: SqlUnit, costumeId: string) {
  return unit.one(
    'SELECT c.name,c.costume_type_id,t.name AS type_name,c.item_kind FROM costumes c JOIN costume_types t ON t.id=c.costume_type_id WHERE c.id=?',
    [costumeId],
  );
}

/** Tạo costume_reservations tạm thời (phase='intake', status='temporary') cho đơn kỷ yếu. */
export async function insertIntakeCostumeReservation(
  unit: SqlUnit,
  data: {
    order_id: string;
    costume_id: string;
    size: string;
    quantity: number;
    receive_date: string;
    return_date: string;
    expires_at: Date;
    name_snapshot: string;
    costume_type_id: string;
    type_name_snapshot: string;
  },
) {
  await unit.insert('costume_reservations', {
    order_id: data.order_id,
    costume_id: data.costume_id,
    size: data.size,
    quantity: data.quantity,
    receive_date: data.receive_date,
    return_date: data.return_date,
    phase: 'intake',
    status: 'temporary',
    expires_at: data.expires_at,
    name_snapshot: data.name_snapshot,
    type_id_snapshot: await unit.external('costume_types', data.costume_type_id, 'costumetypes'),
    type_name_snapshot: data.type_name_snapshot,
  });
}

/** Cập nhật các trường dữ liệu của bảng yearbook_orders theo mã đơn. */
export async function updateYearbookOrder(
  unit: SqlUnit,
  orderId: string,
  values: Record<string, any>,
) {
  await unit.update('yearbook_orders', 'order_id', orderId, values);
}

/** Cập nhật costume_reservations phase 'intake' sang 'approved' hoặc 'released' khi review đơn. */
export async function updateIntakeCostumeReservationsOnReview(
  unit: SqlUnit,
  orderId: string,
  status: string,
) {
  await unit.execute(
    "UPDATE costume_reservations SET status=?,expires_at=NULL,released_at=? WHERE order_id=? AND phase='intake' AND status IN ('temporary','approved')",
    [
      status === 'approved' ? 'approved' : 'released',
      status === 'approved' ? null : new Date(),
      orderId,
    ],
  );
}

/** Chuyển costume_reservations phase 'intake' sang 'released' và lưu release_reason. */
export async function releaseIntakeCostumeHold(unit: SqlUnit, orderId: string, note: string) {
  return unit.execute(
    "UPDATE costume_reservations SET status='released',released_at=UTC_TIMESTAMP(3),release_reason=? WHERE order_id=? AND phase='intake' AND status IN ('temporary','approved')",
    [note, orderId],
  );
}

/** Tìm order_id đang mở link tự nhập học sinh theo token hash (member_entry_token_hash). */
export async function findMemberIntakeOrderId(unit: SqlUnit, tokenHash: string) {
  return unit.one(
    'SELECT order_id FROM yearbook_orders WHERE member_entry_token_hash=? AND member_entry_opened=1',
    [tokenHash],
  );
}

/** Tìm tài khoản quản trị viên mặc định đang hoạt động để gán phụ trách hệ thống. */
export async function defaultSuperadminUser(unit: SqlUnit) {
  const username = (process.env.SEED_ADMIN_USERNAME || 'superadmin').trim();
  const byUsername = await unit.one<{ id: string; name: string; username: string }>(
    'SELECT CAST(id AS CHAR) AS id, name, username FROM users WHERE username=? AND is_active=1 LIMIT 1',
    [username],
  );
  if (byUsername) return byUsername;
  return unit.one<{ id: string; name: string; username: string }>(
    'SELECT CAST(id AS CHAR) AS id, name, username FROM users WHERE role_id=1 AND is_active=1 ORDER BY id LIMIT 1',
  );
}

/** Thêm một bản ghi học sinh mới vào bảng studentYearbook. */
export async function insertStudentYearbook(unit: SqlUnit, values: Record<string, any>) {
  return unit.insert('studentYearbook', values);
}

/** Lưu external alias (namespace 'bookingworkflows') cho bản ghi studentYearbook. */
export async function rememberWorkflowStudentAlias(
  unit: SqlUnit,
  externalId: string,
  sqlId: string,
) {
  await unit.remember('bookingworkflows', externalId, 'studentYearbook', sqlId);
}

/** Tính tổng tiền đã thu ròng và thời điểm đặt cọc gần nhất của đơn. */
export async function getYearbookDepositStats(unit: SqlUnit, orderId: string) {
  return unit.one<{ net: number; last_at: Date | null }>(
    "SELECT COALESCE(SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) AS net, MAX(CASE WHEN kind='deposit' THEN received_at ELSE NULL END) AS last_at FROM payments WHERE order_id=?",
    [orderId],
  );
}

/** Thêm một bản ghi lớp học mới vào bảng classYearbook. */
export async function insertClassYearbook(unit: SqlUnit, values: Record<string, any>) {
  return unit.insert('classYearbook', values);
}

/** Liên kết lớp học với đơn kỷ yếu, danh sách học sinh và các giao dịch tài chính chưa gán lớp. */
export async function linkClassToYearbookOrder(unit: SqlUnit, orderId: string, classId: string) {
  await unit.update('yearbook_orders', 'order_id', orderId, { class_id: classId });
  await unit.execute('UPDATE studentYearbook SET class_id=? WHERE order_id=?', [classId, orderId]);
  await unit.execute(
    'UPDATE finance_transactions SET class_id=? WHERE order_id=? AND class_id IS NULL',
    [classId, orderId],
  );
}

/** Query và lock (FOR UPDATE) bản ghi classYearbook theo id trong transaction. */
export async function findClassYearbookForUpdate(unit: SqlUnit, classId: string) {
  return unit.one(
    'SELECT id,pipeline_stage,assigned_sale_id,selected_package_id,deposit_amount,deposit_date,activity_logs FROM classYearbook WHERE id=? FOR UPDATE',
    [classId],
  );
}

/** Cập nhật thông tin lớp học kỷ yếu theo mã lớp. */
export async function updateClassYearbook(
  unit: SqlUnit,
  classId: string,
  updates: Record<string, any>,
) {
  await unit.update('classYearbook', 'id', classId, updates);
}

/** Đồng bộ tổng sĩ số, số nam và số nữ của lớp học từ danh sách học sinh của đơn. */
export async function updateYearbookClassCounts(unit: SqlUnit, row: YearbookRow) {
  if (!row.class_id) return;
  const counts = await unit.one(
    "SELECT COUNT(*) AS total,COALESCE(SUM(gender='male'),0) AS total_male,COALESCE(SUM(gender='female'),0) AS total_female FROM studentYearbook WHERE order_id=?",
    [row.id],
  );
  await unit.update('classYearbook', 'id', row.class_id, {
    total: counts!.total,
    total_male: counts!.total_male,
    total_female: counts!.total_female,
    updated_at: new Date(),
  });
}

/** Resolve internal ID của studentYearbook từ external ID (bookingworkflows/students). */
export async function resolveStudentYearbookId(unit: SqlUnit, value: unknown) {
  return unit.resolve('studentYearbook', value, ['bookingworkflows', 'students']);
}

/** Cộng offset 1000000 vào position của studentYearbook để tránh trùng unique index khi reorder. */
export async function shiftStudentYearbookPositions(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE studentYearbook SET position=position+1000000 WHERE order_id=?', [
    orderId,
  ]);
}

/** Xóa một bản ghi học sinh khỏi đơn kỷ yếu. */
export async function deleteStudentYearbookMember(
  unit: SqlUnit,
  memberId: string,
  orderId: string,
) {
  await unit.execute('DELETE FROM studentYearbook WHERE id=? AND order_id=?', [memberId, orderId]);
}

/** Cập nhật thông tin của một học sinh trong bảng studentYearbook. */
export async function updateStudentYearbookMember(
  unit: SqlUnit,
  memberId: string,
  data: Record<string, any>,
) {
  await unit.update('studentYearbook', 'id', memberId, data);
}

/** Lấy request_fingerprint đã lưu trong studentYearbook theo order_id và request_id. */
export async function findStudentRequestFingerprint(
  unit: SqlUnit,
  orderId: string,
  requestId: string,
) {
  return unit.one(
    'SELECT request_fingerprint FROM studentYearbook WHERE order_id=? AND request_id=?',
    [orderId, requestId],
  );
}

/** Đếm số lượng học sinh hiện có của đơn kỷ yếu. */
export async function countStudentYearbookMembers(unit: SqlUnit, orderId: string) {
  return Number(
    (await unit.one('SELECT COUNT(*) AS n FROM studentYearbook WHERE order_id=?', [orderId]))!.n,
  );
}

/** Kiểm tra người dùng có phải là thợ chụp đang hoạt động hay không. */
export async function isActivePhotographer(unit: SqlUnit, userId: string) {
  return !!(await unit.one('SELECT id FROM users WHERE id=? AND role_id=3 AND is_active=1', [
    userId,
  ]));
}

/** Kiểm tra thợ chụp có bị trùng lịch, lịch bận hoặc giữ chỗ ở đơn khác trong khung giờ chụp. */
export async function findPhotographerBookingConflict(
  unit: SqlUnit,
  userId: string,
  orderId: string,
  start: Date,
  end: Date,
  windowStart: Date,
  windowEnd: Date,
  startDate: string,
  endDate: string,
) {
  const schedule = await unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_crew c ON c.schedule_id=s.id WHERE c.user_id=? AND (s.order_id IS NULL OR s.order_id<>?) AND s.status IN ('pending','confirmed','completed') AND ((s.start_at<? AND s.end_at>?) OR ((s.start_at IS NULL OR s.end_at IS NULL) AND s.shoot_date BETWEEN ? AND ?)) LIMIT 1",
    [userId, orderId, windowEnd, windowStart, startDate, endDate],
  );
  const block = await unit.one(
    'SELECT id FROM photographer_unavailability WHERE photographer_id=? AND start_at<? AND end_at>? LIMIT 1',
    [userId, end, start],
  );
  const packageHold = await unit.one(
    "SELECT id FROM order_crew WHERE user_id=? AND order_id<>? AND phase='package_hold' AND status='held' AND expires_at>UTC_TIMESTAMP(3) AND start_at<? AND end_at>? LIMIT 1",
    [userId, orderId, windowEnd, windowStart],
  );
  const concept = await unit.one(
    "SELECT c.order_id FROM concept_orders c JOIN order_crew r ON r.order_id=c.order_id AND r.phase='assigned' AND r.role='photographer' WHERE r.user_id=? AND c.order_id<>? AND (c.status='confirmed' OR (c.status='awaiting_deposit' AND c.reservation_status='held' AND c.reservation_expires_at>UTC_TIMESTAMP(3))) AND c.start_at<? AND c.end_at>? LIMIT 1",
    [userId, orderId, windowEnd, windowStart],
  );
  return !!(schedule || block || packageHold || concept);
}

/** Resolve danh sách internal user ID từ external ID. */
export async function resolveUserIds(unit: SqlUnit, values: unknown[]) {
  return Promise.all(values.map((value) => unit.resolve('users', value, ['users'])));
}

/** Thay thế danh sách order_crew của đơn theo phase (assigned, resource hoặc package_hold). */
export async function saveYearbookCrew(
  unit: SqlUnit,
  row: YearbookRow,
  ids: string[],
  phase = 'assigned',
  status: string | null = null,
  start?: Date,
  end?: Date,
  expires?: Date,
) {
  await unit.execute('DELETE FROM order_crew WHERE order_id=? AND phase=?', [row.id, phase]);
  for (const [index, id] of ids.entries())
    await unit.insert('order_crew', {
      order_id: row.id,
      user_id: id,
      role: phase === 'package_hold' ? 'photographer' : index === 0 ? 'lead' : 'support',
      phase,
      status,
      start_at: start || null,
      end_at: end || null,
      expires_at: expires || null,
    });
}

/** Resolve danh sách internal ID của costume_types từ external ID. */
export async function resolveCostumeTypeIds(unit: SqlUnit, values: string[]) {
  return Promise.all(values.map((id) => unit.resolve('costume_types', id, ['costumetypes'])));
}

/** Resolve internal ID của costumes từ external ID. */
export async function resolveCostumeId(unit: SqlUnit, value: unknown) {
  return unit.resolve('costumes', value, ['costumes']);
}

/** Lấy mã loại trang phục theo mã trang phục. */
export async function findCostumeTypeId(unit: SqlUnit, costumeId: string) {
  return unit.one('SELECT costume_type_id FROM costumes WHERE id=?', [costumeId]);
}

/** Tính tổng số lượng tồn kho tình trạng tốt theo mẫu trang phục và size. */
export async function sumGoodCostumeInventory(unit: SqlUnit, costumeId: string, size: string) {
  return Number(
    (await unit.one(
      "SELECT COALESCE(SUM(quantity),0) AS quantity FROM costume_inventory WHERE costume_id=? AND size=? AND `condition`='good'",
      [costumeId, size],
    ))!.quantity,
  );
}

/** Kiểm tra xung đột với lịch chụp cũ có gán trang phục nhưng chưa theo dõi theo size. */
export async function findLegacyScheduleCostumeConflict(
  unit: SqlUnit,
  costumeId: string,
  orderId: string,
  receiveDate: string,
  returnDate: string,
) {
  return unit.one(
    "SELECT s.id FROM schedules s JOIN schedule_costumes c ON c.schedule_id=s.id WHERE c.costume_id=? AND (s.order_id IS NULL OR s.order_id<>?) AND s.status IN ('pending','confirmed','completed') AND s.shoot_date BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM costume_reservations r WHERE r.schedule_id=s.id AND r.costume_id=c.costume_id) LIMIT 1",
    [costumeId, orderId, receiveDate, returnDate],
  );
}

/** Tìm các costume_reservations đang hiệu lực của đơn khác trùng costume_id, size và khoảng ngày. */
export async function findActiveCostumeHolds(
  unit: SqlUnit,
  costumeId: string,
  size: string,
  orderId: string,
  receiveDate: string,
  returnDate: string,
) {
  return unit.rows(
    "SELECT r.* FROM costume_reservations r WHERE r.costume_id=? AND r.size=? AND (r.order_id IS NULL OR r.order_id<>?) AND r.receive_date<=? AND r.return_date>=? AND (r.status IN ('approved','confirmed') OR (r.status IN ('temporary','held') AND r.expires_at>UTC_TIMESTAMP(3))) AND NOT(r.phase='workflow' AND EXISTS(SELECT 1 FROM costume_reservations p WHERE p.order_id=r.order_id AND p.phase='schedule' AND p.costume_id=r.costume_id AND p.size=r.size AND p.receive_date=r.receive_date AND p.return_date=r.return_date AND p.quantity=r.quantity AND p.status='confirmed'))",
    [costumeId, size, orderId, returnDate, receiveDate],
  );
}

/** Tạo mới hoặc cập nhật bản ghi lịch chụp cho đơn kỷ yếu. */
export async function upsertYearbookScheduleRecord(
  unit: SqlUnit,
  existing: Record<string, any> | null,
  orderId: string,
  data: Record<string, any>,
  bookedBy: string | null,
  notes: string,
) {
  const scheduleId =
    existing?.id ||
    (await unit.insert('schedules', {
      order_id: orderId,
      ...data,
      booked_by: bookedBy,
      notes,
      created_at: new Date(),
    }));
  if (existing) await unit.update('schedules', 'id', scheduleId, data);
  return String(scheduleId);
}

/** Thay thế danh sách thợ chụp gắn với bản ghi lịch chụp. */
export async function replaceScheduleCrew(unit: SqlUnit, scheduleId: string, ids: string[]) {
  await unit.execute('DELETE FROM schedule_crew WHERE schedule_id=?', [scheduleId]);
  for (const [index, id] of ids.entries())
    await unit.execute('INSERT INTO schedule_crew(schedule_id,user_id,role) VALUES (?,?,?)', [
      scheduleId,
      id,
      index === 0 ? 'lead' : 'support',
    ]);
}

/** Chuyển trạng thái giữ chỗ ekip theo gói từ held sang confirmed. */
export async function confirmHeldPackageCrew(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE order_crew SET status='confirmed' WHERE order_id=? AND phase='package_hold' AND status='held'",
    [orderId],
  );
}

/** Chuyển costume_reservations phase 'intake' sang 'transferred' và ghi nhận giữ trang phục theo lịch mới. */
export async function replaceScheduleCostumeReservations(
  unit: SqlUnit,
  orderId: string,
  scheduleId: string,
  costumes: Record<string, any>[],
) {
  await unit.execute(
    "UPDATE costume_reservations SET status='transferred',released_at=UTC_TIMESTAMP(3) WHERE order_id=? AND phase='intake' AND status IN ('temporary','approved')",
    [orderId],
  );
  await unit.execute(
    "DELETE FROM costume_reservations WHERE order_id=? AND phase IN ('workflow','schedule')",
    [orderId],
  );
  await unit.execute('DELETE FROM schedule_costumes WHERE schedule_id=?', [scheduleId]);
  for (const item of costumes) {
    await unit.insert('costume_reservations', {
      order_id: orderId,
      schedule_id: scheduleId,
      costume_id: item.costumeId,
      size: item.size,
      quantity: item.quantity,
      receive_date: item.receiveDate,
      return_date: item.returnDate,
      phase: 'workflow',
      status: 'confirmed',
    });
  }
  for (const costumeId of new Set(costumes.map((item) => item.costumeId)))
    await unit.execute('INSERT INTO schedule_costumes(schedule_id,costume_id) VALUES (?,?)', [
      scheduleId,
      costumeId,
    ]);
}

/** Load và lock (FOR UPDATE) đơn từ orders + yearbook_orders để xác nhận tài nguyên. */
export async function loadYearbookForConfirm(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT o.*,y.* FROM orders o JOIN yearbook_orders y ON y.order_id=o.id WHERE o.id=? FOR UPDATE',
    [orderId],
  );
}

/** Tính tổng số tiền thanh toán ròng (đã trừ hoàn tiền) của đơn. */
export async function getYearbookNetPaid(unit: SqlUnit, orderId: string) {
  return Number(
    (await unit.one(
      "SELECT COALESCE(SUM(CASE WHEN kind='refund' THEN -amount ELSE amount END),0) AS net FROM payments WHERE order_id=?",
      [orderId],
    ))!.net,
  );
}

/** Lấy danh sách user_id thợ chụp phase 'assigned' (lead trước, support sau). */
export async function findAssignedCrewIds(unit: SqlUnit, orderId: string) {
  return (
    await unit.rows(
      "SELECT user_id FROM order_crew WHERE order_id=? AND phase='assigned' ORDER BY CASE role WHEN 'lead' THEN 0 ELSE 1 END,id",
      [orderId],
    )
  ).map((item) => String(item.user_id));
}

/** Tìm và lock (FOR UPDATE) payment_requests loại 'balance' đang 'pending' mới nhất của đơn. */
export async function findActiveBalancePaymentRequest(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id,amount,expires_at,provider,mode,bank_code,bank_gateway,account_number FROM payment_requests WHERE order_id=? AND kind='balance' AND status='pending' ORDER BY id DESC LIMIT 1 FOR UPDATE",
    [orderId],
  );
}

/** Đánh dấu payment_requests thành 'void' theo id. */
export async function voidPaymentRequest(unit: SqlUnit, id: string) {
  await unit.update('payment_requests', 'id', id, { status: 'void' });
}

/** Cập nhật số lượng trên dòng báo giá gói (position = 0) khi danh sách học sinh vượt sĩ số ban đầu. */
export async function updatePackageQuoteLineQuantity(
  unit: SqlUnit,
  quoteId: string,
  quantity: number,
) {
  await unit.execute('UPDATE quote_lines SET quantity=? WHERE quote_id=? AND position=0', [
    quantity,
    quoteId,
  ]);
}

/** Tìm mã người dùng của thợ chính được phân công cho đơn. */
export async function findAssignedLeadCrew(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT user_id FROM order_crew WHERE order_id=? AND phase='assigned' AND role='lead'",
    [orderId],
  );
}

/** Kiểm tra đơn đã từng tạo yêu cầu thanh toán cọc hay chưa. */
export async function hasDepositPaymentRequest(unit: SqlUnit, orderId: string) {
  return !!(await unit.one(
    "SELECT id FROM payment_requests WHERE order_id=? AND kind='deposit' LIMIT 1",
    [orderId],
  ));
}

/** Tạo bản ghi phiên bản bàn giao ảnh mới cho đơn kỷ yếu. */
export async function insertYearbookDelivery(
  unit: SqlUnit,
  orderId: string,
  version: number,
  deliveryUrl: string | null,
  deliveredBy: string,
) {
  await unit.insert('deliveries', {
    order_id: orderId,
    version,
    delivery_url: deliveryUrl,
    source: null,
    delivered_by: deliveredBy,
    delivered_at: new Date(),
  });
}

/** Cập nhật đường dẫn bàn giao cho một phiên bản giao ảnh của đơn. */
export async function updateDeliveryUrl(
  unit: SqlUnit,
  orderId: string,
  version: number,
  deliveryUrl: string,
) {
  await unit.execute('UPDATE deliveries SET delivery_url=? WHERE order_id=? AND version=?', [
    deliveryUrl,
    orderId,
    version,
  ]);
}

/** Đánh dấu tất cả yêu cầu chỉnh sửa ảnh chưa xử lý của đơn kỷ yếu là đã giải quyết. */
export async function resolveYearbookRevisions(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE revision_requests SET resolved_at=UTC_TIMESTAMP(3),status='resolved' WHERE order_id=? AND kind='yearbook' AND resolved_at IS NULL",
    [orderId],
  );
}

/** Lấy fingerprint của command đã thực thi trong command_receipts theo scope và dedupe_key. */
export async function findCommandReceiptFingerprint(
  unit: SqlUnit,
  scope: string,
  dedupeKey: string,
) {
  return unit.one('SELECT fingerprint FROM command_receipts WHERE scope=? AND dedupe_key=?', [
    scope,
    dedupeKey,
  ]);
}

/** Lấy danh sách ID và vai trò của thợ chụp trong lịch chụp. */
export async function findScheduleCrewWithRoles(unit: SqlUnit, scheduleId: string) {
  return unit.rows(
    "SELECT user_id,role FROM schedule_crew WHERE schedule_id=? ORDER BY CASE role WHEN 'lead' THEN 0 ELSE 1 END,user_id",
    [scheduleId],
  );
}

/** Lấy danh sách ID thợ chụp thuộc một lịch chụp. */
export async function findScheduleCrewIds(unit: SqlUnit, scheduleId: string, ordered = false) {
  const sql = ordered
    ? "SELECT user_id FROM schedule_crew WHERE schedule_id=? ORDER BY CASE role WHEN 'lead' THEN 0 ELSE 1 END"
    : 'SELECT user_id FROM schedule_crew WHERE schedule_id=?';
  return (await unit.rows(sql, [scheduleId])).map((item) => String(item.user_id));
}

/** Đánh dấu báo giá đã được khách hàng chấp nhận kèm thời điểm xác nhận. */
export async function acceptQuoteRecord(unit: SqlUnit, quoteId: string, acceptedBy: string) {
  await unit.update('quotes', 'id', quoteId, {
    accepted_by: acceptedBy,
    accepted_at: new Date(),
  });
}

/** Tạo yêu cầu chỉnh sửa ảnh mới cho phiên bản bàn giao kỷ yếu. */
export async function insertRevisionRequest(
  unit: SqlUnit,
  orderId: string,
  deliveryVersion: number,
  note: string,
  requestedBy: string,
) {
  await unit.insert('revision_requests', {
    order_id: orderId,
    kind: 'yearbook',
    delivery_version: deliveryVersion,
    note,
    requested_by: requestedBy,
    requested_at: new Date(),
  });
}

/** Ghi nhận thời điểm khách hàng nghiệm thu một phiên bản bàn giao ảnh. */
export async function markDeliveryAccepted(unit: SqlUnit, orderId: string, version: number) {
  await unit.execute(
    'UPDATE deliveries SET accepted_at=UTC_TIMESTAMP(3) WHERE order_id=? AND version=?',
    [orderId, version],
  );
}

/** Kiểm tra đơn hàng đã có đánh giá phản hồi từ khách hay chưa. */
export async function hasFeedbackForOrder(unit: SqlUnit, orderId: string) {
  return !!(await unit.one('SELECT id FROM feedback WHERE order_id=?', [orderId]));
}

/** Lưu đánh giá phản hồi của khách hàng cho đơn hàng. */
export async function insertFeedback(
  unit: SqlUnit,
  data: {
    order_id: string;
    class_id: string | null;
    phone: string;
    rating: number;
    comment: string;
  },
) {
  await unit.insert('feedback', {
    ...data,
    is_read: false,
    submitted_at: new Date(),
    created_at: new Date(),
    updated_at: new Date(),
  });
}

/** Tắt is_current trên các order_changes trước đó của đơn. */
export async function clearCurrentOrderChanges(unit: SqlUnit, orderId: string) {
  await unit.execute('UPDATE order_changes SET is_current=0 WHERE order_id=? AND is_current=1', [
    orderId,
  ]);
}

/** Chèn một yêu cầu thay đổi hoặc hủy đơn mới vào bảng order_changes. */
export async function insertOrderChange(unit: SqlUnit, values: Record<string, any>) {
  await unit.insert('order_changes', values);
}

/** Cập nhật thông tin một bản ghi yêu cầu thay đổi đơn theo ID. */
export async function updateOrderChange(
  unit: SqlUnit,
  changeId: string,
  values: Record<string, any>,
) {
  await unit.update('order_changes', 'id', changeId, values);
}

/** Hủy lịch chụp, release costume_reservations và giải phóng package_hold ekip khi đơn bị hủy. */
export async function cancelYearbookOrderResources(unit: SqlUnit, orderId: string) {
  await unit.execute(
    "UPDATE schedules SET status='cancelled',updated_at=UTC_TIMESTAMP(3) WHERE order_id=?",
    [orderId],
  );
  await unit.execute(
    "UPDATE costume_reservations SET status='released',released_at=UTC_TIMESTAMP(3) WHERE order_id=? AND status IN ('temporary','held','approved','confirmed')",
    [orderId],
  );
  await unit.execute(
    "UPDATE order_crew SET status='released' WHERE order_id=? AND phase='package_hold' AND status='held'",
    [orderId],
  );
}

/** Lấy danh sách costume_reservations đã xác nhận ở phase 'workflow' của đơn. */
export async function findConfirmedWorkflowCostumes(unit: SqlUnit, orderId: string) {
  return (
    await unit.rows(
      "SELECT * FROM costume_reservations WHERE order_id=? AND phase='workflow' AND status IN ('confirmed','approved')",
      [orderId],
    )
  ).map((item) => ({
    costumeId: item.costume_id,
    size: item.size,
    quantity: item.quantity,
    receiveDate: item.receive_date,
    returnDate: item.return_date,
  }));
}

/** Tìm danh sách mã đơn kỷ yếu đang chờ duyệt hoặc giữ lịch tạm đã quá hạn. */
export async function findExpirableYearbookOrderIds(unit: SqlUnit, cutoff: Date, now: Date) {
  return unit.rows(
    "SELECT order_id FROM yearbook_orders WHERE (intake_status='pending' AND requested_start_at<?) OR (package_reservation_status='held' AND package_reservation_expires_at<=?)",
    [cutoff, now],
  );
}

/** Giải phóng giữ trang phục và đánh dấu hết hạn giữ ekip khi đơn quá hạn. */
export async function expireYearbookOrderResources(
  unit: SqlUnit,
  orderId: string,
  now: Date,
  reason: string,
) {
  await unit.execute(
    "UPDATE costume_reservations SET status='released',released_at=?,release_reason=? WHERE order_id=? AND status IN ('temporary','held','approved')",
    [now, reason, orderId],
  );
  await unit.execute(
    "UPDATE order_crew SET status='expired' WHERE order_id=? AND phase='package_hold' AND status='held'",
    [orderId],
  );
}

/** Lấy external ID công khai (namespace 'bookings') của đơn kỷ yếu từ orderId nội bộ. */
export async function externalOrderId(unit: SqlUnit, orderId: string) {
  return unit.external('orders', orderId, 'bookings');
}

/** Lấy external ID công khai (namespace 'users') của người dùng từ userId nội bộ. */
export async function externalUserId(unit: SqlUnit, userId: string) {
  return unit.external('users', userId, 'users');
}
