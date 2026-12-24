import { createHash } from 'node:crypto';
import { SqlProblem, integer, readJson, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { computeCashRoundingSurplus, paymentDto } from '../payments/payments.dto';
import {
  findCostumeCompensationPrices,
  findDepositPaymentRequest,
  findQuoteLines,
  findSettlementCharges,
} from './rentals.repository';

// Public stages group internal workflow states without changing action permissions.
export const rentalStageStatuses = {
  awaiting_confirmation: [
    'requested',
    'quoting',
    'awaiting_deposit',
    'ready_to_confirm',
    'payment_review',
  ],
  ready_for_pickup: ['confirmed'],
  renting: ['checked_out'],
  settling: ['returned'],
  completed: ['completed'],
  cancelled: ['cancelled', 'rejected', 'expired'],
} as const;

export type RentalStage = keyof typeof rentalStageStatuses;

/** Map status nội bộ của đơn thuê sang stage hiển thị public. */
export const getRentalStage = (status: string): RentalStage => {
  const entry = Object.entries(rentalStageStatuses).find(([, statuses]) =>
    (statuses as readonly string[]).includes(status),
  );
  return (entry?.[0] as RentalStage | undefined) ?? 'awaiting_confirmation';
};

/** Trả về danh sách status nội bộ tương ứng với tham số filter view của đơn thuê. */
export const rentalViewStatuses = (view: string): readonly string[] | undefined => {
  if (Object.prototype.hasOwnProperty.call(rentalStageStatuses, view))
    return rentalStageStatuses[view as RentalStage];
  // Retain old API links; new interfaces only use the canonical stages above.
  if (view === 'active')
    return Object.entries(rentalStageStatuses)
      .filter(([stage]) => !['completed', 'cancelled'].includes(stage))
      .flatMap(([, statuses]) => [...statuses]);
  if (['rejected', 'expired', 'payment_review'].includes(view)) return [view];
  return undefined;
};

export const DAY = 86400000;
/** Chuyển đổi ngày hoặc mốc thời gian sang chuỗi YYYY-MM-DD theo giờ Việt Nam. */
export const dayString = (value: Date | string | number) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? value
    : new Date(+new Date(value) + 7 * 3600000).toISOString().slice(0, 10);
/** Chuyển đổi giá trị thời gian về mốc 00:00:00 giờ Việt Nam của ngày tương ứng. */
export const calendarDay = (value: Date | string | number) =>
  new Date(dayString(value) + 'T00:00:00+07:00');

/** Parse và kiểm tra định dạng YYYY-MM-DD, thứ tự ngày nhận/trả và giới hạn tối đa 366 ngày thuê. */
export function rentalPeriod(receive: unknown, returned: unknown, future = true) {
  const parse = (value: unknown) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
      throw new SqlProblem(400, 'Ngày nhận và ngày trả phải có định dạng YYYY-MM-DD.');
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value)
      throw new SqlProblem(400, 'Ngày nhận hoặc ngày trả không hợp lệ.');
    return calendarDay(value);
  };
  const receiveDate = parse(receive),
    returnDate = parse(returned),
    days = (+returnDate - +receiveDate) / DAY + 1;
  if (!Number.isInteger(days) || days < 1 || days > 366)
    throw new SqlProblem(400, 'Ngày trả phải từ ngày nhận và kỳ thuê tối đa 366 ngày.');
  if (future && receiveDate < calendarDay(new Date()))
    throw new SqlProblem(400, 'Ngày nhận phải từ hôm nay.');
  return { receiveDate, returnDate, rentalDays: days };
}

/** Đọc cấu hình chính sách thuê từ env, tạo danh sách điều khoản và hash SHA-256 thành policy version. */
export function rentalPolicy() {
  const setting = (key: string, fallback: number, min: number, max: number) =>
    integer(process.env[key] ?? fallback, key, min, max);
  const holdMinutes = setting('RENTAL_HOLD_MINUTES', 15, 1, 120),
    maxPending = setting('RENTAL_MAX_PENDING', 2, 1, 10),
    leadHours = setting('RENTAL_MIN_LEAD_HOURS', 24, 0, 720),
    turnaroundDays = setting('RENTAL_TURNAROUND_DAYS', 1, 0, 14),
    openHour = setting('RENTAL_OPEN_HOUR', 9, 0, 23),
    closeHour = setting('RENTAL_CLOSE_HOUR', 17, 1, 24);
  const closedWeekdays = (process.env.RENTAL_CLOSED_WEEKDAYS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => integer(v, 'Ngày nghỉ', 0, 6));
  if (closeHour <= openHour) throw new SqlProblem(503, 'Khung giờ phục vụ thuê không hợp lệ.');
  const depositPercent = 30;
  const terms = [
    `Tiền thuê tính theo ngày, gồm cả ngày nhận và ngày trả. Cọc trước ${depositPercent}% tổng tiền thuê (làm tròn lên đến đồng), được trừ vào tiền thuê; thanh toán phần còn lại trước khi nhận đồ.`,
    `Trang phục được giữ tạm ${holdMinutes} phút. Chưa đủ cọc khi hết hạn: đơn hết hiệu lực, số tiền đã nhận được đối soát hoàn lại.`,
    'Sau khi studio ghi nhận bất kỳ khoản cọc/thanh toán nào, khách không được hủy hoặc đổi mẫu, size, số lượng, ngày nhận/trả hay gia hạn.',
    `Nhận và trả trong khung ${openHour}:00–${closeHour}:00 (giờ Việt Nam), vào ngày studio phục vụ. Đặt trước tối thiểu ${leadHours} giờ tính đến giờ mở cửa ngày nhận.`,
    'Trả muộn, hỏng hoặc mất được studio lập đối soát; phụ phí cần khách xác nhận. Nếu studio không thể giao đủ hàng, studio xử lý hoàn tiền; khách không bị buộc đổi mẫu.',
    'Chuyển khoản phải đúng mã đơn. Tiền thiếu, thừa, về muộn hoặc sai mã cần đối soát; không dùng ảnh chụp chuyển khoản để tự xác nhận thuê.',
  ];
  return {
    version:
      'rental-auto-v1-' +
      createHash('sha256')
        .update(
          JSON.stringify({
            holdMinutes,
            maxPending,
            leadHours,
            turnaroundDays,
            openHour,
            closeHour,
            closedWeekdays,
            terms,
          }),
        )
        .digest('hex')
        .slice(0, 12),
    holdMinutes,
    maxPending,
    leadHours,
    turnaroundDays,
    openHour,
    closeHour,
    closedWeekdays,
    depositPercent,
    terms,
  };
}

/** Kiểm tra ngày nhận và ngày trả có đáp ứng thời gian đặt trước và ngày làm việc. */
export function validateRentalDates(
  period: { receiveDate: Date; returnDate: Date },
  now = new Date(),
) {
  const policy = rentalPolicy();
  if (
    +calendarDay(period.receiveDate) + policy.openHour * 3600000 <
    +now + policy.leadHours * 3600000
  )
    throw new SqlProblem(409, `Cần đặt trước tối thiểu ${policy.leadHours} giờ so với giờ nhận.`);
  if (
    [period.receiveDate, period.returnDate].some((date) =>
      policy.closedWeekdays.includes(new Date(+calendarDay(date) + 7 * 3600000).getUTCDay()),
    )
  )
    throw new SqlProblem(409, 'Ngày nhận/trả rơi vào ngày studio không phục vụ.');
  return policy;
}

/** Tính tổng số tiền thực nhận ròng (tiền thu trừ tiền hoàn) của đơn thuê. */
export const netRental = (order: any) =>
  order.payments.reduce(
    (sum: number, payment: any) =>
      sum + (payment.kind === 'refund' ? -payment.amount : payment.amount),
    0,
  );
/** Kiểm tra đơn thuê đã ghi nhận bất kỳ khoản cọc hoặc thanh toán nào chưa. */
export const rentalPaid = (order: any) =>
  !!order.paymentLockedAt || order.payments.some((p: any) => p.kind !== 'refund' && p.amount > 0);
/** Tính tổng số tiền phải thu dựa trên báo giá và hình thức đặt cọc. */
export const rentalCharge = (quote: any) =>
  integer(quote.fee + (quote.depositKind === 'advance' ? 0 : quote.deposit), 'Tổng phải thu');
/** Xác định tổng số tiền phải thanh toán hiện tại dựa trên trạng thái đơn thuê. */
export const rentalPayable = (order: any) =>
  ['expired', 'payment_review'].includes(order.status) && order.autoCheckout
    ? 0
    : order.status === 'cancelled'
      ? (order.change?.finalFee ?? 0)
      : order.returnedAt
        ? order.settlement?.acceptedAt
          ? order.settlement.total
          : order.quote.fee
        : rentalCharge(order.quote);

/** Tính phần tiền dư lẻ từ các lần thu tiền mặt/khác được làm tròn lên bội số 1.000 đ. */
export function rentalCashRoundingSurplus(order: any, activeTarget = rentalPayable(order)) {
  if (['cancelled', 'expired', 'payment_review'].includes(order.status) || !order.quote) return 0;
  const settlementAt = order.settlement?.acceptedAt ? +new Date(order.settlement.acceptedAt) : null;
  const beforeReturnTarget = rentalCharge(order.quote);
  return computeCashRoundingSurplus(
    order.payments || [],
    (entry) =>
      settlementAt !== null && +new Date(entry.at) >= settlementAt
        ? order.settlement.total
        : beforeReturnTarget,
    activeTarget,
  );
}

/** Kiểm tra đơn thuê đã thanh toán đủ tiền trước giao hàng (bao gồm trường hợp thu làm tròn tiền mặt). */
export function rentalSettledCharge(order: any) {
  if (!order.quote?.acceptedAt) return false;
  const target = rentalCharge(order.quote);
  const received = netRental(order);
  if (received < target) return false;
  return received - target <= rentalCashRoundingSurplus(order, target);
}

/** Tính toán tổng hợp số tiền đã nhận, phải thu, còn thiếu và cần hoàn của đơn thuê. */
export function rentalFinancials(order: any) {
  const received = netRental(order),
    payable = rentalPayable(order),
    roundingSurplus = rentalCashRoundingSurplus(order, payable);
  return {
    netReceived: received,
    payable,
    due: Math.max(0, payable - received),
    refundDue:
      ['cancelled', 'expired', 'payment_review'].includes(order.status) ||
      order.settlement?.acceptedAt ||
      (order.autoCheckout && !order.returnedAt)
        ? Math.max(0, received - payable - roundingSurplus)
        : 0,
  };
}

/** Thêm một bản ghi sự kiện vào danh sách lịch sử của đơn thuê. */
export const rentalEvent = (order: any, action: string, message: string, by?: SqlActor) =>
  order.events.push({
    action,
    message: by?.roles.includes(7) ? `Sale ${by.name || by.username}: ${message}` : message,
    at: new Date(),
    actorSqlId: by?.sqlId,
  });

/** Tính số lượng trang phục khả dụng tối thiểu trong khoảng ngày nhận và ngày trả. */
export function availableStockForPeriod(
  good: number,
  reservations: { quantity: number; receiveDate: string; returnDate: string }[],
  receive: string,
  returned: string,
) {
  // Sweep interval boundaries: disjoint reservations consume different days.
  const points = new Map<number, number>(),
    start = +calendarDay(receive),
    end = +calendarDay(returned);
  for (const row of reservations) {
    const from = Math.max(start, +calendarDay(row.receiveDate)),
      until = Math.min(end, +calendarDay(row.returnDate));
    if (from > until) continue;
    points.set(from, (points.get(from) || 0) + row.quantity);
    points.set(until + DAY, (points.get(until + DAY) || 0) - row.quantity);
  }
  let used = 0,
    maximum = 0;
  for (const [, delta] of [...points.entries()].sort((a, b) => a[0] - b[0])) {
    used += delta;
    maximum = Math.max(maximum, used);
  }
  return Math.max(0, good - maximum);
}

/** Chuyển đổi các bản ghi hold và đơn đang thuê sang các khoảng thời gian chiếm tồn kho (gồm turnaround và quá hạn). */
export function rentalOccupancy(held: Record<string, any>[]) {
  return held.flatMap((row) => {
    if (['returned', 'completed'].includes(row.rental_status)) {
      if (!row.auto_checkout || !row.returned_at || !row.turnaround_days) return [];
      return [
        {
          quantity: integer(row.returned_good ?? 0),
          receiveDate: dayString(row.returned_at),
          returnDate: dayString(+calendarDay(row.returned_at) + integer(row.turnaround_days) * DAY),
        },
      ];
    }
    const overdue =
      row.rental_status === 'checked_out' && dayString(row.return_date) < dayString(new Date());
    return [
      {
        quantity: integer(row.quantity),
        receiveDate: dayString(row.receive_date),
        returnDate: overdue
          ? '9999-12-31'
          : dayString(+calendarDay(row.return_date) + integer(row.turnaround_days) * DAY),
      },
    ];
  });
}

/** Chuyển đổi bản ghi báo giá đơn thuê và các dòng trang phục sang DTO. */
export async function quoteDto(unit: SqlUnit, row: any) {
  const lines = await findQuoteLines(unit, row.id);
  const costumeIds = [
    ...new Set(lines.filter((line) => line.costume_id).map((line) => String(line.costume_id))),
  ];
  const compRows = await findCostumeCompensationPrices(unit, costumeIds);
  const compBySqlId = new Map(
    compRows.map((c) => [
      String(c.id),
      c.compensation_price === null || c.compensation_price === undefined
        ? null
        : integer(c.compensation_price),
    ]),
  );
  return {
    _sqlId: String(row.id),
    version: row.version ?? undefined,
    pricingMode: row.pricing_mode || undefined,
    rentalDays: row.rental_days ?? undefined,
    turnaroundDays: row.turnaround_days ?? undefined,
    fee: row.fee === null ? undefined : integer(row.fee),
    deposit: integer(row.deposit_required),
    depositKind: row.deposit_kind || undefined,
    depositPercent: row.deposit_percent ?? undefined,
    receiveDate: row.receive_date ? calendarDay(row.receive_date) : undefined,
    returnDate: row.return_date ? calendarDay(row.return_date) : undefined,
    terms: readJson(row.terms, []),
    proposedAt: row.proposed_at || undefined,
    acceptedAt: row.accepted_at || undefined,
    lines: await Promise.all(
      lines.map(async (line) => ({
        costumeId: line.costume_id
          ? await unit.external('costumes', line.costume_id, 'costumes')
          : undefined,
        costumeSqlId: line.costume_id,
        name: line.label,
        size: line.size,
        quantity: integer(Number(line.quantity)),
        unitPrice: integer(line.unit_price),
        compensationPrice: line.costume_id
          ? (compBySqlId.get(String(line.costume_id)) ?? null)
          : null,
      })),
    ),
  };
}

/** Chuyển đổi bản ghi đối soát trả đồ và phụ phí sang DTO. */
export async function settlementDto(unit: SqlUnit, value: any) {
  return {
    _sqlId: String(value.id),
    version: value.version ?? undefined,
    total: integer(value.total),
    note: value.note || '',
    proposedAt: value.proposed_at || undefined,
    acceptedAt: value.accepted_at || undefined,
    charges: (await findSettlementCharges(unit, value.id)).map((c) => ({
      ...c,
      amount: integer(c.amount),
    })),
  };
}

/** Chuyển đổi bản ghi yêu cầu thay đổi hoặc gia hạn đơn thuê sang DTO. */
export async function changeDto(unit: SqlUnit, value: any) {
  return {
    _sqlId: String(value.id),
    _id: await unit.external('order_changes', value.id),
    kind: value.kind,
    status: value.status,
    ...readJson<Record<string, any>>(value.proposed, {}),
    note: value.note || '',
    terms: readJson(value.terms, []),
    at: value.requested_at || undefined,
    acceptedAt: value.accepted_at || undefined,
  };
}

/** Loại bỏ ID SQL nội bộ khỏi từng dòng trang phục khi xuất DTO. */
const cleanLine = ({ costumeSqlId: _sql, ...line }: any) => line;
/** Làm sạch thông tin ID nội bộ khỏi đối tượng báo giá trước khi trả về API. */
const cleanQuote = (quote: any): any =>
  quote ? { ...quote, _sqlId: undefined, lines: quote.lines.map(cleanLine) } : null;

/** Chuyển đổi toàn bộ dữ liệu đơn thuê trang phục sang DTO theo quyền người xem. */
export async function rentalDto(unit: SqlUnit, order: any, by: SqlActor) {
  const finance = by.roles.some((role) => [1, 6, 7].includes(role));
  let depositPayment = order.paymentRequests.find((p: any) => p.kind === 'deposit');
  if (order.autoCheckout && order.quote) {
    const raw = await findDepositPaymentRequest(unit, order._sqlId);
    if (raw) {
      const received = netRental(order),
        valid =
          order.status === 'awaiting_deposit' &&
          order.reservation?.status === 'held' &&
          +new Date(order.reservation.expiresAt) > Date.now();
      depositPayment = {
        ...paymentDto(
          {
            ...raw,
            amount: order.quote.deposit,
            expires_at: order.reservation?.expiresAt || raw.expires_at,
            status: ['confirmed', 'checked_out', 'returned', 'completed'].includes(order.status)
              ? 'paid'
              : valid
                ? 'pending'
                : 'void',
          },
          received,
        ),
        depositRequired: order.quote.deposit,
      };
      if (depositPayment.status === 'void') depositPayment.status = 'expired';
    }
  } else depositPayment = undefined;
  let balancePayment = order.paymentRequests.find(
    (p: any) => p.kind === 'balance' && !['void'].includes(p.status),
  );
  if (order.autoCheckout && order.quote?.depositKind === 'advance' && order.quote.acceptedAt) {
    const raw = await findDepositPaymentRequest(unit, order._sqlId);
    if (raw) {
      const target = rentalCharge(order.quote),
        expiresAt = new Date(+calendarDay(order.quote.returnDate) + DAY),
        amount = Math.max(0, target - netRental(order)),
        review = order.reservationIssue?.startsWith('Thanh toán phần còn lại cần đối soát: '),
        eligible =
          order.status === 'confirmed' &&
          !order.checkedOutAt &&
          !['requested', 'proposed'].includes(order.change?.status) &&
          !order.reservationIssue?.startsWith('Cần xử lý giao hàng: ') &&
          !review &&
          netRental(order) >= order.quote.deposit;
      balancePayment = {
        ...paymentDto(
          {
            ...raw,
            kind: 'balance',
            reference: raw.reference.replace(/^RENT/, 'RENB'),
            amount: target,
            expires_at: expiresAt,
            status:
              order.checkedOutAt || (order.status === 'confirmed' && amount === 0)
                ? 'paid'
                : eligible
                  ? 'pending'
                  : 'unavailable',
          },
          netRental(order),
        ),
        depositRequired: target,
        ...(review ? { requiresReview: true } : {}),
      };
    }
  }
  const money = order.quote?.acceptedAt ? rentalFinancials(order) : undefined;
  return {
    _id: order._id,
    client: order.client,
    version: order.version,
    status: order.status,
    orderStage: getRentalStage(order.status),
    pricingMode: order.pricingMode,
    autoCheckout: order.autoCheckout,
    changesLocked: rentalPaid(order),
    reservation: order.reservation,
    depositPayment: finance ? depositPayment || null : undefined,
    balancePayment: finance ? balancePayment || null : undefined,
    reservationIssue: order.reservationIssue,
    contactName: order.contactName,
    phone: order.phone,
    note: order.note,
    requestedLines: order.requestedLines.map(cleanLine),
    requestedReceiveDate: order.requestedReceiveDate,
    requestedReturnDate: order.requestedReturnDate,
    quote: cleanQuote(order.quote),
    quoteHistory: order.quoteHistory.map(cleanQuote),
    ...(finance && money ? { payment: money, payments: order.payments } : {}),
    readyForHandover: rentalSettledCharge(order),
    checkedOutAt: order.checkedOutAt,
    returnedAt: order.returnedAt,
    returns: order.returns.map(cleanLine),
    settlement: order.settlement ? { ...order.settlement, _sqlId: undefined } : undefined,
    settlementHistory: order.settlementHistory.map((s: any) => ({ ...s, _sqlId: undefined })),
    change: order.change ? { ...order.change, _sqlId: undefined } : null,
    changeHistory: order.changeHistory.map((c: any) => ({ ...c, _sqlId: undefined })),
    events: order.events.map(({ action, at, message }: any) => ({ action, at, message })),
    feedback: order.feedback,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
