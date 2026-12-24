import { json, type SqlUnit } from '../../mysql/database';

/** Thêm bản ghi email vào bảng email_outbox (bỏ qua nếu trùng dedupe_key). */
export async function insertEmailOutbox(
  unit: SqlUnit,
  input: {
    kind: string;
    userId: string;
    orderId?: string;
    to: string;
    key: string;
    mode: string;
    namespace: string;
    message: Record<string, any>;
    event?: Record<string, any>;
  },
) {
  const now = new Date();
  return unit.execute(
    `INSERT INTO email_outbox (dedupe_key,kind,user_id,order_id,recipient,mode,payload,status,next_attempt_at,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,'pending',?,?,?) ON DUPLICATE KEY UPDATE dedupe_key=VALUES(dedupe_key)`,
    [
      input.key,
      input.kind,
      input.userId,
      input.orderId || null,
      input.to,
      input.mode,
      json({
        schemaVersion: 2,
        namespace: input.namespace,
        message: input.message,
        ...input.event,
      }),
      now,
      now,
      now,
    ],
  );
}

/** Lấy thông tin đơn hàng và khách hàng phục vụ gửi email thông báo dịch vụ. */
export async function findOrderClientForServiceEmail(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT o.service_type,o.client_id,u.name,u.username,u.email,u.email_verified_at,u.is_active FROM orders o JOIN users u ON u.id=o.client_id WHERE o.id=?',
    [orderId],
  );
}

/** Lấy lifecycle, hạn đặt cọc và agreement_snapshot của đơn kỷ yếu trong bảng yearbook_orders. */
export async function findYearbookApprovalSnapshot(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT lifecycle,package_reservation_expires_at,agreement_snapshot FROM yearbook_orders WHERE order_id=?',
    [orderId],
  );
}

/** Truy vấn bản ghi trong bảng orders theo ID. */
export async function findOrderById(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM orders WHERE id=?', [orderId]);
}

/** Lấy bản ghi chi tiết đơn hàng từ bảng dịch vụ tương ứng. */
export async function findOrderDetailByServiceTable(
  unit: SqlUnit,
  table: 'yearbook_orders' | 'concept_orders' | 'rental_orders',
  orderId: string,
) {
  return unit.one(`SELECT * FROM ${table} WHERE order_id=?`, [orderId]);
}

/** Lấy thông tin lịch chụp gắn với đơn hàng. */
export async function findScheduleByOrderId(unit: SqlUnit, orderId: string) {
  return unit.one('SELECT * FROM schedules WHERE order_id=?', [orderId]);
}

/** Lấy danh sách nhân sự trong ekip của lịch chụp kèm tên người dùng. */
export async function findScheduleCrewWithUsers(unit: SqlUnit, scheduleId: string) {
  return unit.rows(
    "SELECT c.user_id,c.role,u.name,u.username FROM schedule_crew c JOIN users u ON u.id=c.user_id WHERE c.schedule_id=? ORDER BY CASE c.role WHEN 'lead' THEN 0 ELSE 1 END,c.user_id",
    [scheduleId],
  );
}

/** Tìm báo giá hiện hành đã được khách hàng chấp nhận của đơn hàng. */
export async function findCurrentAcceptedQuote(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT * FROM quotes WHERE order_id=? AND is_current=1 AND accepted_at IS NOT NULL',
    [orderId],
  );
}

/** Tìm mã yêu cầu thay đổi đơn hàng đã áp dụng gần nhất. */
export async function findLatestAppliedOrderChangeId(unit: SqlUnit, orderId: string) {
  return unit.one(
    "SELECT id FROM order_changes WHERE order_id=? AND status='applied' ORDER BY accepted_at DESC,id DESC LIMIT 1",
    [orderId],
  );
}

/** Tìm người dùng đang hoạt động và đã xác minh email theo mã người dùng. */
export async function findActiveVerifiedUserById(unit: SqlUnit, userId: string) {
  return unit.one(
    'SELECT * FROM users WHERE id=? AND is_active=1 AND email_verified_at IS NOT NULL',
    [userId],
  );
}

/** Lock (FOR UPDATE) và lấy thông tin người dùng đang active để cập nhật xác minh email. */
export async function findActiveUserForUpdate(unit: SqlUnit, userId: string) {
  return unit.one('SELECT * FROM users WHERE id=? AND is_active=1 FOR UPDATE', [userId]);
}

/** Cập nhật các trường thông tin và mã xác minh email của người dùng. */
export async function updateUserEmailVerification(
  unit: SqlUnit,
  userId: string,
  values: Record<string, unknown>,
) {
  return unit.update('users', 'id', userId, values);
}

/** Claim và lock (FOR UPDATE SKIP LOCKED) job tiếp theo từ email_outbox bằng lease_token để gửi. */
export async function claimNextEmailOutboxJob(
  unit: SqlUnit,
  mode: string,
  namespace: string,
  lease: string,
  id?: string,
) {
  const row = await unit.one(
    `SELECT * FROM email_outbox WHERE mode=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.namespace'))=?
       AND JSON_EXTRACT(payload,'$.schemaVersion')=2 ${id ? 'AND id=?' : ''}
       AND ((status='pending' AND next_attempt_at<=UTC_TIMESTAMP(3)) OR (status='sending' AND locked_until<=UTC_TIMESTAMP(3)))
       ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED`,
    [mode, namespace, ...(id ? [id] : [])],
  );
  if (!row) return null;
  await unit.update('email_outbox', 'id', row.id, {
    status: 'sending',
    lease_token: lease,
    locked_until: new Date(Date.now() + 60000),
    attempts: row.attempts + 1,
    updated_at: new Date(),
  });
  return row;
}

/** Cập nhật trạng thái kết thúc và xóa lease_token cho job trong email_outbox. */
export async function finishEmailOutboxJob(
  unit: SqlUnit,
  jobId: string,
  lease: string,
  status: string,
  values: Record<string, unknown> = {},
) {
  const current = await unit.one(
    "SELECT id FROM email_outbox WHERE id=? AND lease_token=? AND status='sending' FOR UPDATE",
    [jobId, lease],
  );
  if (current)
    await unit.update('email_outbox', 'id', jobId, {
      status,
      lease_token: null,
      locked_until: null,
      updated_at: new Date(),
      ...values,
    });
}

/** Tìm người dùng đang hoạt động khớp với mã người dùng và địa chỉ email. */
export async function findActiveUserWithEmail(unit: SqlUnit, userId: string, email: string) {
  return unit.one('SELECT * FROM users WHERE id=? AND is_active=1 AND email=?', [userId, email]);
}

/** Tìm đơn hàng thuộc quyền sở hữu của khách hàng chỉ định. */
export async function findOrderForClient(unit: SqlUnit, orderId: string, clientId: string) {
  return unit.one('SELECT * FROM orders WHERE id=? AND client_id=?', [orderId, clientId]);
}

/** Kiểm tra trạng thái duyệt đơn kỷ yếu còn hiệu lực trước khi gửi email thông báo. */
export async function isYearbookApprovalStillValid(
  unit: SqlUnit,
  orderId: string,
  awaitingDeposit: boolean,
) {
  return !!(await unit.one(
    "SELECT order_id FROM yearbook_orders WHERE order_id=? AND intake_status='approved' AND lifecycle<>'cancelled' AND (?=0 OR (lifecycle='awaiting_deposit' AND package_reservation_expires_at>UTC_TIMESTAMP(3)))",
    [orderId, awaitingDeposit],
  ));
}

/** Kiểm tra delivery version ảnh bàn giao có còn là version hiện hành của đơn hàng hay không. */
export async function isPhotoDeliveryStillCurrent(
  unit: SqlUnit,
  serviceType: string,
  orderId: string,
  version: number,
) {
  const current =
    serviceType === 'yearbook'
      ? await unit.one(
          "SELECT order_id FROM yearbook_orders WHERE order_id=? AND delivery_version=? AND lifecycle IN ('delivered','accepted','completed')",
          [orderId, version],
        )
      : await unit.one(
          "SELECT a.order_id FROM albums a JOIN concept_orders c ON c.order_id=a.order_id WHERE a.order_id=? AND a.delivery_version=? AND a.status IN ('delivered','completed') AND c.status IN ('shot','completed')",
          [orderId, version],
        );
  return (
    !!current &&
    !!(await unit.one('SELECT id FROM deliveries WHERE order_id=? AND version=?', [
      orderId,
      version,
    ]))
  );
}

/** Ghi nhận first_attempt_at và bật cờ delivery_uncertain cho job đang gửi trong email_outbox. */
export async function stampEmailOutboxAttempt(
  unit: SqlUnit,
  jobId: string,
  lease: string,
  retryCutoff: Date,
) {
  return unit.execute(
    "UPDATE email_outbox SET first_attempt_at=COALESCE(first_attempt_at,UTC_TIMESTAMP(3)),delivery_uncertain=1 WHERE id=? AND lease_token=? AND status='sending' AND locked_until>UTC_TIMESTAMP(3) AND (first_attempt_at IS NULL OR first_attempt_at>?)",
    [jobId, lease, retryCutoff],
  );
}

/** Tìm các đơn chụp kỉ yếu đã chốt lịch chính thức có ngày chụp đúng bằng `shootDate` (YYYY-MM-DD). */
export async function findYearbookSchedulesForCrewReminder(unit: SqlUnit, shootDate: string) {
  return unit.rows(
    `SELECT o.id AS order_id, s.id AS schedule_id, s.shoot_date, s.start_at, s.end_at,
            s.legacy_start_time, s.legacy_end_time, s.location,
            y.class_name, y.school, y.members_count, y.package_snapshot
     FROM schedules s
     JOIN orders o ON o.id=s.order_id AND o.service_type='yearbook'
     JOIN yearbook_orders y ON y.order_id=o.id
     WHERE s.status='confirmed'
       AND s.shoot_date=?
       AND y.intake_status='approved'
       AND y.lifecycle='confirmed'`,
    [shootDate],
  );
}

/** Lấy danh sách ekip của lịch chụp kèm thông tin email và trạng thái xác minh. */
export async function findScheduleCrewWithEmail(unit: SqlUnit, scheduleId: string) {
  return unit.rows(
    `SELECT c.user_id, c.role, u.name, u.username, u.email, u.email_verified_at, u.is_active
     FROM schedule_crew c
     JOIN users u ON u.id=c.user_id
     WHERE c.schedule_id=?
     ORDER BY CASE c.role WHEN 'lead' THEN 0 ELSE 1 END, c.user_id`,
    [scheduleId],
  );
}

/** Kiểm tra nhắc lịch chụp kỉ yếu cho thợ vẫn còn hiệu lực trước khi gửi email. */
export async function isCrewShootReminderStillValid(
  unit: SqlUnit,
  orderId: string,
  photographerId: string,
  shootDate: string,
) {
  return !!(await unit.one(
    `SELECT s.id
     FROM schedules s
     JOIN orders o ON o.id=s.order_id AND o.service_type='yearbook'
     JOIN yearbook_orders y ON y.order_id=o.id
     JOIN schedule_crew c ON c.schedule_id=s.id AND c.user_id=?
     WHERE o.id=?
       AND s.status='confirmed'
       AND s.shoot_date=?
       AND y.intake_status='approved'
       AND y.lifecycle='confirmed'
     LIMIT 1`,
    [photographerId, orderId, shootDate],
  ));
}

/** Tìm các đơn chụp (kỉ yếu & concept) đã chốt lịch chính thức có ngày chụp đúng bằng `shootDate` để nhắc khách hàng. */
export async function findShootOrdersForClientReminder(unit: SqlUnit, shootDate: string) {
  return unit.rows(
    `SELECT o.id AS order_id, o.service_type, o.client_id,
            u.name, u.username, u.email,
            s.id AS schedule_id, s.shoot_date, s.start_at, s.end_at,
            s.legacy_start_time, s.legacy_end_time, s.location,
            y.class_name, y.school, c.snapshot AS concept_snapshot
     FROM schedules s
     JOIN orders o ON o.id=s.order_id AND o.service_type IN ('yearbook','concept')
     JOIN users u ON u.id=o.client_id AND u.is_active=1 AND u.email_verified_at IS NOT NULL AND u.email IS NOT NULL
     LEFT JOIN yearbook_orders y ON y.order_id=o.id
     LEFT JOIN concept_orders c ON c.order_id=o.id
     WHERE s.status='confirmed'
       AND s.shoot_date=?
       AND (
         (o.service_type='yearbook' AND y.intake_status='approved' AND y.lifecycle='confirmed')
         OR (o.service_type='concept' AND c.status='confirmed')
       )`,
    [shootDate],
  );
}

/** Kiểm tra nhắc lịch chụp cho khách hàng vẫn còn hiệu lực trước khi gửi email. */
export async function isClientShootReminderStillValid(
  unit: SqlUnit,
  orderId: string,
  clientId: string,
  service: string,
  shootDate: string,
) {
  if (service === 'yearbook') {
    return !!(await unit.one(
      `SELECT s.id
       FROM schedules s
       JOIN orders o ON o.id=s.order_id AND o.service_type='yearbook' AND o.client_id=?
       JOIN yearbook_orders y ON y.order_id=o.id
       WHERE o.id=?
         AND s.status='confirmed'
         AND s.shoot_date=?
         AND y.intake_status='approved'
         AND y.lifecycle='confirmed'
       LIMIT 1`,
      [clientId, orderId, shootDate],
    ));
  }
  if (service === 'concept') {
    return !!(await unit.one(
      `SELECT s.id
       FROM schedules s
       JOIN orders o ON o.id=s.order_id AND o.service_type='concept' AND o.client_id=?
       JOIN concept_orders c ON c.order_id=o.id
       WHERE o.id=?
         AND s.status='confirmed'
         AND s.shoot_date=?
         AND c.status='confirmed'
       LIMIT 1`,
      [clientId, orderId, shootDate],
    ));
  }
  return false;
}

/** Tìm các đơn thuê trang phục đến lịch nhận đồ (confirmed) hoặc trả đồ (checked_out) đúng ngày `targetDate`. */
export async function findRentalOrdersForClientReminder(
  unit: SqlUnit,
  phase: 'pickup' | 'return',
  targetDate: string,
) {
  const status = phase === 'pickup' ? 'confirmed' : 'checked_out';
  const dateColumn = phase === 'pickup' ? 'q.receive_date' : 'q.return_date';
  return unit.rows(
    `SELECT o.id AS order_id, o.client_id,
            u.name, u.username, u.email,
            DATE_FORMAT(q.receive_date,'%Y-%m-%d') AS receive_date,
            DATE_FORMAT(q.return_date,'%Y-%m-%d') AS return_date
     FROM rental_orders r
     JOIN orders o ON o.id=r.order_id AND o.service_type='rental'
     JOIN users u ON u.id=o.client_id AND u.is_active=1 AND u.email_verified_at IS NOT NULL AND u.email IS NOT NULL
     JOIN quotes q ON q.order_id=o.id AND q.is_current=1 AND q.accepted_at IS NOT NULL
     WHERE r.status=?
       AND ${dateColumn}=?`,
    [status, targetDate],
  );
}

/** Kiểm tra nhắc lịch nhận/trả đồ thuê cho khách hàng vẫn còn hiệu lực trước khi gửi email. */
export async function isClientRentalReminderStillValid(
  unit: SqlUnit,
  orderId: string,
  clientId: string,
  phase: 'pickup' | 'return',
  targetDate: string,
) {
  const status = phase === 'pickup' ? 'confirmed' : 'checked_out';
  const dateColumn = phase === 'pickup' ? 'q.receive_date' : 'q.return_date';
  return !!(await unit.one(
    `SELECT r.order_id
     FROM rental_orders r
     JOIN orders o ON o.id=r.order_id AND o.service_type='rental' AND o.client_id=?
     JOIN quotes q ON q.order_id=o.id AND q.is_current=1 AND q.accepted_at IS NOT NULL
     WHERE o.id=?
       AND r.status=?
       AND ${dateColumn}=?
     LIMIT 1`,
    [clientId, orderId, status, targetDate],
  ));
}

/** Lấy danh sách ID các bản ghi email_outbox đã đến hạn gửi hoặc quá hạn lease (tối đa 100 dòng). */
export async function findPendingDispatchEmailIds(unit: SqlUnit, mode: string, namespace: string) {
  return unit.rows(
    `SELECT id FROM email_outbox WHERE mode=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.namespace'))=? AND JSON_EXTRACT(payload,'$.schemaVersion')=2
     AND ((status='pending' AND next_attempt_at<=UTC_TIMESTAMP(3)) OR (status='sending' AND locked_until<=UTC_TIMESTAMP(3))) ORDER BY next_attempt_at,id LIMIT 100`,
    [mode, namespace],
  );
}
