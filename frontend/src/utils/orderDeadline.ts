export type OrderDeadlineStatus = {
  state: 'overdue' | 'due';
  badge: string;
  title: string;
  detail: string;
  daysOverdue: number;
};

function vnDateKey(value: Date | string | number): string | null {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    return value.trim();
  }
  const d = new Date(value);
  if (Number.isNaN(+d)) return null;
  return new Date(+d + 7 * 3600000).toISOString().slice(0, 10);
}

function diffDays(earlierIso: string, laterIso: string) {
  const a = Date.parse(`${earlierIso}T00:00:00Z`);
  const b = Date.parse(`${laterIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function addDays(iso: string, days: number) {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms + days * 86400000).toISOString().slice(0, 10);
}

function formatVnDate(iso: string) {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

function evaluateDate(
  dueRaw: string | Date | null | undefined,
  actionLabel: string,
  nowMs: number,
): OrderDeadlineStatus | null {
  if (!dueRaw) return null;
  const dueDate = vnDateKey(dueRaw);
  const today = vnDateKey(nowMs);
  if (!dueDate || !today || dueDate > today) return null;
  const days = diffDays(dueDate, today);
  if (days > 0) {
    return {
      state: 'overdue',
      badge: 'Quá hạn',
      title: `Quá hạn ${actionLabel} (${days} ngày)`,
      detail: `Đơn đã quá hạn ${actionLabel} từ ngày ${formatVnDate(dueDate)} nhưng chưa chuyển trạng thái.`,
      daysOverdue: days,
    };
  }
  return {
    state: 'due',
    badge: 'Đã đến hạn',
    title: `Đã đến hạn ${actionLabel} hôm nay`,
    detail: `Hôm nay (${formatVnDate(dueDate)}) là hạn ${actionLabel}, đơn vẫn chưa chuyển trạng thái.`,
    daysOverdue: 0,
  };
}

export function getYearbookDeadline(
  lifecycle: string | undefined,
  shootDate: string | null | undefined,
  deliveryTargetDate: string | null | undefined,
  nowMs = Date.now(),
): OrderDeadlineStatus | null {
  if (lifecycle === 'confirmed') {
    return evaluateDate(shootDate, 'chụp', nowMs);
  }
  if (lifecycle && ['shooting', 'editing', 'revision_requested'].includes(lifecycle)) {
    return evaluateDate(deliveryTargetDate, 'bàn giao ảnh', nowMs);
  }
  return null;
}

export function getConceptDeadline(
  status: string | undefined,
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  nowMs = Date.now(),
): OrderDeadlineStatus | null {
  if (status !== 'confirmed' || !startAt) return null;
  const dueDate = vnDateKey(startAt);
  const today = vnDateKey(nowMs);
  if (!dueDate || !today || dueDate > today) return null;
  const days = diffDays(dueDate, today);
  const endMs = endAt ? Date.parse(endAt) : Date.parse(startAt);
  if (days > 0 || (Number.isFinite(endMs) && nowMs > endMs)) {
    return {
      state: 'overdue',
      badge: 'Quá hạn',
      title: days > 0 ? `Quá hạn chụp (${days} ngày)` : 'Quá hạn chụp',
      detail: `Buổi chụp theo lịch ngày ${formatVnDate(dueDate)} đã qua nhưng đơn chưa chuyển sang Đã chụp.`,
      daysOverdue: Math.max(0, days),
    };
  }
  return {
    state: 'due',
    badge: 'Đã đến hạn',
    title: 'Đã đến hạn chụp hôm nay',
    detail: `Hôm nay (${formatVnDate(dueDate)}) là ngày chụp nhưng đơn chưa chuyển trạng thái.`,
    daysOverdue: 0,
  };
}

export function getRentalDeadline(
  status: string | undefined,
  receiveDate: string | null | undefined,
  returnDate: string | null | undefined,
  nowMs = Date.now(),
): OrderDeadlineStatus | null {
  if (status === 'confirmed') {
    return evaluateDate(receiveDate, 'giao đồ', nowMs);
  }
  if (status === 'checked_out' || status === 'handed_over') {
    if (!returnDate) return null;
    const baseReturnDate = vnDateKey(returnDate);
    const today = vnDateKey(nowMs);
    if (!baseReturnDate || !today) return null;
    // Khách có 1 ngày sau khi kết thúc thuê để trả đồ
    const returnDueDate = addDays(baseReturnDate, 1);
    if (returnDueDate > today) return null;
    const days = diffDays(returnDueDate, today);
    if (days > 0) {
      return {
        state: 'overdue',
        badge: 'Quá hạn',
        title: `Quá hạn trả đồ (${days} ngày)`,
        detail: `Đã hết hạn trả đồ (${formatVnDate(returnDueDate)}, sau 1 ngày kể từ ngày kết thúc thuê ${formatVnDate(baseReturnDate)}) nhưng chưa xác nhận đã trả đồ.`,
        daysOverdue: days,
      };
    }
    return {
      state: 'due',
      badge: 'Đến hạn trả đồ',
      title: 'Đến hạn trả đồ hôm nay',
      detail: `Hôm nay (${formatVnDate(returnDueDate)}) là hạn cuối trả đồ (1 ngày sau khi kết thúc thuê ${formatVnDate(baseReturnDate)}).`,
      daysOverdue: 0,
    };
  }
  return null;
}

export function getPrintDeadline(
  status: string | undefined,
  estimatedDeliveryAt: string | null | undefined,
  confirmedAt: string | null | undefined,
  createdAt: string | null | undefined,
  nowMs = Date.now(),
): OrderDeadlineStatus | null {
  if (
    !status ||
    !['confirmed', 'printing', 'framing', 'ready_for_pickup', 'shipping'].includes(status)
  ) {
    return null;
  }
  if (estimatedDeliveryAt) {
    return evaluateDate(estimatedDeliveryAt, 'giao ảnh in', nowMs);
  }
  const base = confirmedAt || createdAt;
  if (!base) return null;
  const baseMs = Date.parse(base);
  if (!Number.isFinite(baseMs)) return null;
  return evaluateDate(new Date(baseMs + 5 * 86400000), 'giao ảnh in', nowMs);
}
