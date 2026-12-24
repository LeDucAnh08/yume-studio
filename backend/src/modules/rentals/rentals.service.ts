import { randomBytes } from 'node:crypto';
import {
  integer,
  json,
  mapWithConcurrency,
  readSql,
  runThrottledExpiry,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { advanceVersion, claimCommand, commandKey, digest } from '../../mysql/commands';
import { lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
import { enqueueOrderStateEmail } from '../notifications/email.service';
import { collectableLimit, paymentRequestsForOrder } from '../payments/payments.dto';
import { createPaymentRequest, postPayment } from '../payments/payments.service';
import { isOperator, saleRentalActions } from '../sale/salePolicy';
import {
  availableStockForPeriod,
  calendarDay,
  changeDto,
  DAY,
  dayString,
  netRental,
  quoteDto,
  rentalCashRoundingSurplus,
  rentalCharge,
  rentalDto,
  rentalEvent,
  rentalOccupancy,
  rentalPaid,
  rentalPayable,
  rentalPeriod,
  rentalPolicy,
  rentalSettledCharge,
  rentalViewStatuses,
  settlementDto,
  validateRentalDates,
} from './rentals.dto';
import {
  addConditionCostumeInventory,
  clearCurrentOrderChanges,
  clearCurrentQuotes,
  clearCurrentSettlements,
  countActivePendingAutoRentals,
  countRentals,
  deductGoodCostumeInventory,
  findConfirmedAutoRentalOrderIdsByCostumes,
  findCostumeImageUrl,
  findCostumeIsRentalItem,
  findExpiredAutoRentalOrderIds,
  findGoodCostumeInventoryBulk,
  findHeldCostumeReservationsBulk,
  findHeldCostumeReservationsForSize,
  findOrderChanges,
  findOrderChangeStatus,
  findOrderEvents,
  findOrderFeedback,
  findOrderPayments,
  findOrderQuotes,
  findOrderSettlements,
  findOverdueCheckedOutRentalCostumeIds,
  findPreviousRentalStatus,
  findPriorRentalOrderByKey,
  findRentalCostumeById,
  findRentalOrderIds,
  findRentalOrderRow,
  findRentalRequestedItems,
  findRentalReturns,
  findUnknownScheduleCostumeConflictsBulk,
  hasGoodCostumeInventory,
  hasUnknownScheduleCostumeConflict,
  insertOrderChangeRow,
  insertOrderEvent,
  insertQuoteLine,
  insertQuoteRow,
  insertRentalCostumeReservation,
  insertRentalOrderBase,
  insertRentalOrderDetail,
  insertRentalRequestedItem,
  insertSettlementCharge,
  insertSettlementRow,
  releaseRentalCostumeReservations,
  sumGoodCostumeInventory,
  updateOrderChangeRow,
  updateOrderFields,
  updateQuoteRow,
  updateRentalOrderFields,
  updateSettlementRow,
  upsertOrderFeedback,
  upsertRentalReturn,
  voidPendingPaymentRequests,
} from './rentals.repository';

/** Kiểm tra điều kiện nghiệp vụ và ném SqlProblem nếu không thỏa mãn. */
function assert(ok: unknown, message: string, status = 409): asserts ok {
  if (!ok) throw new SqlProblem(status, message);
}

/** Tự động chuyển đơn sang hoàn tất nếu đã trả đồ, chốt đối soát và thanh toán đủ. */
const complete = (order: any) => {
  if (
    order.status === 'returned' &&
    order.settlement?.acceptedAt &&
    netRental(order) >= order.settlement.total &&
    netRental(order) - order.settlement.total <=
      rentalCashRoundingSurplus(order, order.settlement.total)
  )
    order.status = 'completed';
};
/** Tạo bản sao lưu trữ không chứa ID SQL nội bộ để đưa vào lịch sử. */
const archive = (row: any) => ({ ...structuredClone(row), _sqlId: undefined });

/** Tính số lượng tồn kho khả dụng của một mẫu và size trong khoảng ngày thuê. */
export async function rentalStockAvailable(
  unit: SqlUnit,
  costumeId: string,
  size: string,
  receiveDate: Date,
  returnDate: Date,
  excludeOrder?: string,
) {
  const good = await sumGoodCostumeInventory(unit, costumeId, size);
  const held = await findHeldCostumeReservationsForSize(unit, costumeId, size, excludeOrder);
  const rows = rentalOccupancy(held);
  // A legacy schedule selecting only costume IDs has no reliable per-size stock.
  const unknown = await hasUnknownScheduleCostumeConflict(
    unit,
    costumeId,
    receiveDate,
    returnDate,
    excludeOrder,
  );
  if (unknown) return 0;
  return availableStockForPeriod(
    integer(good?.quantity ?? 0),
    rows,
    dayString(receiveDate),
    dayString(returnDate),
  );
}

/** Đọc snapshot tồn kho khả dụng cho catalog; bước xác nhận đơn vẫn lock và kiểm tra lại bằng rentalStockAvailable. */
export async function rentalCatalogStock(
  unit: SqlUnit,
  ids: string[],
  receiveDate: Date,
  returnDate: Date,
) {
  const result = new Map<string, Record<string, number>>();
  if (!ids.length) return result;
  const good = await findGoodCostumeInventoryBulk(unit, ids);
  const held = await findHeldCostumeReservationsBulk(unit, ids);
  const unknown = await findUnknownScheduleCostumeConflictsBulk(unit, ids, receiveDate, returnDate);
  const blocked = new Set(unknown.map((row) => String(row.costume_id))),
    holds = new Map<string, Record<string, any>[]>();
  for (const row of held) {
    const key = String(row.costume_id) + ':' + row.size;
    const rows = holds.get(key) || [];
    rows.push(row);
    holds.set(key, rows);
  }
  for (const row of good) {
    const id = String(row.costume_id);
    if (blocked.has(id)) continue;
    const quantity = availableStockForPeriod(
      integer(row.quantity),
      rentalOccupancy(holds.get(id + ':' + row.size) || []),
      dayString(receiveDate),
      dayString(returnDate),
    );
    if (quantity > 0) {
      const sizes = result.get(id) || {};
      sizes[row.size] = quantity;
      result.set(id, sizes);
    }
  }
  return result;
}

/** Kiểm tra tồn kho khả dụng cho toàn bộ dòng trang phục trong báo giá đơn thuê. */
export async function ensureRentalStock(unit: SqlUnit, quote: any, excludeOrder?: string) {
  const days = integer(quote.turnaroundDays ?? 0, 'Ngày chuẩn bị', 0, 14),
    end = new Date(+calendarDay(quote.returnDate) + days * DAY);
  const requested = new Map<string, { line: any; id: string; quantity: number }>();
  for (const line of quote.lines) {
    const id = line.costumeSqlId || (await unit.resolve('costumes', line.costumeId, ['costumes'])),
      key = id + ':' + line.size,
      prior = requested.get(key);
    if (prior) prior.quantity += line.quantity;
    else requested.set(key, { line, id, quantity: line.quantity });
  }
  for (const { line, id, quantity } of requested.values()) {
    if (quote.pricingMode) {
      const costume = await findCostumeIsRentalItem(unit, id);
      if (!costume?.is_rental_item)
        throw new SqlProblem(409, 'Mẫu này không còn được phép cho thuê.');
    }
    if (
      (await rentalStockAvailable(unit, id, line.size, quote.receiveDate, end, excludeOrder)) <
      quantity
    )
      throw new SqlProblem(409, `Không đủ ${line.name || 'trang phục'}, size ${line.size}.`);
  }
}

/** Xác thực và chuẩn hóa danh sách dòng trang phục thuê từ dữ liệu đầu vào. */
export async function rentalLines(unit: SqlUnit, input: unknown, quoted = false, daily = true) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 30)
    throw new SqlProblem(400, 'Cần 1–30 dòng trang phục/phụ kiện.');
  const seen = new Set<string>(),
    lines = [];
  for (const value of input) {
    const id = await unit.resolve('costumes', value?.costumeId, ['costumes']);
    const costume = await findRentalCostumeById(unit, id);
    const size = typeof value?.size === 'string' ? value.size.trim() : '';
    if (!costume || !size || size.length > 12 || !(await hasGoodCostumeInventory(unit, id, size)))
      throw new SqlProblem(400, 'Mẫu hoặc kích cỡ chưa được phép cho thuê.');
    if (seen.has(id + ':' + size))
      throw new SqlProblem(400, 'Mỗi mẫu và kích cỡ chỉ chọn một lần.');
    seen.add(id + ':' + size);
    const price = quoted
      ? value.unitPrice
      : daily
        ? costume.rental_daily_price
        : costume.rental_price;
    if (price === null || price === undefined)
      throw new SqlProblem(409, 'Mẫu chưa cấu hình giá thuê/ngày. Vui lòng liên hệ studio.');
    lines.push({
      costumeId: await unit.external('costumes', id, 'costumes'),
      costumeSqlId: id,
      name: costume.name,
      size,
      quantity: integer(value.quantity, 'Số lượng', 1, 10000),
      unitPrice: integer(price, 'Đơn giá', daily ? 1 : 0, 100_000_000_000),
    });
  }
  return lines;
}

/** Tải đầy đủ dữ liệu đơn thuê (báo giá, đối soát, thanh toán, reservation), kiểm tra quyền xem và hỗ trợ lock FOR UPDATE. */
export async function loadRental(
  unit: SqlUnit,
  value: string,
  by?: SqlActor,
  lock = false,
): Promise<any> {
  const id = await unit.resolve('orders', value, ['rentalorders']);
  const row = await findRentalOrderRow(unit, id, lock);
  if (
    !row ||
    (by &&
      !by.roles.some((role) => role === 1 || role === 7) &&
      (!by.roles.includes(6) || String(row.client_id) !== by.sqlId))
  )
    throw new SqlProblem(404, 'Không tìm thấy đơn thuê.');
  const quotes = await findOrderQuotes(unit, id),
    settlements = await findOrderSettlements(unit, id),
    changes = await findOrderChanges(unit, id);
  const currentQuote = quotes.find((q) => q.is_current),
    currentSettlement = settlements.find((s) => s.is_current),
    currentChange = changes.find((c) => c.is_current);
  const requests = await paymentRequestsForOrder(unit, id);
  return {
    _sqlId: id,
    _id: await unit.external('orders', id, 'rentalorders'),
    clientSqlId: String(row.client_id),
    client: await unit.external('users', row.client_id, 'users'),
    version: row.version,
    contactName: row.contact_name,
    phone: row.phone,
    note: row.note || '',
    status: row.status,
    pricingMode: row.pricing_mode || undefined,
    autoCheckout: !!row.auto_checkout,
    policyVersion: row.policy_version || undefined,
    paymentLockedAt: row.payment_locked_at || undefined,
    reservation: row.reservation_status
      ? { status: row.reservation_status, expiresAt: row.reservation_expires_at }
      : undefined,
    reservationIssue: row.reservation_issue || undefined,
    requestedReceiveDate: row.requested_receive_date
      ? calendarDay(row.requested_receive_date)
      : undefined,
    requestedReturnDate: row.requested_return_date
      ? calendarDay(row.requested_return_date)
      : undefined,
    requestedLines: await Promise.all(
      (await findRentalRequestedItems(unit, id)).map(async (line) => ({
        costumeId: await unit.external('costumes', line.costume_id, 'costumes'),
        costumeSqlId: String(line.costume_id),
        name: line.name_snapshot,
        size: line.size,
        quantity: line.quantity,
        unitPrice: line.unit_price === null ? undefined : integer(line.unit_price),
      })),
    ),
    quote: currentQuote ? await quoteDto(unit, currentQuote) : null,
    quoteHistory: await Promise.all(
      quotes.filter((q) => !q.is_current).map((q) => quoteDto(unit, q)),
    ),
    settlement: currentSettlement ? await settlementDto(unit, currentSettlement) : undefined,
    settlementHistory: await Promise.all(
      settlements.filter((s) => !s.is_current).map((s) => settlementDto(unit, s)),
    ),
    change: currentChange ? await changeDto(unit, currentChange) : null,
    changeHistory: await Promise.all(
      changes.filter((c) => !c.is_current).map((c) => changeDto(unit, c)),
    ),
    checkedOutAt: row.checked_out_at || undefined,
    returnedAt: row.returned_at || undefined,
    returns: await Promise.all(
      (await findRentalReturns(unit, id)).map(async (r) => ({
        costumeId: await unit.external('costumes', r.costume_id, 'costumes'),
        costumeSqlId: String(r.costume_id),
        size: r.size,
        good: r.good,
        damaged: r.damaged,
        lost: r.lost,
      })),
    ),
    payments: await Promise.all(
      (await findOrderPayments(unit, id)).map(async (p) => ({
        _id: await unit.external('payments', p.id),
        kind: p.kind,
        amount: integer(p.amount),
        method: p.method || undefined,
        reference: p.reference || undefined,
        at: p.received_at,
      })),
    ),
    paymentRequests: requests,
    events: (await findOrderEvents(unit, id)).map((e) => ({
      _sqlId: String(e.id),
      action: e.action,
      message: e.message,
      at: e.occurred_at,
    })),
    feedback: await findOrderFeedback(unit, id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Lưu mới hoặc cập nhật bản ghi báo giá và các dòng chi tiết của đơn thuê. */
async function saveQuote(unit: SqlUnit, orderId: string, quote: any, current: boolean) {
  const row = {
    order_id: orderId,
    version: quote.version ?? null,
    is_current: current,
    currency: 'VND',
    pricing_mode: quote.pricingMode || null,
    rental_days: quote.rentalDays ?? null,
    turnaround_days: quote.turnaroundDays ?? null,
    fee: quote.fee ?? null,
    deposit_required: quote.deposit,
    deposit_kind: quote.depositKind || null,
    deposit_percent: quote.depositPercent ?? null,
    receive_date: dayString(quote.receiveDate),
    return_date: dayString(quote.returnDate),
    terms: json(quote.terms || []),
    proposed_at: quote.proposedAt || null,
    accepted_at: quote.acceptedAt || null,
  };
  if (quote._sqlId) await updateQuoteRow(unit, quote._sqlId, row);
  else {
    quote._sqlId = await insertQuoteRow(unit, row);
    for (const [position, line] of quote.lines.entries())
      await insertQuoteLine(unit, {
        quote_id: quote._sqlId,
        position,
        label: line.name,
        costume_id:
          line.costumeSqlId || (await unit.resolve('costumes', line.costumeId, ['costumes'])),
        size: line.size,
        quantity: line.quantity,
        unit_price: line.unitPrice,
      });
  }
}

/** Đồng bộ toàn bộ thay đổi của đơn thuê, báo giá, đối soát, giữ chỗ và email thông báo xuống SQL. */
export async function saveRental(unit: SqlUnit, order: any) {
  const id = order._sqlId;
  const previous =
    process.env.EMAIL_ENABLED !== 'false' ? await findPreviousRentalStatus(unit, id) : null;
  const priorChange =
    previous && order.change?.status === 'applied' && order.change._sqlId
      ? await findOrderChangeStatus(unit, order.change._sqlId, id)
      : null;
  await updateOrderFields(unit, id, {
    version: order.version,
    contact_name: order.contactName,
    phone: order.phone,
    note: order.note,
    updated_at: new Date(),
  });
  await updateRentalOrderFields(unit, id, {
    status: order.status,
    pricing_mode: order.pricingMode || null,
    auto_checkout: order.autoCheckout,
    policy_version: order.policyVersion || null,
    payment_locked_at: order.paymentLockedAt || null,
    reservation_status: order.reservation?.status || null,
    reservation_expires_at: order.reservation?.expiresAt || null,
    reservation_issue: order.reservationIssue || null,
    checked_out_at: order.checkedOutAt || null,
    returned_at: order.returnedAt || null,
  });
  await clearCurrentQuotes(unit, id);
  for (const quote of order.quoteHistory) await saveQuote(unit, id, quote, false);
  if (order.quote) await saveQuote(unit, id, order.quote, true);
  await clearCurrentSettlements(unit, id);
  for (const [settlement, current] of [
    ...order.settlementHistory.map((s: any) => [s, false]),
    ...(order.settlement ? [[order.settlement, true]] : []),
  ]) {
    const row = {
      order_id: id,
      version: settlement.version ?? null,
      is_current: current,
      total: settlement.total,
      note: settlement.note || null,
      proposed_at: settlement.proposedAt || null,
      accepted_at: settlement.acceptedAt || null,
    };
    if (settlement._sqlId) await updateSettlementRow(unit, settlement._sqlId, row);
    else {
      settlement._sqlId = await insertSettlementRow(unit, row);
      for (const [position, charge] of settlement.charges.entries())
        await insertSettlementCharge(unit, {
          settlement_id: settlement._sqlId,
          position,
          label: charge.label,
          amount: charge.amount,
        });
    }
  }
  await clearCurrentOrderChanges(unit, id);
  for (const [change, current] of [
    ...order.changeHistory.map((c: any) => [c, false]),
    ...(order.change ? [[order.change, true]] : []),
  ]) {
    const row = {
      order_id: id,
      kind: change.kind,
      status: change.status,
      is_current: current,
      proposed: json({
        ...(change.returnDate ? { returnDate: change.returnDate } : {}),
        ...(change.finalFee !== undefined ? { finalFee: change.finalFee } : {}),
      }),
      note: change.note || null,
      terms: json(change.terms || []),
      requested_at: change.at || null,
      accepted_at: change.acceptedAt || null,
    };
    if (change._sqlId) await updateOrderChangeRow(unit, change._sqlId, row);
    else {
      change._sqlId = await insertOrderChangeRow(unit, row);
      change._id = change._sqlId;
    }
  }
  for (const event of order.events.filter((e: any) => !e._sqlId))
    event._sqlId = await insertOrderEvent(unit, {
      order_id: id,
      source: 'rental',
      action: event.action,
      message: event.message || '',
      actor_id: event.actorSqlId || null,
      occurred_at: event.at || new Date(),
    });
  if (order.feedback?.at && !order.feedback._saved) {
    await upsertOrderFeedback(
      unit,
      id,
      order.feedback.rating,
      order.feedback.comment || '',
      order.feedback.at,
    );
    order.feedback._saved = true;
  }
  if (order.returns.length) {
    for (const value of order.returns)
      await upsertRentalReturn(
        unit,
        id,
        value.costumeSqlId || (await unit.resolve('costumes', value.costumeId, ['costumes'])),
        value.size,
        value.good,
        value.damaged,
        value.lost,
      );
  }
  await releaseRentalCostumeReservations(unit, id);
  const cleaning =
    order.autoCheckout &&
    ['returned', 'completed'].includes(order.status) &&
    order.returnedAt &&
    (order.quote?.turnaroundDays || 0) > 0;
  const active =
    cleaning ||
    (!order.returnedAt && ['confirmed', 'checked_out'].includes(order.status)) ||
    (order.status === 'awaiting_deposit' &&
      order.reservation?.status === 'held' &&
      +new Date(order.reservation.expiresAt) > Date.now());
  if (active && order.quote)
    for (const line of order.quote.lines)
      if (
        !cleaning ||
        (order.returns.find((r: any) => r.costumeId === line.costumeId && r.size === line.size)
          ?.good || 0) > 0
      )
        await insertRentalCostumeReservation(unit, {
          order_id: id,
          costume_id:
            line.costumeSqlId || (await unit.resolve('costumes', line.costumeId, ['costumes'])),
          size: line.size,
          quantity: cleaning
            ? order.returns.find((r: any) => r.costumeId === line.costumeId && r.size === line.size)
                ?.good || 0
            : line.quantity,
          receive_date: dayString(cleaning ? order.returnedAt : order.quote.receiveDate),
          return_date: dayString(cleaning ? order.returnedAt : order.quote.returnDate),
          phase: 'rental',
          status: order.status === 'awaiting_deposit' ? 'held' : 'confirmed',
          expires_at: order.reservation?.expiresAt || null,
        });
  if (previous) {
    if (['cancelled', 'expired'].includes(order.status) && previous.status !== order.status)
      await enqueueOrderStateEmail(
        unit,
        id,
        'order_cancelled',
        `${order.status}:${order.version}`,
        order.reservationIssue ||
          order.change?.note ||
          (order.status === 'expired'
            ? 'Hết thời hạn đặt cọc; giữ hàng đã được giải phóng.'
            : 'Yêu cầu hủy đã được áp dụng.'),
      );
    else if (
      order.change?.status === 'applied' &&
      order.change.kind === 'extend' &&
      priorChange?.status !== 'applied'
    )
      await enqueueOrderStateEmail(
        unit,
        id,
        'order_changed',
        `change:${order.change._sqlId}`,
        order.change.note || 'Gia hạn thuê trang phục đã được đồng ý và áp dụng.',
      );
  }
}

/** Xác nhận giữ hàng cho đơn thuê khi đã đồng ý báo giá và nhận đủ tiền cọc. */
export async function confirmRentalOrder(unit: SqlUnit, order: any) {
  if (
    !order.quote?.acceptedAt ||
    !['awaiting_deposit', 'ready_to_confirm', 'expired', 'payment_review'].includes(order.status) ||
    netRental(order) < order.quote.deposit ||
    ['requested', 'proposed'].includes(order.change?.status)
  )
    return;
  try {
    if (dayString(order.quote.receiveDate) < dayString(new Date()))
      throw new SqlProblem(409, 'Ngày nhận đã qua; cần thỏa thuận lại.');
    if (
      order.autoCheckout &&
      (!order.reservation ||
        order.reservation.status !== 'held' ||
        +new Date(order.reservation.expiresAt) <= Date.now())
    )
      validateRentalDates(order.quote);
    await ensureRentalStock(unit, order.quote, order._sqlId);
    order.status = 'confirmed';
    order.reservation = { ...order.reservation, status: 'confirmed' };
    order.reservationIssue = undefined;
  } catch (error) {
    if (!(error instanceof SqlProblem) || error.status !== 409) throw error;
    order.reservationIssue = error.message;
    rentalEvent(
      order,
      'resources.unavailable',
      'Đã nhận cọc nhưng chưa giữ được hàng. Studio cần xử lý: ' + error.message,
    );
  }
}

/** Rà soát lại khả năng giao hàng của các đơn thuê tự động đã xác nhận khi tồn kho thay đổi. */
export async function auditRentalFulfillmentSql(unit: SqlUnit, costumeIds: string[]) {
  if (!costumeIds.length) return;
  const affected = await findConfirmedAutoRentalOrderIdsByCostumes(unit, costumeIds);
  for (const row of affected) {
    const order = await loadRental(unit, String(row.order_id), undefined, true);
    let issue: string | undefined;
    try {
      await ensureRentalStock(unit, order.quote, order._sqlId);
    } catch (error) {
      if (!(error instanceof SqlProblem) || error.status >= 500) throw error;
      issue = 'Cần xử lý giao hàng: ' + error.message;
    }
    if (issue && issue !== order.reservationIssue) {
      order.reservationIssue = issue;
      order.version++;
      rentalEvent(
        order,
        'fulfillment.issue',
        issue + ' Studio cần kiểm tra và hoàn tiền nếu không thể giao.',
      );
      await saveRental(unit, order);
    } else if (!issue && order.reservationIssue?.startsWith('Cần xử lý giao hàng: ')) {
      order.reservationIssue = undefined;
      order.version++;
      await saveRental(unit, order);
    }
  }
}

/** Giải phóng giữ hàng các đơn thuê tự động quá hạn cọc và rà soát đơn quá hạn trả. */
export async function expireRentalOrdersSql(now = new Date()) {
  return transaction(async (unit) => {
    const rows = await findExpiredAutoRentalOrderIds(unit, now);
    for (const row of rows) {
      const order = await loadRental(unit, String(row.order_id), undefined, true);
      order.status = 'expired';
      order.reservation.status = 'expired';
      order.version++;
      await voidPendingPaymentRequests(unit, order._sqlId);
      rentalEvent(order, 'expired', 'Hết thời hạn cọc; đã giải phóng giữ hàng.');
      await saveRental(unit, order);
    }
    const overdue = await findOverdueCheckedOutRentalCostumeIds(unit, dayString(now));
    await auditRentalFulfillmentSql(
      unit,
      overdue.map((row) => String(row.costume_id)),
    );
    return rows.length;
  }, true);
}

/** Tạo đơn thuê tự động mới với idempotency key, hold hàng theo policy và tạo yêu cầu đặt cọc. */
export async function createRentalSql(
  by: SqlActor,
  body: any,
  value: unknown,
  existingUnit?: SqlUnit,
  createdBy: SqlActor = by,
) {
  const key = commandKey(value),
    period = rentalPeriod(body.receiveDate, body.returnDate, false);
  const input = {
    contactName: text(body.contactName, 120),
    phone: text(body.phone, 20),
    note: text(body.note, 2000, false),
    receiveDate: period.receiveDate,
    returnDate: period.returnDate,
  };
  assert(/^[+\d][\d\s.-]{7,19}$/.test(input.phone), 'Số điện thoại không hợp lệ.', 400);
  assert(Array.isArray(body.lines), 'Danh sách mẫu không hợp lệ.', 400);
  const fingerprint = digest({
    ...input,
    termsAccepted: body.termsAccepted,
    policyVersion: body.policyVersion,
    lines: body.lines.map((line: any) => ({
      costumeId: line?.costumeId,
      size: line?.size,
      quantity: line?.quantity,
    })),
  });
  return transaction(
    async (unit) => {
      await lockActor(unit, by, [6]);
      const prior = await findPriorRentalOrderByKey(unit, by.sqlId, key);
      if (prior) {
        assert(prior.creation_fingerprint === fingerprint, 'Khóa gửi đã dùng cho nội dung khác.');
        return {
          replay: true,
          data: await rentalDto(unit, await loadRental(unit, String(prior.id), by), by),
        };
      }
      const policy = rentalPolicy();
      assert(
        body.termsAccepted === true && body.policyVersion === policy.version,
        'Vui lòng đọc và đồng ý điều khoản thuê hiện hành.',
        400,
      );
      const waiting = await countActivePendingAutoRentals(unit, by.sqlId);
      assert(
        integer(waiting!.count) < policy.maxPending,
        `Bạn đang có ${policy.maxPending} đơn chờ cọc. Hoàn tất hoặc chờ hết hạn trước khi đặt thêm.`,
      );
      validateRentalDates(period);
      const lines = await rentalLines(unit, body.lines),
        fee = integer(
          lines.reduce((sum, line) => sum + line.unitPrice * line.quantity * period.rentalDays, 0),
          'Phí thuê',
          1,
          100_000_000_000,
        ),
        deposit = Math.ceil((fee * 30) / 100),
        now = new Date(),
        expiresAt = new Date(+now + policy.holdMinutes * 60000);
      const quote = {
        version: 1,
        pricingMode: 'daily',
        turnaroundDays: policy.turnaroundDays,
        lines,
        ...period,
        fee,
        deposit,
        depositKind: 'advance',
        depositPercent: 30,
        terms: policy.terms,
        proposedAt: now,
        acceptedAt: now,
      };
      await ensureRentalStock(unit, quote);
      const id = await insertRentalOrderBase(unit, {
        service_type: 'rental',
        client_id: by.sqlId,
        creation_key: key,
        creation_fingerprint: fingerprint,
        contact_name: input.contactName,
        phone: input.phone,
        note: input.note,
        version: 0,
        created_at: now,
        updated_at: now,
      });
      await insertRentalOrderDetail(
        unit,
        id,
        policy.version,
        dayString(period.receiveDate),
        dayString(period.returnDate),
        expiresAt,
      );
      for (const [position, line] of lines.entries())
        await insertRentalRequestedItem(unit, {
          order_id: id,
          costume_id: line.costumeSqlId,
          name_snapshot: line.name,
          size: line.size,
          quantity: line.quantity,
          unit_price: line.unitPrice,
          position,
        });
      const order: any = {
        _sqlId: id,
        version: 0,
        contactName: input.contactName,
        phone: input.phone,
        note: input.note,
        status: 'awaiting_deposit',
        pricingMode: 'daily',
        autoCheckout: true,
        policyVersion: policy.version,
        reservation: { status: 'held', expiresAt },
        quote,
        quoteHistory: [],
        settlementHistory: [],
        changeHistory: [],
        returns: [],
        events: [],
      };
      rentalEvent(
        order,
        'requested',
        createdBy.sqlId === by.sqlId
          ? 'Khách đồng ý giá và điều khoản thuê. Hệ thống đã giữ hàng; vui lòng đặt cọc trong hạn.'
          : 'Nhân viên tạo đơn đặt hộ và xác nhận giá, điều khoản thuê. Hệ thống đã giữ hàng; vui lòng đặt cọc trong hạn.',
        createdBy,
      );
      await saveRental(unit, order);
      await createPaymentRequest(unit, {
        orderId: id,
        kind: 'deposit',
        amount: deposit,
        expiresAt,
        reference: 'RENT' + randomBytes(8).toString('hex').toUpperCase(),
      });
      return { replay: false, data: await rentalDto(unit, await loadRental(unit, id, by), by) };
    },
    true,
    existingUnit,
  );
}

/** Đối chiếu số lượng tốt, hỏng, mất khi nhận trả đồ và cập nhật tồn kho tương ứng. */
async function returnStock(unit: SqlUnit, order: any, values: unknown) {
  assert(
    Array.isArray(values) && values.length === order.quote.lines.length,
    'Cần kiểm tra từng dòng đã giao.',
    400,
  );
  const seen = new Set<string>(),
    rows = [];
  for (const value of values) {
    const id = await unit.resolve('costumes', value?.costumeId, ['costumes']),
      size = text(value?.size, 12),
      key = id + ':' + size;
    assert(!seen.has(key), 'Dòng nhận trả trùng.', 400);
    seen.add(key);
    const original = order.quote.lines.find(
      (line: any) => line.costumeSqlId === id && line.size === size,
    );
    assert(original, 'Dòng nhận trả không thuộc đơn.', 400);
    const good = integer(value.good, 'Số lượng tốt', 0, 10000),
      damaged = integer(value.damaged, 'Số lượng hỏng', 0, 10000),
      lost = integer(value.lost, 'Số lượng mất', 0, 10000);
    assert(
      good + damaged + lost === original.quantity,
      'Tổng tốt/hỏng/mất phải đúng số lượng đã giao.',
      400,
    );
    const reduced = await deductGoodCostumeInventory(unit, id, size, damaged + lost);
    assert(reduced > 0, 'Tồn tốt không khớp; cần đối soát kho trước khi nhận trả.');
    for (const [condition, quantity] of [
      ['damaged', damaged],
      ['retired', lost],
    ] as const)
      if (quantity) await addConditionCostumeInventory(unit, id, size, condition, quantity);
    rows.push({ costumeSqlId: id, costumeId: original.costumeId, size, good, damaged, lost });
  }
  return rows;
}

/** Xử lý command trên đơn thuê (báo giá, thanh toán, giao/trả, đối soát, đổi đơn) với idempotency và optimistic locking. */
export async function rentalCommandSql(value: string, by: SqlActor, body: any, keyValue: unknown) {
  const key = commandKey(keyValue),
    action = body.action;
  const allowed: Record<string, number[]> = {
    'quote.propose': [1],
    reject: [1],
    'quote.accept': [6],
    withdraw: [6],
    'resources.confirm': [1],
    'payment.record': [1],
    'fulfillment.refund': [1],
    handover: [1],
    return: [1],
    'settlement.propose': [1],
    'settlement.accept': [6],
    'change.request': [6],
    'change.propose': [1],
    'change.accept': [6],
    'change.decline': [1, 6],
    'overdue.cancel': [1],
    'feedback.submit': [6],
  };
  for (const operation of saleRentalActions) allowed[operation].push(7);
  assert(
    typeof action === 'string' &&
      Object.prototype.hasOwnProperty.call(allowed, action) &&
      by.roles.some((role) => allowed[action].includes(role)),
    'Bạn không có quyền thực hiện thao tác này.',
    403,
  );
  return transaction(async (unit) => {
    await lockActor(unit, by, allowed[action]);
    const order = await loadRental(unit, value, by, true);
    const { expectedVersion: _ignored, ...payload } = body;
    if (
      !(await claimCommand(unit, {
        scope: 'rental',
        dedupeKey: `${order._id}:${by._id}:${key}`,
        fingerprint: digest(payload),
        actorId: by.sqlId,
        orderId: order._sqlId,
        action,
      }))
    )
      return rentalDto(unit, order, by);
    await advanceVersion(unit, order._sqlId, body.expectedVersion);
    order.version++;
    if (
      order.autoCheckout &&
      [
        'change.request',
        'change.propose',
        'change.accept',
        'quote.propose',
        'quote.accept',
        'reject',
      ].includes(action)
    )
      throw new SqlProblem(
        409,
        rentalPaid(order)
          ? 'Đã ghi nhận cọc: không được hủy hoặc thay đổi mẫu, size, số lượng, ngày thuê hay gia hạn.'
          : 'Đơn thuê tự động không dùng báo giá hoặc đổi đơn. Hãy rút đơn chưa cọc và đặt lại.',
      );
    const quote = order.quote,
      now = new Date();
    if (
      order.autoCheckout &&
      order.status === 'awaiting_deposit' &&
      +new Date(order.reservation?.expiresAt) <= +now
    ) {
      order.status = 'expired';
      order.reservation.status = 'expired';
      assert(['payment.record', 'fulfillment.refund'].includes(action), 'Đơn đã hết hạn giữ hàng.');
    }
    switch (action) {
      case 'quote.propose': {
        assert(
          ['requested', 'quoting'].includes(order.status),
          'Không thể thay báo giá đã được đồng ý.',
        );
        const daily = order.pricingMode === 'daily',
          lines = await rentalLines(unit, body.lines, true, daily),
          period = rentalPeriod(body.receiveDate, body.returnDate),
          fee = integer(
            lines.reduce(
              (sum, line) => sum + line.unitPrice * line.quantity * (daily ? period.rentalDays : 1),
              0,
            ),
          ),
          deposit = integer(body.deposit);
        assert(
          Array.isArray(body.terms) && body.terms.length > 0 && body.terms.length <= 20,
          'Cần điều khoản thuê và cọc.',
          400,
        );
        if (quote) order.quoteHistory.push(quote);
        order.quote = {
          version: (quote?.version || 0) + 1,
          lines,
          ...period,
          pricingMode: daily ? 'daily' : 'period',
          fee,
          deposit,
          terms: body.terms.map((term: unknown) => text(term, 1000)),
          proposedAt: now,
        };
        order.status = 'quoting';
        break;
      }
      case 'reject':
        assert(
          ['requested', 'quoting'].includes(order.status),
          'Chỉ từ chối yêu cầu chưa đồng ý báo giá.',
        );
        order.status = 'rejected';
        rentalEvent(order, action, text(body.note, 1000), by);
        break;
      case 'quote.accept':
        assert(
          order.status === 'quoting' && quote?.version === body.quoteVersion,
          'Báo giá không còn là phiên bản hiện tại.',
        );
        assert(
          dayString(quote.receiveDate) >= dayString(now),
          'Ngày nhận trong báo giá đã qua; cần báo giá mới.',
        );
        quote.acceptedAt = now;
        order.status = quote.deposit ? 'awaiting_deposit' : 'ready_to_confirm';
        break;
      case 'withdraw':
        assert(
          order.autoCheckout
            ? !rentalPaid(order) && order.status === 'awaiting_deposit'
            : ['requested', 'quoting'].includes(order.status) && !quote?.acceptedAt,
          'Chỉ rút đơn khi chưa ghi nhận cọc/thanh toán.',
        );
        order.change = {
          kind: 'cancel',
          status: 'applied',
          finalFee: 0,
          terms: [],
          note: 'Khách rút yêu cầu trước khi đồng ý báo giá.',
          at: now,
          acceptedAt: now,
        };
        order.status = 'cancelled';
        if (order.autoCheckout) order.reservation.status = 'released';
        break;
      case 'fulfillment.refund':
        assert(
          order.autoCheckout &&
            !order.checkedOutAt &&
            ['awaiting_deposit', 'expired', 'payment_review', 'confirmed'].includes(order.status),
          'Chỉ xử lý không thể giao trước khi bàn giao.',
        );
        order.reservationIssue = text(body.note, 1000);
        order.change = {
          kind: 'cancel',
          status: 'applied',
          finalFee: 0,
          terms: [],
          note: 'Studio không thể giao hàng: ' + order.reservationIssue,
          at: now,
          acceptedAt: now,
        };
        order.status = 'cancelled';
        order.reservation.status = 'released';
        break;
      case 'overdue.cancel': {
        assert(
          order.status === 'confirmed' && !order.checkedOutAt && !!quote?.acceptedAt,
          'Chỉ hủy quá hạn giao đồ cho đơn đã xác nhận và chưa giao.',
        );
        assert(
          !['requested', 'proposed'].includes(order.change?.status),
          'Đơn đang có yêu cầu thay đổi chờ xử lý.',
        );
        assert(dayString(quote.receiveDate) < dayString(now), 'Đơn chưa quá hạn giao đồ.');
        if (order.change) order.changeHistory.push(archive(order.change));
        const retainedDeposit = integer(Math.min(netRental(order), quote.deposit || 0));
        const cancelNote =
          text(body.note, 1000, false) || 'Quá hạn giao đồ; hủy đơn và không hoàn lại tiền cọc.';
        order.change = {
          kind: 'cancel',
          status: 'applied',
          finalFee: retainedDeposit,
          terms: ['Hủy đơn do quá hạn giao đồ; tiền cọc không được hoàn lại.'],
          note: cancelNote,
          at: now,
          acceptedAt: now,
        };
        order.status = 'cancelled';
        if (order.reservation) order.reservation.status = 'released';
        order.reservationIssue = undefined;
        break;
      }
      case 'resources.confirm':
        assert(
          order.status === 'ready_to_confirm' &&
            quote?.acceptedAt &&
            netRental(order) >= quote.deposit &&
            !['requested', 'proposed'].includes(order.change?.status),
          'Cần đồng ý báo giá và đủ cọc trước khi giữ hàng.',
        );
        assert(
          dayString(quote.receiveDate) >= dayString(now),
          'Ngày nhận đã qua; cần thỏa thuận lại.',
        );
        await ensureRentalStock(unit, quote, order._sqlId);
        order.status = 'confirmed';
        order.reservationIssue = undefined;
        break;
      case 'payment.record': {
        assert(
          quote?.acceptedAt &&
            !['requested', 'quoting', 'rejected', 'completed'].includes(order.status),
          'Chưa thể ghi nhận tiền.',
        );
        const kind = body.kind,
          amount = integer(body.amount, 'Số tiền', 1, 100_000_000_000),
          method = body.method,
          before = netRental(order),
          target = rentalPayable(order),
          reference = text(body.reference, 160, false);
        assert(
          ['deposit', 'balance', 'refund'].includes(kind) &&
            ['cash', 'bank_transfer', 'other'].includes(method),
          'Loại giao dịch/phương thức không hợp lệ.',
          400,
        );
        if (kind === 'refund')
          assert(
            (['cancelled', 'expired', 'payment_review'].includes(order.status) ||
              order.settlement?.acceptedAt ||
              (order.autoCheckout && !order.returnedAt && before > target)) &&
              amount <= Math.max(0, before - target - rentalCashRoundingSurplus(order, target)),
            'Chỉ hoàn số dư sau khi khách đồng ý đối soát/hủy.',
          );
        else {
          const balance = order.paymentRequests.find(
            (p: any) => p.kind === 'balance' && p.status === 'pending',
          );
          assert(
            !balance &&
              !order.reservationIssue?.startsWith('Thanh toán phần còn lại cần đối soát: '),
            'Khoản tiền thuê còn lại được ghi nhận qua SePay hoặc màn đối soát.',
          );
          assert(
            !order.returnedAt || order.settlement?.acceptedAt,
            'Cần khách đồng ý đối soát trước khi thu phát sinh.',
          );
          assert(
            amount <= collectableLimit(Math.max(0, target - before), method),
            'Khoản thu vượt số còn phải thu.',
          );
          if (kind === 'deposit')
            assert(
              order.status === 'awaiting_deposit' &&
                before < quote.deposit &&
                amount <= collectableLimit(Math.max(0, quote.deposit - before), method),
              'Khoản cọc vượt số cọc còn thiếu.',
            );
          assert(
            !(
              order.autoCheckout &&
              method === 'bank_transfer' &&
              order.paymentRequests.some((p: any) => p.kind === 'deposit')
            ),
            'Khoản thu chuyển khoản của đơn tự động phải ghi nhận qua SePay hoặc màn đối soát giao dịch ngân hàng, tránh thu trùng.',
          );
        }
        assert(
          !reference ||
            !order.payments.some((p: any) => p.kind === kind && p.reference === reference),
          'Giao dịch này đã được ghi nhận.',
        );
        const posted = await postPayment(unit, {
          orderId: order._sqlId,
          kind,
          amount,
          method,
          reference,
          source: 'manual',
          recordedBy: by.sqlId,
          receivedAt: now,
        });
        order.payments.push({ _id: posted.id, kind, amount, method, reference, at: now });
        if (kind !== 'refund') order.paymentLockedAt = order.paymentLockedAt || now;
        if (order.status === 'awaiting_deposit' && netRental(order) >= quote.deposit)
          order.status = 'ready_to_confirm';
        complete(order);
        break;
      }
      case 'handover': {
        assert(
          order.status === 'confirmed' && !['requested', 'proposed'].includes(order.change?.status),
          'Đơn chưa sẵn sàng giao hoặc đang xử lý thay đổi.',
        );
        if (order.autoCheckout) {
          const policy = rentalPolicy(),
            shifted = new Date(+now + 7 * 3600000);
          assert(
            shifted.getUTCHours() >= policy.openHour &&
              shifted.getUTCHours() < policy.closeHour &&
              !policy.closedWeekdays.includes(shifted.getUTCDay()),
            'Chỉ giao trong khung giờ studio phục vụ.',
          );
        }
        assert(
          dayString(quote.receiveDate) <= dayString(now) &&
            dayString(quote.returnDate) >= dayString(now),
          'Chỉ giao trong kỳ thuê đã chốt.',
        );
        assert(
          rentalSettledCharge(order),
          quote.depositKind === 'advance'
            ? 'Cần thanh toán đủ tiền thuê trước khi giao.'
            : 'Cần đủ phí thuê và cọc trước khi giao.',
        );
        await ensureRentalStock(unit, quote, order._sqlId);
        order.status = 'checked_out';
        order.checkedOutAt = now;
        break;
      }
      case 'return':
        assert(order.status === 'checked_out', 'Chỉ nhận trả hàng đã giao.');
        order.returns = await returnStock(unit, order, body.lines);
        if (order.change && ['requested', 'proposed'].includes(order.change.status)) {
          order.change.status = 'declined';
          order.changeHistory.push(archive(order.change));
        }
        order.status = 'returned';
        order.returnedAt = now;
        break;
      case 'settlement.propose': {
        assert(
          order.status === 'returned' && !order.settlement?.acceptedAt,
          'Chỉ đối soát đơn đã nhận trả và chưa chốt.',
        );
        assert(
          Array.isArray(body.charges) && body.charges.length <= 30,
          'Phụ phí không hợp lệ.',
          400,
        );
        const charges = body.charges.map((c: any) => ({
          label: text(c.label, 200),
          amount: integer(c.amount),
        }));
        if (order.settlement?.proposedAt) order.settlementHistory.push(order.settlement);
        order.settlement = {
          version: (order.settlement?.version || 0) + 1,
          charges,
          total: integer(quote.fee + charges.reduce((s: number, c: any) => s + c.amount, 0)),
          note: text(body.note, 2000),
          proposedAt: now,
        };
        break;
      }
      case 'settlement.accept':
        assert(
          order.status === 'returned' &&
            order.settlement?.proposedAt &&
            !order.settlement.acceptedAt &&
            order.settlement.version === body.settlementVersion,
          'Đề xuất đối soát đã thay đổi.',
        );
        order.settlement.acceptedAt = now;
        complete(order);
        break;
      case 'change.request': {
        assert(
          ['awaiting_deposit', 'ready_to_confirm', 'confirmed', 'checked_out'].includes(
            order.status,
          ) && !['requested', 'proposed'].includes(order.change?.status),
          'Không thể mở yêu cầu thay đổi.',
        );
        assert(
          (body.kind === 'extend' && ['confirmed', 'checked_out'].includes(order.status)) ||
            (body.kind === 'cancel' &&
              ['awaiting_deposit', 'ready_to_confirm', 'confirmed'].includes(order.status)),
          'Không hủy hàng đã giao.',
          400,
        );
        const period =
          body.kind === 'extend'
            ? rentalPeriod(
                dayString(Math.max(+quote.receiveDate, +calendarDay(now))),
                body.returnDate,
              )
            : null;
        if (period)
          assert(
            period.returnDate > quote.returnDate,
            'Ngày gia hạn phải sau ngày trả hiện tại.',
            400,
          );
        if (order.change) order.changeHistory.push(order.change);
        order.change = {
          kind: body.kind,
          status: 'requested',
          note: text(body.note, 1000),
          returnDate: period?.returnDate,
          at: now,
        };
        break;
      }
      case 'change.propose': {
        assert(
          order.change && ['requested', 'proposed'].includes(order.change.status),
          'Chưa có yêu cầu thay đổi.',
        );
        if (order.change.status === 'proposed') order.changeHistory.push(archive(order.change));
        order.change.finalFee =
          quote.pricingMode === 'daily' && order.change.kind === 'extend'
            ? integer(
                quote.lines.reduce(
                  (sum: number, line: any) => sum + line.unitPrice * line.quantity,
                  0,
                ) *
                  rentalPeriod(
                    dayString(quote.receiveDate),
                    dayString(order.change.returnDate),
                    false,
                  ).rentalDays,
              )
            : integer(body.finalFee);
        assert(
          order.change.kind === 'cancel'
            ? order.change.finalFee <= quote.fee
            : order.change.finalFee >= quote.fee,
          'Giá cuối không phù hợp loại thay đổi.',
        );
        assert(
          Array.isArray(body.terms) && body.terms.length >= 1 && body.terms.length <= 20,
          'Cần điều khoản thay đổi.',
          400,
        );
        order.change.terms = body.terms.map((term: unknown) => text(term, 1000));
        order.change.status = 'proposed';
        break;
      }
      case 'change.accept': {
        assert(
          order.change?.status === 'proposed' && String(order.change._id) === body.changeId,
          'Đề xuất thay đổi đã thay đổi.',
        );
        if (order.change.kind === 'extend') {
          const period = rentalPeriod(
              dayString(quote.receiveDate),
              dayString(order.change.returnDate),
              false,
            ),
            nextFee =
              quote.pricingMode === 'daily'
                ? integer(
                    quote.lines.reduce(
                      (s: number, line: any) => s + line.unitPrice * line.quantity,
                      0,
                    ) * period.rentalDays,
                  )
                : order.change.finalFee;
          assert(
            quote.pricingMode !== 'daily' || nextFee === order.change.finalFee,
            'Giá gia hạn đã thay đổi; cần đề xuất mới.',
          );
          assert(period.returnDate >= calendarDay(now), 'Ngày gia hạn không hợp lệ.');
          const next = {
            ...quote,
            _sqlId: undefined,
            version: quote.version + 1,
            returnDate: period.returnDate,
            fee: nextFee,
            ...(quote.pricingMode === 'daily' ? { rentalDays: period.rentalDays } : {}),
            terms: [...quote.terms, ...order.change.terms],
            acceptedAt: now,
            proposedAt: order.change.at,
          };
          await ensureRentalStock(unit, next, order._sqlId);
          order.quoteHistory.push(quote);
          order.quote = next;
        } else {
          assert(
            ['awaiting_deposit', 'ready_to_confirm', 'confirmed'].includes(order.status),
            'Không hủy hàng đã giao.',
          );
          order.status = 'cancelled';
        }
        order.change.status = 'applied';
        order.change.acceptedAt = now;
        break;
      }
      case 'change.decline':
        assert(
          order.change && ['requested', 'proposed'].includes(order.change.status),
          'Không có đề xuất đang mở.',
        );
        order.change.status = 'declined';
        break;
      case 'feedback.submit':
        assert(
          order.status === 'completed' && !order.feedback?.at,
          'Chỉ đánh giá một lần sau hoàn tất.',
        );
        order.feedback = {
          rating: integer(body.rating, 'Điểm đánh giá', 1, 5),
          comment: text(body.comment, 2000, false),
          at: now,
        };
        break;
    }
    if (order.autoCheckout || order.pricingMode === 'daily') await confirmRentalOrder(unit, order);
    rentalEvent(
      order,
      action,
      {
        'quote.propose': 'Studio gửi báo giá thuê.',
        reject: 'Studio từ chối yêu cầu.',
        'quote.accept': 'Khách đồng ý báo giá.',
        withdraw: 'Khách rút yêu cầu thuê trước khi đồng ý báo giá.',
        'resources.confirm': 'Studio xác nhận giữ hàng.',
        'payment.record': 'Đã ghi nhận giao dịch.',
        'fulfillment.refund': 'Studio xác nhận không thể giao hàng; xử lý hoàn tiền.',
        handover: 'Studio đã giao hàng.',
        return: 'Studio đã kiểm tra và nhận trả hàng.',
        'settlement.propose': 'Studio gửi đối soát phí thuê/phát sinh.',
        'settlement.accept': 'Khách đồng ý đối soát.',
        'change.request': 'Khách yêu cầu thay đổi.',
        'change.propose': 'Studio gửi đề xuất thay đổi.',
        'change.accept': 'Khách đồng ý thay đổi.',
        'change.decline': 'Đã đóng yêu cầu thay đổi.',
        'overdue.cancel': 'Đã hủy đơn do quá hạn giao đồ; không hoàn lại tiền cọc.',
        'feedback.submit': 'Khách gửi đánh giá.',
      }[action] || 'Đã cập nhật đơn thuê.',
      by,
    );
    if (['cancelled', 'expired'].includes(order.status))
      await voidPendingPaymentRequests(unit, order._sqlId);
    await saveRental(unit, order);
    if (action === 'return')
      await auditRentalFulfillmentSql(
        unit,
        order.quote.lines.map((line: any) => line.costumeSqlId),
      );
    return rentalDto(unit, await loadRental(unit, order._sqlId, by), by);
  }, true);
}

/** Liệt kê danh sách đơn thuê trang phục có lọc theo trạng thái và phân trang. */
export async function listRentals(by: SqlActor, query: Record<string, any>) {
  const page = integer(query.page ?? 1, 'Trang', 1, 100000),
    limit = integer(query.limit ?? 20, 'Số dòng', 1, 100),
    view = query.view ?? '';
  assert(
    typeof view === 'string' && (!view || !!rentalViewStatuses(view)),
    'Bộ lọc trạng thái không hợp lệ.',
    400,
  );
  await runThrottledExpiry('rental-orders', () => expireRentalOrdersSql());
  const status = view ? rentalViewStatuses(view) : undefined,
    clauses = ["o.service_type='rental'"],
    params: unknown[] = [];
  if (!isOperator(by)) {
    clauses.push('o.client_id=?');
    params.push(by.sqlId);
  }
  if (status) {
    clauses.push(`r.status IN (${status.map(() => '?').join(',')})`);
    params.push(...status);
  }
  const where = clauses.join(' AND ');
  const { count, rows } = await readSql(async (unit) => ({
    count: await countRentals(unit, where, params),
    rows: await findRentalOrderIds(unit, where, params, limit, (page - 1) * limit),
  }));
  const data = await mapWithConcurrency(rows, 6, (row) =>
    readSql(async (unit) => {
      const order = await loadRental(unit, String(row.id), by),
        dto = await rentalDto(unit, order, by),
        first = (order.quote?.lines || order.requestedLines)[0],
        image = first ? await findCostumeImageUrl(unit, first.costumeSqlId) : null;
      return { ...dto, thumbnailUrl: image?.image_url || undefined };
    }),
  );
  return { data, pagination: { total: integer(count!.total), page, limit } };
}

/** Lấy chi tiết một đơn thuê trang phục sau khi kiểm tra hết hạn giữ hàng. */
export async function getRentalById(by: SqlActor, rentalId: string) {
  await runThrottledExpiry('rental-orders', () => expireRentalOrdersSql());
  return readSql(async (unit) => rentalDto(unit, await loadRental(unit, rentalId, by), by));
}
