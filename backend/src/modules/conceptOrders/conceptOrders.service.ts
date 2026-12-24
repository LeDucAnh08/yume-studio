import {
  externalAliases,
  integer,
  json,
  mapWithConcurrency,
  readJson,
  readSql,
  runThrottledExpiry,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { advanceVersion, claimCommand, commandKey, digest } from '../../mysql/commands';
import { lockActor } from '../auth/auth.service';
import { conceptRange, text } from '../catalog/catalog.dto';
import { loadConceptPackage } from '../catalog/catalog.service';
import { enqueueOrderStateEmail } from '../notifications/email.service';
import { paymentProviderConfig, paymentRequestsForOrder } from '../payments/payments.dto';
import { createPaymentRequest, postPayment } from '../payments/payments.service';
import { publicPortfolio } from '../portfolio/portfolio.service';
import { dayString } from '../rentals/rentals.dto';
import { ensureRentalStock, rentalStockAvailable } from '../rentals/rentals.service';
import { isOperator, saleConceptActions } from '../sale/salePolicy';
import {
  activePhotographerEmergency,
  adminConcept,
  assignedConcept,
  cancellationConcept,
  canRescheduleConcept,
  conceptEvent,
  conceptOrderDto,
  conceptStatuses,
  netConcept,
  ownerConcept,
} from './conceptOrders.dto';
import {
  autoPublishDraftConceptAlbum,
  countActivePendingConceptOrders,
  countConceptOrders,
  findActiveConceptCalendarHoldOrderIds,
  findActivePhotographers,
  findAssignedOrderCrew,
  findBusyStudioConceptOrders,
  findConceptClothingCostume,
  findConceptClothingCostumes,
  findConceptCostumeReservations,
  findConceptOrderIds,
  findConceptOrderRow,
  findConceptParticipants,
  findExpiredConceptOrderIds,
  findGoodCostumeInventorySizes,
  findOrderCrewHoldsForUsersInRange,
  findOrderEvents,
  findOrderPayments,
  findPermittedPortfolioImagesForContents,
  findPermittedPortfolioImagesForProfile,
  findPhotographersUnavailabilityInRange,
  findPreviousConceptOrderState,
  findPriorConceptOrderByKey,
  findPublishedConceptPhotographers,
  findScheduleIdByOrderId,
  findSchedulesForUsersInRange,
  findUserDisplayName,
  findUserEmailVerification,
  hasConflictingOrderCrewHold,
  hasConflictingScheduleForUser,
  hasOverlappingStudioConceptOrder,
  hasPhotographerUnavailability,
  insertConceptCostumeReservation,
  insertConceptOrderBase,
  insertConceptOrderDetail,
  insertConceptParticipant,
  insertConceptPhotographerCrew,
  insertConfirmedConceptSchedule,
  insertOrderEvent,
  insertPhotographerUnavailability,
  insertScheduleCostume,
  insertScheduleCrewLead,
  lockActivePhotographerById,
  lockLatestPendingBalanceRequest,
  lockPaymentRequestWithReceived,
  lockSepayReceiptById,
  markRevisionRequestPaidByPayment,
  replaceConceptOrderPhotographer,
  requeueAwaitingExtraAlbum,
  sumNetPaymentsForOrder,
  updateConceptCostumeReservations,
  updateConceptOrderState,
  updateConceptSchedule,
  updateOrderVersion,
  updatePhotographerCrewWindow,
  updateRevisionPaymentRequestId,
  updateSepayReceiptFields,
  upsertConceptEditorCrew,
  voidPaymentRequest,
  voidPendingPaymentRequests,
} from './conceptOrders.repository';

/** Kiểm tra điều kiện hợp lệ và ném lỗi SqlProblem nếu không thỏa mãn. */
function assert(ok: unknown, message: string, status = 409): asserts ok {
  if (!ok) throw new SqlProblem(status, message);
}

/** Chuẩn hóa và kiểm tra đường dẫn ảnh tham khảo phải dùng giao thức HTTPS hợp lệ. */
function referenceLink(value: unknown) {
  const raw = text(value, 1000);
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  throw new SqlProblem(400, 'Dùng đường dẫn HTTPS hợp lệ.');
}

/** Kiểm tra studio có trống trong khoảng thời gian chụp yêu cầu hay không. */
export async function studioAvailable(unit: SqlUnit, start: Date, end: Date, exclude?: string) {
  return !(await hasOverlappingStudioConceptOrder(unit, start, end, exclude));
}

/** Kiểm tra thợ chụp có rảnh (không bận, không trùng lịch hay giữ chỗ) trong khung giờ yêu cầu hay không. */
export async function photographerFree(
  unit: SqlUnit,
  userId: string,
  start: Date,
  end: Date,
  exclude?: string,
) {
  if (await hasPhotographerUnavailability(unit, userId, start, end)) return false;
  const bufferStart = new Date(+start - 3600000),
    bufferEnd = new Date(+end + 3600000);
  if (
    await hasConflictingScheduleForUser(
      unit,
      userId,
      bufferStart,
      bufferEnd,
      dayString(bufferStart),
      dayString(bufferEnd),
      exclude,
    )
  )
    return false;
  if (await hasConflictingOrderCrewHold(unit, userId, bufferStart, bufferEnd, exclude))
    return false;
  return true;
}

/** Tính các slot chụp concept còn trống trong ngày kèm thợ chụp; kết quả chỉ để tham khảo vì checkout sẽ lock và kiểm tra lại tài nguyên. */
export async function availableConceptSlots(
  unit: SqlUnit,
  conceptId: string,
  pkg: { durationMinutes: number },
  day: string,
) {
  const ranges: Array<{ start: Date; end: Date }> = [];
  for (let minutes = 540; minutes + pkg.durationMinutes <= 1140; minutes += 30) {
    const at = `${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+07:00`;
    try {
      const { start, end } = conceptRange(pkg, at);
      ranges.push({ start, end });
    } catch (error) {
      if (!(error instanceof SqlProblem) || error.status !== 400) throw error;
    }
  }
  if (!ranges.length) return [];
  const people = await findPublishedConceptPhotographers(unit, conceptId);
  if (!people.length) return [];
  const ids = people.map((person) => String(person.id)),
    first = ranges[0].start,
    last = ranges[ranges.length - 1].end,
    paddedStart = new Date(+first - 3600000),
    paddedEnd = new Date(+last + 3600000);
  const studio = await findBusyStudioConceptOrders(unit, paddedStart, paddedEnd);
  const absent = await findPhotographersUnavailabilityInRange(unit, ids, first, last);
  const schedules = await findSchedulesForUsersInRange(
    unit,
    ids,
    paddedStart,
    paddedEnd,
    dayString(paddedStart),
    dayString(paddedEnd),
  );
  const holds = await findOrderCrewHoldsForUsersInRange(unit, ids, paddedStart, paddedEnd);
  const pictures = await findPermittedPortfolioImagesForContents(
    unit,
    people.map((person) => person.content_id),
    conceptId,
  );
  const aliases = await externalAliases(unit, 'users', ids, 'users');
  const overlaps = (row: Record<string, any>, start: Date, end: Date) =>
    +new Date(row.start_at) < +end && +new Date(row.end_at) > +start;
  const profiles = people.map((person) => {
    const content = readJson<Record<string, any>>(person.content, {});
    return {
      id: String(person.id),
      public: {
        _id: aliases.get(String(person.id))!,
        name: person.name || person.username,
        title: content.title || '',
        tagline: content.tagline || '',
        portraitUrl: content.portraitUrl || '',
        coverUrl: content.coverUrl || '',
        bio: content.bio || '',
        portfolio: pictures
          .filter((picture) => String(picture.content_id) === String(person.content_id))
          .map(({ url, caption }) => ({ url, caption })),
      },
    };
  });
  const slots = [];
  for (const { start, end } of ranges) {
    const before = new Date(+start - 3600000),
      after = new Date(+end + 3600000);
    if (studio.some((row) => overlaps(row, before, after))) continue;
    const photographers = profiles
      .filter(
        (person) =>
          !absent.some((row) => String(row.user_id) === person.id && overlaps(row, start, end)) &&
          !schedules.some(
            (row) =>
              String(row.user_id) === person.id &&
              (row.start_at === null || row.end_at === null
                ? row.shoot_date >= dayString(before) && row.shoot_date <= dayString(after)
                : overlaps(row, before, after)),
          ) &&
          !holds.some((row) => String(row.user_id) === person.id && overlaps(row, before, after)),
      )
      .map((person) => person.public);
    if (photographers.length)
      slots.push({ startAt: start.toISOString(), endAt: end.toISOString(), photographers });
  }
  return slots;
}

/** Lấy danh sách thợ chụp khả dụng kèm hồ sơ và ảnh mẫu cho khung giờ concept. */
export async function availableConceptPhotographers(
  unit: SqlUnit,
  conceptId: string,
  start: Date,
  end: Date,
  exclude?: string,
) {
  const rows = await findPublishedConceptPhotographers(unit, conceptId);
  const result = [];
  for (const row of rows)
    if (await photographerFree(unit, String(row.id), start, end, exclude)) {
      const content = readJson<Record<string, any>>(row.content, {}),
        portfolio = await findPermittedPortfolioImagesForProfile(unit, row.profile_id, conceptId);
      result.push({
        _id: await unit.external('users', row.id, 'users'),
        sqlId: String(row.id),
        name: row.name || row.username,
        title: content.title || '',
        tagline: content.tagline || '',
        portraitUrl: content.portraitUrl || '',
        coverUrl: content.coverUrl || '',
        bio: content.bio || '',
        portfolio,
      });
    }
  return result;
}

/** Kiểm tra khả dụng toàn bộ tài nguyên (studio, thợ chụp, trang phục và tồn kho) cho đơn concept, ném 409/400 nếu không đủ. */
export async function validateConceptResources(unit: SqlUnit, order: any, existing = false) {
  const { start, end } = conceptRange(
    order.snapshot,
    new Date(order.startAt).toISOString(),
    new Date(),
    !existing,
  );
  if (!(await studioAvailable(unit, start, end, order._sqlId)))
    throw new SqlProblem(409, 'Studio vừa được đặt. Chọn khung giờ khác.');
  const photographers = await availableConceptPhotographers(
    unit,
    order.conceptSqlId,
    start,
    end,
    order._sqlId,
  );
  if (!photographers.some((p) => p.sqlId === order.photographerSqlId))
    throw new SqlProblem(409, 'Thợ không còn trống hoặc không phù hợp concept.');
  let total = 0;
  for (const row of order.costumes) {
    const costume = await findConceptClothingCostume(unit, row.costumeSqlId, order.conceptSqlId);
    if (!costume) throw new SqlProblem(409, 'Trang phục không thuộc gói hoặc đã ngừng sử dụng.');
    row.name = costume.name;
    total += row.quantity;
  }
  if (total > order.snapshot.costumeCount)
    throw new SqlProblem(400, 'Số bộ trang phục vượt giới hạn gói.');
  if (order.costumes.length)
    await ensureRentalStock(
      unit,
      { receiveDate: start, returnDate: end, turnaroundDays: 0, lines: order.costumes },
      order._sqlId,
    );
}

/** Tải đầy đủ dữ liệu đơn concept kèm ekip, trang phục, thanh toán và kiểm tra quyền truy cập (hỗ trợ lock FOR UPDATE). */
export async function loadConceptOrder(
  unit: SqlUnit,
  value: string,
  by?: SqlActor,
  lock = false,
): Promise<any> {
  const id = await unit.resolve('orders', value, ['conceptorders']);
  const row = await findConceptOrderRow(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy đơn concept.');
  const crew = await findAssignedOrderCrew(unit, id),
    photographer = crew.find((c) => c.role === 'photographer' || c.role === 'lead'),
    editor = crew.find((c) => c.role === 'editor');
  const snapshot = readJson<Record<string, any>>(row.snapshot, {}),
    schedule = await findScheduleIdByOrderId(unit, id);
  const result: any = {
    _sqlId: id,
    _id: await unit.external('orders', id, 'conceptorders'),
    clientSqlId: String(row.client_id),
    client: await unit.external('users', row.client_id, 'users'),
    conceptSqlId: String(row.concept_id),
    concept: await unit.external('concepts', row.concept_id, 'concepts'),
    package: typeof snapshot._id === 'string' ? snapshot._id : String(row.concept_id),
    snapshot,
    contactName: row.contact_name,
    phone: row.phone,
    people: row.people,
    brief: row.brief || '',
    references: readJson(row.reference_links, []),
    photographerSqlId: photographer ? String(photographer.user_id) : undefined,
    editorSqlId: editor ? String(editor.user_id) : undefined,
    photographer: photographer
      ? await unit.external('users', photographer.user_id, 'users')
      : undefined,
    editor: editor ? await unit.external('users', editor.user_id, 'users') : undefined,
    startAt: row.start_at,
    endAt: row.end_at,
    originalStartAt: row.original_start_at,
    status: row.status,
    reservation: { status: row.reservation_status, expiresAt: row.reservation_expires_at },
    wardrobe: row.wardrobe_status,
    shotAt: row.shot_at || undefined,
    rescheduleCount: row.reschedule_count,
    refundDue: integer(row.refund_due),
    retained: integer(row.retained),
    version: row.version,
    scheduleSqlId: schedule ? String(schedule.id) : undefined,
    schedule: schedule ? await unit.external('schedules', schedule.id, 'schedules') : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  if (
    by &&
    !adminConcept(by) &&
    !by.roles.includes(7) &&
    !ownerConcept(result, by) &&
    !(by.roles.includes(3) && assignedConcept(result, by))
  )
    throw new SqlProblem(404, 'Không tìm thấy đơn concept.');
  result.wardrobeMeasurements = (await findConceptParticipants(unit, id)).map((p) => ({
    size: p.size,
    heightCm: Number(p.height_cm),
    weightKg: Number(p.weight_kg),
  }));
  result.costumes = await Promise.all(
    (await findConceptCostumeReservations(unit, id)).map(async (c) => ({
      costumeSqlId: String(c.costume_id),
      costumeId: await unit.external('costumes', c.costume_id, 'costumes'),
      name: c.name,
      size: c.size,
      quantity: integer(c.quantity),
    })),
  );
  result.paymentRequests = await paymentRequestsForOrder(unit, id);
  result.payments = await Promise.all(
    (await findOrderPayments(unit, id)).map(async (p) => ({
      _id: await unit.external('payments', p.id),
      kind: p.kind,
      amount: integer(p.amount),
      reference: p.reference || undefined,
      receipt: p.provider_receipt_id
        ? await unit.external('sepay_receipts', p.provider_receipt_id, 'sepayreceipts')
        : undefined,
      actor: p.recorded_by ? await unit.external('users', p.recorded_by, 'users') : undefined,
      at: p.received_at,
    })),
  );
  result.events = await Promise.all(
    (await findOrderEvents(unit, id)).map(async (e) => ({
      _sqlId: String(e.id),
      action: e.action,
      message: e.message,
      at: e.occurred_at,
      actor: e.actor_id ? await unit.external('users', e.actor_id, 'users') : undefined,
    })),
  );
  const emergency = activePhotographerEmergency(result);
  if (emergency) {
    const unavailableUser = result.photographerSqlId
      ? await findUserDisplayName(unit, result.photographerSqlId)
      : null;
    const conceptPhotographers = await availableConceptPhotographers(
      unit,
      result.conceptSqlId,
      new Date(result.startAt),
      new Date(result.endAt),
      result._sqlId,
    );
    const seenIds = new Set<string>(result.photographerSqlId ? [result.photographerSqlId] : []);
    const availablePhotographers: Array<{
      _id: string;
      name: string;
      title?: string;
      portraitUrl?: string;
    }> = [];
    for (const p of conceptPhotographers) {
      if (seenIds.has(p.sqlId)) continue;
      seenIds.add(p.sqlId);
      availablePhotographers.push({
        _id: p._id,
        name: p.name,
        title: p.title || undefined,
        portraitUrl: p.portraitUrl || undefined,
      });
    }
    const allActive = await findActivePhotographers(unit);
    for (const user of allActive) {
      const uid = String(user.id);
      if (seenIds.has(uid)) continue;
      if (
        await photographerFree(
          unit,
          uid,
          new Date(result.startAt),
          new Date(result.endAt),
          result._sqlId,
        )
      ) {
        seenIds.add(uid);
        availablePhotographers.push({
          _id: await unit.external('users', user.id, 'users'),
          name: user.name || user.username,
        });
      }
    }
    result.photographerEmergency = {
      active: true,
      at: emergency.at,
      message: emergency.message,
      unavailablePhotographerId: result.photographer,
      unavailablePhotographerName: unavailableUser?.name || unavailableUser?.username || 'Thợ chụp',
      availablePhotographers,
    };
  } else {
    result.photographerEmergency = null;
  }
  return result;
}

/** Lưu các thay đổi trạng thái đơn concept, cập nhật lịch/trang phục/sự kiện và enqueue email thông báo vào outbox. */
export async function saveConceptOrder(unit: SqlUnit, order: any) {
  const previous =
    process.env.EMAIL_ENABLED !== 'false'
      ? await findPreviousConceptOrderState(unit, order._sqlId)
      : null;
  const cancellationReason = order.events.find(
    (event: any) =>
      !event._sqlId && ['exception-cancel', 'emergency-refund'].includes(event.action),
  )?.message;
  const emergencyNoticeEvent = order.events.find(
    (event: any) =>
      !event._sqlId && ['photographer-emergency', 'swap-photographer'].includes(event.action),
  );
  await updateOrderVersion(unit, order._sqlId, order.version);
  await updateConceptOrderState(unit, order._sqlId, {
    status: order.status,
    start_at: order.startAt,
    end_at: order.endAt,
    reservation_status: order.reservation.status,
    reservation_expires_at: order.reservation.expiresAt,
    wardrobe_status: order.wardrobe,
    shot_at: order.shotAt || null,
    reschedule_count: order.rescheduleCount,
    refund_due: order.refundDue,
    retained: order.retained,
  });
  if (order.editorSqlId) await upsertConceptEditorCrew(unit, order._sqlId, order.editorSqlId);
  if (order.scheduleSqlId)
    await updateConceptSchedule(unit, order.scheduleSqlId, {
      shoot_date: dayString(order.startAt),
      start_at: order.startAt,
      end_at: order.endAt,
      legacy_start_time: new Date(+order.startAt + 7 * 3600000).toISOString().slice(11, 16),
      legacy_end_time: new Date(+order.endAt + 7 * 3600000).toISOString().slice(11, 16),
      status:
        order.status === 'cancelled'
          ? 'cancelled'
          : ['shot', 'completed'].includes(order.status)
            ? 'completed'
            : 'confirmed',
      updated_at: new Date(),
    });
  await updatePhotographerCrewWindow(unit, order._sqlId, order.startAt, order.endAt);
  await updateConceptCostumeReservations(
    unit,
    order._sqlId,
    dayString(order.startAt),
    dayString(order.endAt),
    ['cancelled', 'expired'].includes(order.status)
      ? 'released'
      : order.scheduleSqlId
        ? 'confirmed'
        : 'held',
    order.reservation.expiresAt,
    order.scheduleSqlId || null,
  );
  for (const event of order.events.filter((e: any) => !e._sqlId))
    event._sqlId = await insertOrderEvent(unit, {
      order_id: order._sqlId,
      source: 'concept',
      action: event.action,
      message: event.message || '',
      actor_id: event.actorSqlId || null,
      occurred_at: event.at || new Date(),
    });
  if (previous) {
    if (previous.status === 'awaiting_deposit' && order.status === 'confirmed')
      await enqueueOrderStateEmail(unit, order._sqlId, 'schedule_confirmed');
    if (['cancelled', 'expired'].includes(order.status) && previous.status !== order.status)
      await enqueueOrderStateEmail(
        unit,
        order._sqlId,
        'order_cancelled',
        `${order.status}:${order.version}`,
        cancellationReason ||
          (order.status === 'expired'
            ? 'Hết thời hạn đặt cọc; giữ chỗ đã được giải phóng.'
            : 'Yêu cầu hủy đã được áp dụng.'),
      );
    else if (
      +new Date(previous.start_at) !== +order.startAt ||
      +new Date(previous.end_at) !== +order.endAt
    )
      await enqueueOrderStateEmail(
        unit,
        order._sqlId,
        'order_changed',
        `reschedule:${order.rescheduleCount}`,
        'Lịch chụp mới đã có hiệu lực.',
      );
    else if (emergencyNoticeEvent)
      await enqueueOrderStateEmail(
        unit,
        order._sqlId,
        'order_changed',
        `${emergencyNoticeEvent.action}:${order.version}`,
        emergencyNoticeEvent.message || 'Cập nhật thợ chụp buổi concept.',
      );
  }
}

/** Xác nhận đơn concept sau khi nhận cọc, tạo lịch chụp và gắn ekip cùng trang phục. */
export async function confirmConceptOrder(unit: SqlUnit, order: any) {
  if (order.scheduleSqlId || order.status !== 'awaiting_deposit') return;
  await validateConceptResources(unit, order, true);
  const now = new Date();
  order.scheduleSqlId = await insertConfirmedConceptSchedule(unit, {
    order_id: order._sqlId,
    class_id: null,
    yearbook_package_id: null,
    shoot_date: dayString(order.startAt),
    start_at: order.startAt,
    end_at: order.endAt,
    legacy_start_time: new Date(+order.startAt + 7 * 3600000).toISOString().slice(11, 16),
    legacy_end_time: new Date(+order.endAt + 7 * 3600000).toISOString().slice(11, 16),
    location: 'Studio',
    concept_title: `${order.snapshot.conceptName} · ${order.contactName}`,
    status: 'confirmed',
    created_at: now,
    updated_at: now,
  });
  await insertScheduleCrewLead(unit, order.scheduleSqlId, order.photographerSqlId);
  for (const costumeId of [...new Set<string>(order.costumes.map((c: any) => c.costumeSqlId))])
    await insertScheduleCostume(unit, order.scheduleSqlId, costumeId);
  order.status = 'confirmed';
  order.reservation.status = 'transferred';
}

/** Quét và chuyển các đơn concept quá hạn giữ chỗ cọc sang trạng thái hết hạn. */
export async function expireConceptOrdersSql(now = new Date()) {
  return transaction(async (unit) => {
    const rows = await findExpiredConceptOrderIds(unit, now);
    for (const row of rows) {
      const order = await loadConceptOrder(unit, String(row.order_id), undefined, true);
      order.status = 'expired';
      order.reservation.status = 'released';
      order.refundDue = netConcept(order);
      order.version++;
      await voidPendingPaymentRequests(unit, order._sqlId);
      conceptEvent(order, 'expired', 'Hết thời hạn cọc; đã giải phóng giữ chỗ.');
      await saveConceptOrder(unit, order);
    }
    return rows.length;
  }, true);
}

/** Xử lý checkout đơn concept mới (hỗ trợ idempotency), tạo hold giữ chỗ 15 phút và yêu cầu đặt cọc 30%. */
export async function checkoutConceptSql(
  by: SqlActor,
  body: any,
  keyValue: unknown,
  existingUnit?: SqlUnit,
  createdBy: SqlActor = by,
) {
  const key = commandKey(keyValue),
    fingerprint = digest(body);
  return transaction(
    async (unit) => {
      await lockActor(unit, by, [6]);
      const prior = await findPriorConceptOrderByKey(unit, by.sqlId, key);
      if (prior) {
        assert(prior.creation_fingerprint === fingerprint, 'Khóa checkout đã được dùng.');
        return {
          replay: true,
          data: await conceptOrderDto(unit, await loadConceptOrder(unit, String(prior.id), by), by),
        };
      }
      if (process.env.CUSTOMER_EMAIL_VERIFICATION_ENABLED === 'true') {
        const user = await findUserEmailVerification(unit, by.sqlId);
        assert(user?.email && user.email_verified_at, 'Xác thực email trước khi đặt cọc.', 403);
      }
      const pending = await countActivePendingConceptOrders(unit, by.sqlId);
      assert(integer(pending!.count) < 2, 'Bạn đang có hai đơn chờ cọc.');
      const { row, pkg } = await loadConceptPackage(unit, body.packageId);
      assert(
        body.packageVersion === pkg.version && body.accepted === true,
        'Kiểm tra và đồng ý giá gói hiện tại.',
      );
      const { start, end } = conceptRange(pkg, body.startAt),
        people = integer(body.people, 'Số người', pkg.minPeople || 1, pkg.maxPeople),
        phone = text(body.phone, 25);
      assert(/^(?:0\d{9}|\+84\d{9})$/.test(phone), 'Số điện thoại không hợp lệ.', 400);
      assert(
        Array.isArray(body.references) && body.references.length <= 10,
        'Tối đa 10 link ảnh mẫu.',
        400,
      );
      const now = new Date(),
        expiresAt = new Date(+now + 15 * 60000),
        snapshot = {
          ...pkg,
          printGift: readJson<Record<string, any>>(row.content, {}).printGift ?? { enabled: false },
          conceptName: row.name,
          deposit: Math.ceil((pkg.price * 30) / 100),
          policyVersion: 1,
          depositPercent: 30,
          holdMinutes: 15,
          freeFeedbackRounds: 2,
          acceptedAt: now,
        };
      const input = body.wardrobeMeasurements,
        measurementMode = input !== undefined,
        costumeInput = measurementMode && body.costumes === undefined ? [] : body.costumes;
      assert(
        Array.isArray(costumeInput) && costumeInput.length <= 100,
        'Danh sách trang phục không hợp lệ.',
        400,
      );
      const measurements: any[] = [];
      if (measurementMode) {
        assert(
          Array.isArray(input) &&
            input.length <= 100 &&
            (pkg.costumeCount > 0
              ? input.length === people
              : input.length === 0 || input.length === people) &&
            costumeInput.length === 0,
          'Điền size, chiều cao và cân nặng cho từng người để studio chuẩn bị trang phục.',
          400,
        );
        for (const person of input) {
          const size = text(person?.size, 12);
          assert(
            typeof person?.heightCm === 'number' &&
              Number.isFinite(person.heightCm) &&
              person.heightCm >= 30 &&
              person.heightCm <= 250 &&
              typeof person?.weightKg === 'number' &&
              Number.isFinite(person.weightKg) &&
              person.weightKg >= 1 &&
              person.weightKg <= 350,
            'Chiều cao hoặc cân nặng không hợp lệ.',
            400,
          );
          measurements.push({ size, heightCm: person.heightCm, weightKg: person.weightKg });
        }
      }
      const costumes: any[] = [],
        seen = new Set<string>();
      for (const costume of costumeInput) {
        const id = await unit.resolve('costumes', costume?.costumeId, ['costumes']),
          size = text(costume?.size, 12),
          key = id + ':' + size;
        assert(!seen.has(key), 'Trang phục bị trùng.', 400);
        seen.add(key);
        costumes.push({
          costumeSqlId: id,
          costumeId: await unit.external('costumes', id, 'costumes'),
          size,
          quantity: integer(costume.quantity, 'Số lượng', 1, 100),
        });
      }
      const photographerSqlId = await unit.resolve('users', body.photographerId, ['users']);
      const draft: any = {
        snapshot,
        startAt: start,
        endAt: end,
        conceptSqlId: String(row.id),
        photographerSqlId,
        costumes,
      };
      await validateConceptResources(unit, draft);
      const id = await insertConceptOrderBase(unit, {
        service_type: 'concept',
        client_id: by.sqlId,
        creation_key: key,
        creation_fingerprint: fingerprint,
        contact_name: text(body.contactName, 100),
        phone,
        note: null,
        version: 0,
        created_at: now,
        updated_at: now,
      });
      await insertConceptOrderDetail(
        unit,
        id,
        row.id,
        json(snapshot),
        people,
        text(body.brief, 4000, false),
        json(body.references.map(referenceLink)),
        start,
        end,
        start,
        expiresAt,
      );
      await insertConceptPhotographerCrew(unit, {
        order_id: id,
        user_id: photographerSqlId,
        role: 'photographer',
        phase: 'assigned',
        start_at: start,
        end_at: end,
      });
      for (const [position, person] of measurements.entries())
        await insertConceptParticipant(unit, {
          order_id: id,
          position,
          size: person.size,
          height_cm: person.heightCm,
          weight_kg: person.weightKg,
        });
      for (const costume of costumes)
        await insertConceptCostumeReservation(unit, {
          order_id: id,
          costume_id: costume.costumeSqlId,
          size: costume.size,
          quantity: costume.quantity,
          receive_date: dayString(start),
          return_date: dayString(end),
          phase: 'concept',
          status: 'held',
          expires_at: expiresAt,
          name_snapshot: costume.name,
        });
      await createPaymentRequest(unit, {
        orderId: id,
        kind: 'deposit',
        amount: snapshot.deposit,
        expiresAt,
      });
      await insertOrderEvent(unit, {
        order_id: id,
        source: 'concept',
        action: 'checkout',
        message: 'Đang giữ chỗ 15 phút; chờ cọc 30%.',
        actor_id: createdBy.sqlId,
        occurred_at: now,
      });
      return {
        replay: false,
        data: await conceptOrderDto(unit, await loadConceptOrder(unit, id, by), by),
      };
    },
    true,
    existingUnit,
  );
}

/** Thực thi command nghiệp vụ trên đơn concept kèm check idempotency và version (đổi lịch, hủy, phân công, trang phục, thanh toán, đối soát, hoàn tiền). */
export async function conceptCommandSql(
  value: string,
  by: SqlActor,
  operation: string,
  body: any,
  keyValue: unknown,
) {
  const key = commandKey(keyValue);
  return transaction(async (unit) => {
    await lockActor(unit, by);
    if (by.roles.includes(7) && !(saleConceptActions as readonly string[]).includes(operation))
      throw new SqlProblem(403, 'Sale chỉ được phân công hậu kỳ và chuẩn bị/nhận trả trang phục.');
    const order = await loadConceptOrder(unit, value, by, true),
      fingerprint = digest({ actor: by._id, operation, ...body });
    if (
      !(await claimCommand(unit, {
        scope: 'concept',
        dedupeKey: `${order._id}:${key}`,
        fingerprint,
        actorId: by.sqlId,
        orderId: order._sqlId,
        action: operation,
      }))
    )
      return conceptOrderDto(unit, order, by);
    await advanceVersion(unit, order._sqlId, body.expectedVersion);
    order.version++;
    const now = new Date();
    switch (operation) {
      case 'reschedule': {
        assert(
          ownerConcept(order, by) && canRescheduleConcept(order),
          'Chỉ được đổi một lần trước ít nhất 48 giờ.',
        );
        const range = conceptRange(order.snapshot, body.startAt);
        assert(
          +range.start >= +now + 48 * 3600000 && +range.start !== +order.startAt,
          'Chọn lịch mới trước ít nhất 48 giờ.',
          400,
        );
        order.startAt = range.start;
        order.endAt = range.end;
        await validateConceptResources(unit, order);
        order.rescheduleCount++;
        conceptEvent(order, operation, `Đã đổi lịch sang ${dayString(order.startAt)}.`, by);
        break;
      }
      case 'cancel':
        assert(ownerConcept(order, by), 'Chỉ chủ đơn được tự hủy.', 403);
        Object.assign(order, cancellationConcept(order));
        order.status = 'cancelled';
        order.reservation.status = 'released';
        break;
      case 'assign': {
        assert(
          isOperator(by) && ['confirmed', 'shot'].includes(order.status),
          'Không được phân công.',
          403,
        );
        const id = await unit.resolve('users', body.editorId, ['users']);
        assert(await lockActivePhotographerById(unit, id), 'Chọn thợ đang hoạt động.', 400);
        order.editorSqlId = id;
        break;
      }
      case 'wardrobe':
        assert(
          isOperator(by) && ['confirmed', 'shot'].includes(order.status),
          'Không được cập nhật trang phục.',
          403,
        );
        assert(
          ['prepared', 'returned'].includes(body.status) &&
            (body.status !== 'returned' || order.status === 'shot'),
          'Trạng thái không hợp lệ.',
          400,
        );
        order.wardrobe = body.status;
        break;
      case 'shot':
        assert(
          (adminConcept(by) || assignedConcept(order, by)) &&
            order.status === 'confirmed' &&
            +order.startAt <= +now,
          'Chưa thể đánh dấu đã chụp.',
        );
        order.status = 'shot';
        order.shotAt = now;
        await createPaymentRequest(unit, {
          orderId: order._sqlId,
          kind: 'balance',
          amount: order.snapshot.price - order.snapshot.deposit,
          expiresAt: new Date(+now + 30 * 86400000),
        });
        break;
      case 'balance-payment': {
        assert(ownerConcept(order, by) || adminConcept(by), 'Không được tạo khoản thu.', 403);
        assert(
          ['shot', 'completed'].includes(order.status),
          'Chỉ tạo mã thanh toán phần còn lại sau khi đã chụp.',
        );
        const config = paymentProviderConfig();
        const receivedRow = await sumNetPaymentsForOrder(unit, order._sqlId),
          remaining = Math.max(0, order.snapshot.price - integer(receivedRow!.net));
        assert(remaining > 0, 'Đơn đã thanh toán đủ.');
        const active = await lockLatestPendingBalanceRequest(unit, order._sqlId);
        const usable =
          active &&
          integer(active.amount) === remaining &&
          (!active.expires_at || +new Date(active.expires_at) > +now) &&
          active.provider === 'sepay' &&
          active.mode === config.mode &&
          active.bank_code === config.bankCode &&
          active.bank_gateway === config.bankGateway &&
          active.account_number === config.accountNumber;
        if (usable) break;
        if (active) await voidPaymentRequest(unit, String(active.id));
        await createPaymentRequest(unit, {
          orderId: order._sqlId,
          kind: 'balance',
          amount: remaining,
          expiresAt: new Date(+now + 30 * 86400000),
        });
        break;
      }
      case 'renew-payment': {
        assert(ownerConcept(order, by) || adminConcept(by), 'Không được tạo khoản thu.', 403);
        const id = await unit.resolve('payment_requests', body.paymentId),
          request = await lockPaymentRequestWithReceived(unit, id, order._sqlId);
        assert(
          request &&
            request.kind !== 'deposit' &&
            request.status === 'pending' &&
            request.expires_at &&
            +new Date(request.expires_at) <= +now &&
            ['shot', 'completed'].includes(order.status),
          'Khoản thu không thể gia hạn.',
        );
        await voidPaymentRequest(unit, id);
        const next = await createPaymentRequest(unit, {
          orderId: order._sqlId,
          kind: request.kind,
          amount: integer(request.amount) - integer(request.received),
          expiresAt: new Date(+now + 7 * 86400000),
        });
        if (request.kind === 'revision')
          await updateRevisionPaymentRequestId(unit, order._sqlId, id, next.id);
        break;
      }
      case 'manual-payment': {
        assert(adminConcept(by), 'Chỉ quản trị viên được ghi nhận thanh toán thủ công.', 403);
        assert(!['cancelled', 'expired'].includes(order.status), 'Đơn không còn hiệu lực.');
        const requestId = await unit.resolve('payment_requests', body.paymentId),
          request = await lockPaymentRequestWithReceived(unit, requestId, order._sqlId);
        assert(
          request && request.kind !== 'deposit' && request.status === 'pending',
          'Chỉ ghi nhận thu thủ công cho khoản thu còn hiệu lực sau bước đặt cọc.',
        );
        const remaining = integer(request.amount) - integer(request.received);
        assert(remaining > 0, 'Khoản thu này đã được thanh toán đủ.');
        const amount =
          body.amount !== undefined && body.amount !== ''
            ? integer(body.amount, 'Số tiền', 1, remaining)
            : remaining;
        const method =
          body.method === 'bank_transfer' || body.method === 'other' ? body.method : 'cash';
        await postPayment(unit, {
          orderId: order._sqlId,
          kind: request.kind,
          amount,
          method,
          source: 'manual',
          recordedBy: by.sqlId,
          requestId,
          receivedAt: now,
        });
        if (integer(request.received) + amount === integer(request.amount)) {
          if (request.kind === 'balance') await autoPublishDraftConceptAlbum(unit, order._sqlId);
          if (request.kind === 'extra') await requeueAwaitingExtraAlbum(unit, order._sqlId);
          if (request.kind === 'revision')
            await markRevisionRequestPaidByPayment(unit, order._sqlId, requestId);
        }
        conceptEvent(
          order,
          operation,
          `Ghi nhận thu ${method === 'cash' ? 'tiền mặt' : 'thủ công'} ${amount.toLocaleString('vi-VN')} đ.`,
          by,
        );
        break;
      }
      case 'reconcile': {
        assert(adminConcept(by), 'Chỉ quản trị viên đối soát.', 403);
        const id = await unit.resolve('sepay_receipts', body.receiptId, ['sepayreceipts']),
          note = text(body.note, 1000),
          receipt = await lockSepayReceiptById(unit, id),
          config = paymentProviderConfig();
        assert(
          receipt &&
            receipt.status === 'review' &&
            !receipt.has_conflict &&
            receipt.direction === 'in' &&
            (!receipt.order_id || String(receipt.order_id) === order._sqlId) &&
            receipt.mode === config.mode &&
            receipt.account_number === config.accountNumber &&
            receipt.gateway === config.bankGateway,
          'Chứng từ không đủ điều kiện đối soát.',
        );
        const codes = [
          ...new Set<string>(
            (receipt.content || '').toUpperCase().match(/\b(?:CONC|YUME|RENT)[A-F0-9]{16}\b/g) ||
              [],
          ),
        ];
        assert(
          !codes.length ||
            (codes.length === 1 &&
              order.paymentRequests.some((request: any) => request.reference === codes[0])),
          'Không chuyển tiền đã khớp mã khác sang đơn này.',
        );
        await updateSepayReceiptFields(unit, id, { order_id: order._sqlId });
        if (['cancelled', 'expired'].includes(order.status)) {
          await postPayment(unit, {
            orderId: order._sqlId,
            kind: 'unallocated',
            amount: integer(receipt.amount),
            source: 'sepay',
            receiptId: id,
            receivedAt: receipt.transaction_at,
          });
          order.refundDue += integer(receipt.amount);
        } else {
          const requestId = await unit.resolve('payment_requests', body.paymentId),
            request = await lockPaymentRequestWithReceived(unit, requestId, order._sqlId);
          assert(
            request &&
              request.kind !== 'deposit' &&
              request.status === 'pending' &&
              integer(receipt.amount) <= integer(request.amount) - integer(request.received) &&
              receipt.mode === request.mode &&
              receipt.account_number === request.account_number &&
              receipt.gateway === request.bank_gateway,
            'Chỉ đối soát khoản thu còn thiếu sau xác nhận; cọc có vấn đề cần hủy/hoàn rồi đặt lại.',
          );
          await postPayment(unit, {
            orderId: order._sqlId,
            kind: request.kind,
            amount: integer(receipt.amount),
            source: 'sepay',
            requestId,
            receiptId: id,
            receivedAt: receipt.transaction_at,
          });
          if (integer(request.received) + integer(receipt.amount) === integer(request.amount)) {
            if (request.kind === 'balance') await autoPublishDraftConceptAlbum(unit, order._sqlId);
            if (request.kind === 'extra') await requeueAwaitingExtraAlbum(unit, order._sqlId);
            if (request.kind === 'revision')
              await markRevisionRequestPaidByPayment(unit, order._sqlId, requestId);
          }
        }
        await updateSepayReceiptFields(unit, id, {
          status: 'applied',
          resolved_by: by.sqlId,
          resolution_note: note,
          resolved_at: now,
        });
        break;
      }
      case 'exception-cancel':
        assert(
          adminConcept(by) && !['cancelled', 'expired'].includes(order.status),
          'Chỉ admin xử lý ngoại lệ.',
          403,
        );
        {
          const reason = text(body.note, 1000),
            refundDue = integer(body.refundDue, 'Số tiền hoàn', 0, netConcept(order));
          order.status = 'cancelled';
          order.refundDue = refundDue;
          order.retained = netConcept(order) - refundDue;
          order.reservation.status = 'released';
          conceptEvent(order, operation, `Ngoại lệ hủy: ${reason}; cần hoàn ${refundDue} đ.`, by);
        }
        break;
      case 'photographer-emergency': {
        assert(adminConcept(by), 'Chỉ quản trị viên được báo thợ nghỉ đột xuất.', 403);
        assert(
          order.status === 'confirmed',
          'Chỉ báo nghỉ đột xuất cho đơn concept đã xác nhận lịch chụp.',
        );
        const reason = text(body.note || '', 500, false);
        const currentPhotographer = order.photographerSqlId
          ? await findUserDisplayName(unit, order.photographerSqlId)
          : null;
        const photographerName =
          currentPhotographer?.name || currentPhotographer?.username || 'Thợ chụp';
        if (order.photographerSqlId) {
          await insertPhotographerUnavailability(
            unit,
            order.photographerSqlId,
            new Date(order.startAt),
            new Date(order.endAt),
            reason || `Nghỉ đột xuất buổi chụp concept ${order.snapshot.conceptName || ''}`.trim(),
          );
        }
        conceptEvent(
          order,
          operation,
          `Thợ chụp ${photographerName} có việc nghỉ đột xuất${reason ? ` (${reason})` : ''}. Mời bạn vào chi tiết đơn để chọn đổi thợ trống lịch buổi này hoặc hủy đơn và được hoàn tiền 100%.`,
          by,
        );
        break;
      }
      case 'swap-photographer': {
        assert(
          ownerConcept(order, by) || adminConcept(by),
          'Chỉ chủ đơn hoặc quản trị viên được đổi thợ chụp.',
          403,
        );
        assert(
          order.status === 'confirmed' && !!activePhotographerEmergency(order),
          'Đơn không ở trạng thái chờ chọn đổi thợ do nghỉ đột xuất.',
        );
        const newPhotographerSqlId = await unit.resolve('users', body.photographerId, ['users']);
        assert(
          newPhotographerSqlId !== order.photographerSqlId,
          'Vui lòng chọn một thợ chụp khác thợ đang nghỉ đột xuất.',
          400,
        );
        assert(
          await lockActivePhotographerById(unit, newPhotographerSqlId),
          'Thợ chụp được chọn không còn hoạt động.',
          400,
        );
        assert(
          await photographerFree(
            unit,
            newPhotographerSqlId,
            new Date(order.startAt),
            new Date(order.endAt),
            order._sqlId,
          ),
          'Thợ chụp vừa được chọn không còn trống lịch trong khung giờ này. Vui lòng chọn thợ khác.',
        );
        await replaceConceptOrderPhotographer(
          unit,
          order._sqlId,
          order.scheduleSqlId,
          newPhotographerSqlId,
        );
        order.photographerSqlId = newPhotographerSqlId;
        const newUser = await findUserDisplayName(unit, newPhotographerSqlId);
        const newName = newUser?.name || newUser?.username || 'thợ mới';
        conceptEvent(
          order,
          operation,
          `Đã đổi sang thợ chụp ${newName} cho buổi chụp concept theo lựa chọn của khách hàng.`,
          by,
        );
        break;
      }
      case 'emergency-refund': {
        assert(
          ownerConcept(order, by) || adminConcept(by),
          'Chỉ chủ đơn hoặc quản trị viên được yêu cầu hoàn tiền 100%.',
          403,
        );
        assert(
          order.status === 'confirmed' && !!activePhotographerEmergency(order),
          'Đơn không ở trạng thái chờ xử lý thợ nghỉ đột xuất.',
        );
        const totalRefund = netConcept(order);
        order.status = 'cancelled';
        order.reservation.status = 'released';
        order.retained = 0;
        order.refundDue = totalRefund;
        conceptEvent(
          order,
          operation,
          `Khách hàng chọn hủy buổi chụp và hoàn tiền 100% (${totalRefund.toLocaleString('vi-VN')} đ) do thợ chụp có việc đột xuất.`,
          by,
        );
        break;
      }
      case 'refund': {
        assert(adminConcept(by), 'Chỉ quản trị viên ghi hoàn tiền.', 403);
        const amount = integer(body.amount, 'Số tiền', 1, order.refundDue),
          reference = text(body.reference, 120);
        assert(
          !order.payments.some((p: any) => p.kind === 'refund' && p.reference === reference),
          'Chứng từ hoàn đã được ghi.',
        );
        await postPayment(unit, {
          orderId: order._sqlId,
          kind: 'refund',
          amount,
          reference,
          source: 'manual',
          recordedBy: by.sqlId,
          receivedAt: now,
        });
        order.refundDue -= amount;
        break;
      }
      default:
        throw new SqlProblem(404, 'Không có thao tác này.');
    }
    if (['cancelled', 'expired'].includes(order.status))
      await voidPendingPaymentRequests(unit, order._sqlId);
    if (
      ![
        'manual-payment',
        'photographer-emergency',
        'swap-photographer',
        'emergency-refund',
      ].includes(operation)
    ) {
      conceptEvent(
        order,
        operation,
        operation === 'shot'
          ? 'Buổi chụp hoàn tất; mời thanh toán phần còn lại.'
          : 'Đã cập nhật hồ sơ đơn.',
        by,
      );
    }
    await saveConceptOrder(unit, order);
    return conceptOrderDto(unit, await loadConceptOrder(unit, order._sqlId, by), by);
  }, true);
}

/** Liệt kê danh sách đơn concept phân trang theo vai trò người dùng và bộ lọc trạng thái. */
export async function listConceptOrders(by: SqlActor, query: Record<string, any>) {
  await runThrottledExpiry('concept-orders', () => expireConceptOrdersSql());
  const page = integer(query.page ?? 1, 'Trang', 1, 100000),
    limit = integer(query.limit ?? 20, 'Số dòng', 1, 100),
    statuses =
      query.view !== undefined
        ? conceptStatuses(query.view)
        : query.status
          ? [String(query.status)]
          : undefined;
  const clauses = ["o.service_type='concept'"],
    params: unknown[] = [];
  if (!isOperator(by)) {
    if (by.roles.includes(6)) {
      clauses.push('o.client_id=?');
      params.push(by.sqlId);
    } else if (by.roles.includes(3)) {
      clauses.push(
        "EXISTS (SELECT 1 FROM order_crew c WHERE c.order_id=o.id AND c.phase='assigned' AND c.user_id=?)",
      );
      params.push(by.sqlId);
    } else throw new SqlProblem(403, 'Không có quyền xem đơn concept.');
  }
  if (statuses) {
    clauses.push(`c.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  const where = clauses.join(' AND ');
  const { total, rows } = await readSql(async (unit) => ({
    total: await countConceptOrders(unit, where, params),
    rows: await findConceptOrderIds(unit, where, params, limit, (page - 1) * limit),
  }));
  const data = await mapWithConcurrency(rows, 6, (row) =>
    readSql(async (unit) =>
      conceptOrderDto(unit, await loadConceptOrder(unit, String(row.id), by), by),
    ),
  );
  return { data, pagination: { page, limit, total: integer(total!.count) } };
}

/** Lấy danh sách thợ chụp đang active kèm external ID cho nhân sự điều phối. */
export async function listConceptStaffPhotographers() {
  return readSql(async (unit) =>
    Promise.all(
      (await findActivePhotographers(unit)).map(async (user) => ({
        _id: await unit.external('users', user.id, 'users'),
        name: user.name,
        username: user.username,
      })),
    ),
  );
}

/** Lấy danh sách các lịch hold đơn concept đang chờ cọc để hiển thị lên calendar. */
export async function listConceptCalendarHolds(by: SqlActor) {
  return readSql(async (unit) => {
    const rows = await findActiveConceptCalendarHoldOrderIds(unit, isOperator(by), by.sqlId),
      data = [];
    for (const row of rows) {
      const order = await loadConceptOrder(unit, String(row.id), by);
      const user = await findUserDisplayName(unit, order.photographerSqlId);
      data.push({
        _id: 'concept:' + order._id,
        shootDate: order.startAt,
        startTime: new Date(+order.startAt + 7 * 3600000).toISOString().slice(11, 16),
        endTime: new Date(+order.endAt + 7 * 3600000).toISOString().slice(11, 16),
        status: 'pending',
        className: 'Giữ chỗ concept · ' + order.snapshot.name,
        leadName: user?.name || user?.username,
        notes: 'Hạn cọc: ' + new Date(order.reservation.expiresAt).toISOString(),
      });
    }
    return data;
  });
}

/** Lấy thông tin chi tiết của một đơn concept sau khi xử lý hết hạn quá giờ giữ chỗ. */
export async function getConceptOrderById(by: SqlActor, orderId: string) {
  await runThrottledExpiry('concept-orders', () => expireConceptOrdersSql());
  return readSql(async (unit) =>
    conceptOrderDto(unit, await loadConceptOrder(unit, orderId, by), by),
  );
}

/** Lấy portfolio công khai của một thợ chụp. */
export async function getConceptPhotographerPortfolio(photographerId: string) {
  return readSql((unit) => publicPortfolio(unit, photographerId));
}

/** Kiểm tra và trả về các khung giờ chụp concept còn trống theo gói và ngày. */
export async function getConceptAvailability(rawPackageId: unknown, rawDay: unknown) {
  return readSql(async (unit) => {
    const { row, pkg } = await loadConceptPackage(unit, rawPackageId),
      day = text(rawDay, 10);
    assert(
      /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        Number.isFinite(+new Date(day + 'T00:00:00+07:00')) &&
        dayString(new Date(day + 'T00:00:00+07:00')) === day,
      'Ngày không hợp lệ.',
      400,
    );
    const slots = await availableConceptSlots(unit, String(row.id), pkg, day);
    return { day, available: !!slots.length, slots };
  });
}

/** Lấy danh sách trang phục thuộc concept kèm số lượng tồn kho khả dụng theo từng size. */
export async function listConceptAvailableCostumes(rawPackageId: unknown, rawStartAt: unknown) {
  return readSql(async (unit) => {
    const { row, pkg } = await loadConceptPackage(unit, rawPackageId),
      { start, end } = conceptRange(pkg, rawStartAt),
      costumes = await findConceptClothingCostumes(unit, row.id),
      result = [];
    for (const costume of costumes) {
      const sizes = await findGoodCostumeInventorySizes(unit, costume.id),
        available: Record<string, number> = {};
      for (const size of sizes) {
        available[size.size] = await rentalStockAvailable(
          unit,
          String(costume.id),
          size.size,
          start,
          end,
        );
      }
      result.push({
        _id: await unit.external('costumes', costume.id, 'costumes'),
        name: costume.name,
        available,
      });
    }
    return result;
  });
}
