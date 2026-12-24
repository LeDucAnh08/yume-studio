import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  SqlProblem,
  json,
  readJson,
  readSql,
  sqlIdentity,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import { normalizedEmail } from '../auth/auth.service';
import { assertSqlRuntime, sqlJobConfig, sqlQueue } from '../jobs/jobs.service';
import {
  clientRentalReminderPayloadDto,
  clientShootReminderPayloadDto,
  crewShootReminderPayloadDto,
  orderStateEmailPayloadDto,
  serviceEmailPayloadDto,
  verificationRequestDto,
  verifyEmailPayloadDto,
  vietnamCalendarDateOffset,
  type OrderNotice,
} from './email.dto';
import {
  claimNextEmailOutboxJob,
  findActiveUserForUpdate,
  findActiveUserWithEmail,
  findActiveVerifiedUserById,
  findCurrentAcceptedQuote,
  findLatestAppliedOrderChangeId,
  findOrderById,
  findOrderClientForServiceEmail,
  findOrderDetailByServiceTable,
  findOrderForClient,
  findPendingDispatchEmailIds,
  findRentalOrdersForClientReminder,
  findScheduleByOrderId,
  findScheduleCrewWithEmail,
  findScheduleCrewWithUsers,
  findShootOrdersForClientReminder,
  findYearbookApprovalSnapshot,
  findYearbookSchedulesForCrewReminder,
  finishEmailOutboxJob,
  insertEmailOutbox,
  isClientRentalReminderStillValid,
  isClientShootReminderStillValid,
  isCrewShootReminderStillValid,
  isPhotoDeliveryStillCurrent,
  isYearbookApprovalStillValid,
  stampEmailOutboxAttempt,
  updateUserEmailVerification,
} from './email.repository';

const RETRY_WINDOW = 23 * 3600000;
/** Tạo hash SHA-256 dạng hex từ chuỗi đầu vào. */
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

/** Đọc và kiểm tra tính hợp lệ của cấu hình gửi email trong môi trường hiện tại. */
export function sqlEmailConfig() {
  if (process.env.EMAIL_ENABLED === 'false') return null;
  const env = process.env,
    mode = env.EMAIL_MODE;
  if (mode !== 'test' && mode !== 'resend') throw new Error('EMAIL_MODE must be test or resend');
  const loopback = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(env.MYSQL_HOST || '');
  const isolated = /^(studio_mysql_test_|studio_email_|studio_sepay_)/.test(sqlIdentity().database);
  if (mode === 'test' && (!loopback || !isolated || env.NODE_ENV === 'production'))
    throw new Error('Email test mode requires an isolated local MySQL database');
  if (mode === 'resend' && (isolated || env.NODE_ENV === 'test'))
    throw new Error('Test databases cannot send real email');
  if (
    mode === 'resend' &&
    env.SEPAY_ENABLED === 'true' &&
    env.SEPAY_MODE === 'sandbox' &&
    !(
      env.NODE_ENV === 'development' &&
      env.SEPAY_TEST_ON_MAIN_DB === 'true' &&
      env.SEPAY_TEST_ON_MYSQL === sqlIdentity().fingerprint &&
      env.MYSQL_PRIMARY_FINGERPRINT === sqlIdentity().fingerprint
    )
  )
    throw new Error('Sandbox email requires the selected MySQL fingerprint opt-in');
  const url = new URL(env.EMAIL_PUBLIC_URL || '');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    (url.protocol !== 'https:' &&
      !(local && url.protocol === 'http:' && (mode === 'test' || env.NODE_ENV === 'development')))
  )
    throw new Error(
      'EMAIL_PUBLIC_URL must be an HTTPS origin (HTTP loopback allowed in development/test)',
    );
  const from = env.EMAIL_FROM || '';
  if (/[\r\n]/.test(from) || !normalizedEmail(from.match(/<([^<>]+)>$/)?.[1] || from))
    throw new Error('EMAIL_FROM is invalid');
  if (mode === 'resend' && !env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is missing');
  return {
    mode,
    from,
    origin: url.origin,
    apiKey: env.RESEND_API_KEY,
    namespace: 'studio:mysql:' + sqlIdentity().fingerprint,
  };
}

/** Đưa email duyệt dịch vụ hoặc bàn giao ảnh vào email_outbox (chỉ gọi trong transaction sau khi đã lưu thay đổi trạng thái). */
export async function enqueueServiceEmail(
  unit: SqlUnit,
  orderId: string,
  event: 'service_approved' | 'photos_delivered',
  version?: number,
) {
  const config = sqlEmailConfig();
  if (!config) return;
  const row = await findOrderClientForServiceEmail(unit, orderId);
  if (!row?.is_active || !row.email_verified_at || !row.email) return;
  const id = await unit.external(
    'orders',
    orderId,
    row.service_type === 'yearbook' ? 'bookings' : 'conceptorders',
  );
  const yearbookOrder =
    event === 'service_approved' ? await findYearbookApprovalSnapshot(unit, orderId) : null;
  const dto = serviceEmailPayloadDto({
    from: config.from,
    origin: config.origin,
    namespace: config.namespace,
    orderId,
    externalOrderId: id,
    serviceType: row.service_type,
    clientId: String(row.client_id),
    recipientName: row.name || row.username,
    to: row.email,
    event,
    version,
    yearbookOrder,
  });
  await insertEmailOutbox(unit, {
    ...dto,
    mode: config.mode,
    namespace: config.namespace,
  });
}

/** Tổng hợp trạng thái hiện tại, lịch chụp, ekip và fingerprint thay đổi của đơn hàng để kiểm tra và tạo email thông báo. */
async function orderNoticeState(unit: SqlUnit, orderId: string) {
  const order = await findOrderById(unit, orderId);
  if (!order || !['yearbook', 'concept', 'rental'].includes(order.service_type)) return null;
  const table = { yearbook: 'yearbook_orders', concept: 'concept_orders', rental: 'rental_orders' }[
    order.service_type as 'yearbook' | 'concept' | 'rental'
  ] as 'yearbook_orders' | 'concept_orders' | 'rental_orders';
  const detail = await findOrderDetailByServiceTable(unit, table, orderId);
  if (!detail) return null;
  const cancelled =
    ['cancelled', 'expired'].includes(detail.status || detail.lifecycle) ||
    detail.intake_status === 'cancelled';
  const schedule = await findScheduleByOrderId(unit, orderId);
  const crew = schedule ? await findScheduleCrewWithUsers(unit, schedule.id) : [];
  const quote = await findCurrentAcceptedQuote(unit, orderId);
  const change = await findLatestAppliedOrderChangeId(unit, orderId);
  const scheduleBasis = schedule && {
    id: String(schedule.id),
    start: schedule.start_at,
    end: schedule.end_at,
    day: schedule.shoot_date,
    startTime: schedule.legacy_start_time,
    endTime: schedule.legacy_end_time,
    location: schedule.location,
    crew: crew.map((person) => [String(person.user_id), person.role]),
  };
  const confirmed =
    !cancelled &&
    order.service_type !== 'rental' &&
    schedule &&
    ['confirmed', 'completed'].includes(schedule.status) &&
    (order.service_type === 'yearbook'
      ? detail.intake_status === 'approved'
      : ['confirmed', 'shot', 'completed'].includes(detail.status));
  return {
    order,
    detail,
    schedule,
    crew,
    quote,
    cancelled,
    confirmed,
    scheduleFingerprint: hash(JSON.stringify(scheduleBasis)),
    changeFingerprint: hash(
      JSON.stringify({
        schedule: scheduleBasis,
        quote: quote?.id,
        change: change?.id,
        reschedules: detail.reschedule_count,
      }),
    ),
  };
}

/** Đưa email thông báo xác nhận, thay đổi hoặc hủy lịch đơn hàng vào email_outbox (chỉ gọi trong transaction sau khi đã lưu thay đổi). */
export async function enqueueOrderStateEmail(
  unit: SqlUnit,
  orderId: string,
  event: OrderNotice,
  identity = '',
  reason = '',
) {
  const config = sqlEmailConfig();
  if (!config) return;
  const state = await orderNoticeState(unit, orderId);
  if (
    !state ||
    (event === 'schedule_confirmed' && !state.confirmed) ||
    (event === 'order_cancelled' ? !state.cancelled : state.cancelled)
  )
    return;
  const user = await findActiveVerifiedUserById(unit, state.order.client_id);
  if (!user?.email) return;
  const service = state.order.service_type as 'yearbook' | 'concept' | 'rental';
  const collection = { yearbook: 'bookings', concept: 'conceptorders', rental: 'rentalorders' }[
    service
  ];
  const id = await unit.external('orders', orderId, collection);
  const dto = orderStateEmailPayloadDto({
    from: config.from,
    origin: config.origin,
    fingerprint: sqlIdentity().fingerprint,
    orderId,
    externalOrderId: id,
    service,
    clientId: String(state.order.client_id),
    recipientName: user.name || user.username,
    to: user.email,
    event,
    identityHash: hash(identity || event),
    reason,
    expired: state.detail.status === 'expired',
    schedule: state.schedule,
    crew: state.crew,
    quote: state.quote,
    scheduleFingerprint: state.scheduleFingerprint,
    changeFingerprint: state.changeFingerprint,
  });
  await insertEmailOutbox(unit, {
    ...dto,
    mode: config.mode,
    namespace: config.namespace,
  });
}

/** Tạo token xác minh (kèm giới hạn tần suất), cập nhật bảng users và đưa email xác minh vào email_outbox. */
export async function requestSqlEmailVerification(unit: SqlUnit, userId: string, value: unknown) {
  const config = sqlEmailConfig();
  if (!config) throw new SqlProblem(503, 'Tính năng email tạm chưa khả dụng.');
  const email = normalizedEmail(value);
  if (!email) throw new SqlProblem(400, 'Nhập địa chỉ email hợp lệ.');
  const user = await findActiveUserForUpdate(unit, userId);
  if (!user || user.role_id !== 6)
    throw new SqlProblem(403, 'Chức năng dành cho tài khoản khách hàng.');
  if (user.email === email && user.email_verified_at)
    throw new SqlProblem(409, 'Email đã được xác minh.');
  const now = new Date(),
    sameWindow =
      user.verification_window_at && +now - +new Date(user.verification_window_at) < 86400000;
  if (user.verification_requested_at && +now - +new Date(user.verification_requested_at) < 60000)
    throw new SqlProblem(429, 'Vui lòng chờ 60 giây trước khi gửi lại email.');
  if (sameWindow && user.verification_count >= 10)
    throw new SqlProblem(429, 'Đã đạt giới hạn xác minh email trong ngày.');
  const token = randomBytes(32).toString('hex'),
    expires = new Date(+now + 3600000);
  await updateUserEmailVerification(unit, userId, {
    email,
    email_verified_at: null,
    verification_token_hash: hash(token),
    verification_expires_at: expires,
    verification_requested_at: now,
    verification_window_at: sameWindow ? user.verification_window_at : now,
    verification_count: sameWindow ? user.verification_count + 1 : 1,
    updated_at: now,
  });
  const dto = verifyEmailPayloadDto({
    from: config.from,
    origin: config.origin,
    fingerprint: sqlIdentity().fingerprint,
    userId,
    email,
    token,
    tokenHash: hash(token),
  });
  await insertEmailOutbox(unit, {
    ...dto,
    mode: config.mode,
    namespace: config.namespace,
  });
  return verificationRequestDto(email, config.mode === 'test');
}

/** Claim một job từ email_outbox, kiểm tra lại điều kiện hợp lệ và gửi email qua Resend hoặc test transport. */
export async function processSqlEmail(
  id?: string,
  transport?: (payload: Record<string, any>, key: string) => Promise<string>,
) {
  const config = sqlEmailConfig();
  if (!config) return 'idle';
  await assertSqlRuntime();
  const lease = randomUUID();
  const job = await transaction<Record<string, any> | null>(async (unit) => {
    await assertSqlRuntime(unit);
    const row = await claimNextEmailOutboxJob(unit, config.mode, config.namespace, lease, id);
    if (!row) return null;
    return {
      ...row,
      attempts: row.attempts + 1,
      payload: readJson<Record<string, any>>(row.payload, {}),
    };
  });
  if (!job) return 'idle';
  const finish = (status: string, values: Record<string, any> = {}) =>
    transaction((unit) => finishEmailOutboxJob(unit, job.id, lease, status, values));
  const skip = (reason: string) =>
    finish(job.delivery_uncertain ? 'delivery_unknown' : 'skipped', { last_error: reason });
  if (
    job.attempts > 10 ||
    (job.first_attempt_at && Date.now() - +new Date(job.first_attempt_at) >= RETRY_WINDOW)
  ) {
    await finish(job.delivery_uncertain ? 'delivery_unknown' : 'failed', {
      last_error: 'email_retry_budget_expired',
    });
    return 'handled';
  }
  let attempted = false;
  try {
    const valid = await transaction(async (unit) => {
      await assertSqlRuntime(unit);
      const user = await findActiveUserWithEmail(unit, job.user_id, job.recipient);
      if (!user) return false;
      if (job.kind === 'verify_email')
        return (
          !user.email_verified_at &&
          user.verification_token_hash === job.payload.tokenHash &&
          +new Date(user.verification_expires_at) > Date.now()
        );
      if (!user.email_verified_at) return false;
      if (job.kind === 'crew_shoot_reminder')
        return isCrewShootReminderStillValid(
          unit,
          job.order_id,
          job.user_id,
          String(job.payload.shootDate || ''),
        );
      const order = await findOrderForClient(unit, job.order_id, job.user_id);
      if (!order || order.service_type !== job.payload.service) return false;
      if (job.kind === 'client_shoot_reminder')
        return isClientShootReminderStillValid(
          unit,
          job.order_id,
          job.user_id,
          String(job.payload.service || ''),
          String(job.payload.shootDate || ''),
        );
      if (job.kind === 'rental_pickup_reminder' || job.kind === 'rental_return_reminder')
        return isClientRentalReminderStillValid(
          unit,
          job.order_id,
          job.user_id,
          job.kind === 'rental_pickup_reminder' ? 'pickup' : 'return',
          String(job.payload.targetDate || ''),
        );
      if (['schedule_confirmed', 'order_changed', 'order_cancelled'].includes(job.kind)) {
        const state = await orderNoticeState(unit, job.order_id);
        if (!state) return false;
        if (job.kind === 'order_cancelled')
          return (
            state.cancelled &&
            job.payload.terminalStatus ===
              (state.detail.status === 'expired' ? 'expired' : 'cancelled')
          );
        return (
          !state.cancelled &&
          (job.kind === 'schedule_confirmed'
            ? state.confirmed && state.scheduleFingerprint === job.payload.stateFingerprint
            : state.changeFingerprint === job.payload.stateFingerprint)
        );
      }
      if (job.kind === 'service_approved')
        return isYearbookApprovalStillValid(unit, job.order_id, !!job.payload.awaitingDeposit);
      if (job.kind !== 'photos_delivered') return false;
      return isPhotoDeliveryStillCurrent(
        unit,
        order.service_type,
        job.order_id,
        job.payload.deliveryVersion,
      );
    });
    if (!valid) {
      await skip('recipient_or_event_no_longer_valid');
      return 'handled';
    }
    const stamp = await transaction(async (unit) => {
      await assertSqlRuntime(unit);
      return stampEmailOutboxAttempt(unit, job.id, lease, new Date(Date.now() - RETRY_WINDOW));
    });
    if (!stamp) return 'handled';
    attempted = true;
    let providerId: string;
    if (config.mode === 'test')
      providerId = transport
        ? await transport(job.payload.message, job.dedupe_key)
        : `test-${job.id}`;
    else {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': job.dedupe_key,
        },
        body: JSON.stringify(job.payload.message),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok)
        throw Object.assign(new Error(`resend_http_${response.status}`), {
          permanent: response.status < 500 && ![408, 409, 429].includes(response.status),
          definitive: response.status < 500 && ![408, 409].includes(response.status),
        });
      const body = (await response.json()) as { id?: string };
      if (!body.id) throw new Error('resend_missing_message_id');
      providerId = body.id;
    }
    await finish('sent', {
      provider_id: providerId,
      sent_at: new Date(),
      last_error: '',
      delivery_uncertain: false,
      ...(config.mode === 'test' ? { test_message: json(job.payload.message) } : {}),
    });
    return 'handled';
  } catch (error) {
    const problem = error as { permanent?: boolean; definitive?: boolean; message?: string };
    const uncertain = !!job.delivery_uncertain || (attempted && !problem.definitive);
    const terminal = problem.permanent || job.attempts >= 10;
    await finish(terminal ? (uncertain ? 'delivery_unknown' : 'failed') : 'pending', {
      delivery_uncertain: uncertain,
      last_error: /^resend_/.test(problem.message || '')
        ? problem.message
        : 'email_delivery_or_database_error',
      next_attempt_at: new Date(
        Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(job.attempts - 1, 7)),
      ),
    });
    return terminal ? 'handled' : 'retry';
  }
}

/** Đưa email nhắc lịch chụp kỉ yếu (trước 2 ngày theo ngày lịch Việt Nam) cho ekip thợ vào email_outbox. */
export async function enqueueYearbookPhotographerReminders(now = new Date()) {
  const config = sqlEmailConfig();
  if (!config) return 0;
  const targetDate = vietnamCalendarDateOffset(now, 2);
  return transaction(async (unit) => {
    const schedules = await findYearbookSchedulesForCrewReminder(unit, targetDate);
    let enqueued = 0;
    for (const row of schedules) {
      const crew = await findScheduleCrewWithEmail(unit, String(row.schedule_id));
      const recipients = crew.filter(
        (person) => person.is_active && person.email_verified_at && person.email,
      );
      if (!recipients.length) continue;
      const externalOrderId = await unit.external('orders', String(row.order_id), 'bookings');
      const pkg = readJson<Record<string, any>>(row.package_snapshot, {});
      for (const person of recipients) {
        const dto = crewShootReminderPayloadDto({
          from: config.from,
          origin: config.origin,
          fingerprint: sqlIdentity().fingerprint,
          namespace: config.namespace,
          orderId: String(row.order_id),
          externalOrderId,
          scheduleId: String(row.schedule_id),
          shootDate: targetDate,
          startAt: row.start_at,
          endAt: row.end_at,
          legacyStartTime: row.legacy_start_time,
          legacyEndTime: row.legacy_end_time,
          location: row.location,
          className: row.class_name,
          school: row.school,
          packageName: pkg.name || null,
          membersCount: row.members_count,
          photographerId: String(person.user_id),
          photographerName: person.name || person.username,
          photographerRole: person.role,
          to: person.email,
          crew,
        });
        await insertEmailOutbox(unit, {
          ...dto,
          mode: config.mode,
          namespace: config.namespace,
        });
        enqueued += 1;
      }
    }
    return enqueued;
  });
}

/** Đưa email nhắc lịch chụp (kỉ yếu, concept) và lịch nhận/trả trang phục thuê (trước 1 ngày theo ngày lịch Việt Nam) cho khách hàng vào email_outbox. */
export async function enqueueCustomerReminders(now = new Date()) {
  const config = sqlEmailConfig();
  if (!config) return 0;
  const targetDate = vietnamCalendarDateOffset(now, 1);
  return transaction(async (unit) => {
    let enqueued = 0;

    // 1. Nhắc lịch chụp (kỉ yếu & concept) trước 1 ngày
    const shoots = await findShootOrdersForClientReminder(unit, targetDate);
    for (const row of shoots) {
      const service = row.service_type as 'yearbook' | 'concept';
      const collection = service === 'yearbook' ? 'bookings' : 'conceptorders';
      const externalOrderId = await unit.external('orders', String(row.order_id), collection);
      const crew = await findScheduleCrewWithUsers(unit, String(row.schedule_id));
      const conceptSnapshot =
        service === 'concept' ? readJson<Record<string, any>>(row.concept_snapshot, {}) : {};
      const title =
        service === 'yearbook'
          ? [row.class_name, row.school].filter(Boolean).join(' · ') || null
          : conceptSnapshot.conceptName || conceptSnapshot.name || null;
      const dto = clientShootReminderPayloadDto({
        from: config.from,
        origin: config.origin,
        fingerprint: sqlIdentity().fingerprint,
        orderId: String(row.order_id),
        externalOrderId,
        service,
        scheduleId: String(row.schedule_id),
        shootDate: targetDate,
        startAt: row.start_at,
        endAt: row.end_at,
        legacyStartTime: row.legacy_start_time,
        legacyEndTime: row.legacy_end_time,
        location: row.location,
        title,
        clientId: String(row.client_id),
        recipientName: row.name || row.username,
        to: row.email,
        crew,
      });
      await insertEmailOutbox(unit, {
        ...dto,
        mode: config.mode,
        namespace: config.namespace,
      });
      enqueued += 1;
    }

    // 2. Nhắc lịch nhận đồ & trả đồ thuê trang phục trước 1 ngày
    for (const phase of ['pickup', 'return'] as const) {
      const rentals = await findRentalOrdersForClientReminder(unit, phase, targetDate);
      for (const row of rentals) {
        const externalOrderId = await unit.external('orders', String(row.order_id), 'rentalorders');
        const dto = clientRentalReminderPayloadDto({
          from: config.from,
          origin: config.origin,
          fingerprint: sqlIdentity().fingerprint,
          orderId: String(row.order_id),
          externalOrderId,
          phase,
          receiveDate: String(row.receive_date || targetDate),
          returnDate: String(row.return_date || targetDate),
          clientId: String(row.client_id),
          recipientName: row.name || row.username,
          to: row.email,
        });
        await insertEmailOutbox(unit, {
          ...dto,
          mode: config.mode,
          namespace: config.namespace,
        });
        enqueued += 1;
      }
    }

    return enqueued;
  });
}

/** Điều phối các email đang chờ trong email_outbox sang queue BullMQ hoặc xử lý trực tiếp ở chế độ legacy. */
export async function dispatchSqlEmails() {
  const config = sqlEmailConfig();
  if (!config) return;
  await assertSqlRuntime();
  if (sqlJobConfig().mode === 'legacy') {
    for (let n = 0; n < 20; n++) if ((await processSqlEmail()) === 'idle') break;
    return;
  }
  const rows = await readSql((unit) =>
    findPendingDispatchEmailIds(unit, config.mode, config.namespace),
  );
  const queue = sqlQueue('email');
  for (const row of rows) {
    const jobId = 'mysql-email-' + row.id,
      prior = await queue.getJob(jobId);
    if (prior) {
      const state = await prior.getState();
      if (!['completed', 'failed', 'unknown'].includes(state)) continue;
      await prior.remove();
    }
    await queue.add(
      'send-email',
      { schemaVersion: 2, namespace: config.namespace, emailId: String(row.id) },
      { jobId },
    );
  }
}
