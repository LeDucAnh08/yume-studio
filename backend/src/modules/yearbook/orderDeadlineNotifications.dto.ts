import type {
  ConceptDeadlineRow,
  PrintDeadlineRow,
  RentalDeadlineRow,
  YearbookDeadlineRow,
} from './orderDeadlineNotifications.repository';

export type DeadlineNotificationDto = {
  _id: string;
  bookingId: string;
  message: string;
  at: string;
  unread: boolean;
  href: string;
};

/** Chuyển thời điểm sang chuỗi ngày lịch Việt Nam (YYYY-MM-DD). */
export function vnDateString(date: Date) {
  return new Date(+date + 7 * 3600000).toISOString().slice(0, 10);
}

function diffCalendarDays(earlierIso: string, laterIso: string) {
  const a = Date.parse(`${earlierIso}T00:00:00Z`);
  const b = Date.parse(`${laterIso}T00:00:00Z`);
  return Math.round((b - a) / 86400000);
}

function displayVnDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-');
  return y && m && d ? `${d}/${m}/${y}` : isoDate;
}

/** Chuyển danh sách đơn chụp kỉ yếu đến/quá hạn sang danh sách thông báo DTO. */
export function yearbookDeadlineNotificationsDto(
  rows: ReadonlyArray<YearbookDeadlineRow>,
  extMap: ReadonlyMap<string, string>,
  todayVn: string,
  readAtMs: number,
): DeadlineNotificationDto[] {
  const items: DeadlineNotificationDto[] = [];
  for (const r of rows) {
    if (!r.shoot_at) continue;
    const dueDate = vnDateString(new Date(r.shoot_at));
    if (dueDate > todayVn) continue;
    const days = diffCalendarDays(dueDate, todayVn);
    const id = extMap.get(String(r.order_id)) || String(r.order_id);
    const label = r.class_name || r.contact_name || `#${id}`;
    const atIso = new Date(`${dueDate}T00:00:00+07:00`).toISOString();
    items.push({
      _id: `deadline:yearbook:${r.order_id}:${todayVn}`,
      bookingId: id,
      href: `/workflow-bookings/${id}`,
      at: atIso,
      unread: !readAtMs || +new Date(atIso) > readAtMs,
      message:
        days > 0
          ? `[Quá hạn] Đơn kỷ yếu ${label} đã quá hạn chụp ${days} ngày (lịch ${displayVnDate(dueDate)}) nhưng chưa chuyển trạng thái.`
          : `[Đã đến hạn] Đơn kỷ yếu ${label} đến lịch chụp hôm nay (${displayVnDate(dueDate)}) nhưng chưa chuyển sang Đang chụp.`,
    });
  }
  return items;
}

/** Chuyển danh sách đơn chụp concept đến/quá hạn sang danh sách thông báo DTO. */
export function conceptDeadlineNotificationsDto(
  rows: ReadonlyArray<ConceptDeadlineRow>,
  extMap: ReadonlyMap<string, string>,
  now: Date,
  todayVn: string,
  readAtMs: number,
): DeadlineNotificationDto[] {
  const items: DeadlineNotificationDto[] = [];
  for (const r of rows) {
    if (!r.start_at) continue;
    const dueDate = vnDateString(new Date(r.start_at));
    if (dueDate > todayVn) continue;
    const endMs = r.end_at ? +new Date(r.end_at) : +new Date(r.start_at);
    const isOverdue = dueDate < todayVn || +now > endMs;
    const days = diffCalendarDays(dueDate, todayVn);
    const id = extMap.get(String(r.order_id)) || String(r.order_id);
    const label = r.contact_name || `#${id}`;
    const atIso = new Date(r.start_at).toISOString();
    items.push({
      _id: `deadline:concept:${r.order_id}:${todayVn}`,
      bookingId: id,
      href: `/concept-orders/${id}`,
      at: atIso,
      unread: !readAtMs || +new Date(atIso) > readAtMs,
      message: isOverdue
        ? `[Quá hạn] Đơn chụp concept ${label} đã quá hạn chụp${days > 0 ? ` ${days} ngày` : ''} (lịch ${displayVnDate(dueDate)}) nhưng chưa ghi nhận Đã chụp.`
        : `[Đã đến hạn] Đơn chụp concept ${label} đến lịch chụp hôm nay (${displayVnDate(dueDate)}) nhưng chưa chuyển trạng thái.`,
    });
  }
  return items;
}

/** Chuyển danh sách đơn thuê trang phục đến/quá hạn giao hoặc trả sang danh sách thông báo DTO. */
export function rentalDeadlineNotificationsDto(
  rows: ReadonlyArray<RentalDeadlineRow>,
  extMap: ReadonlyMap<string, string>,
  todayVn: string,
  readAtMs: number,
): DeadlineNotificationDto[] {
  const items: DeadlineNotificationDto[] = [];
  for (const r of rows) {
    const targetRaw = r.status === 'confirmed' ? r.receive_date : r.return_date;
    if (!targetRaw) continue;
    const baseDate =
      typeof targetRaw === 'string' && /^\d{4}-\d{2}-\d{2}/.test(targetRaw)
        ? targetRaw.slice(0, 10)
        : vnDateString(new Date(targetRaw));
    // Đơn đang thuê (checked_out/handed_over) có 1 ngày sau ngày kết thúc thuê để trả đồ
    const dueDate =
      r.status === 'confirmed'
        ? baseDate
        : new Date(Date.parse(`${baseDate}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    if (dueDate > todayVn) continue;
    const days = diffCalendarDays(dueDate, todayVn);
    const id = extMap.get(String(r.order_id)) || String(r.order_id);
    const label = r.contact_name || `#${id}`;
    const actionLabel = r.status === 'confirmed' ? 'giao đồ' : 'trả đồ';
    const atIso = new Date(`${dueDate}T00:00:00+07:00`).toISOString();
    items.push({
      _id: `deadline:rental:${r.order_id}:${r.status}:${todayVn}`,
      bookingId: id,
      href: `/rental-orders/${id}`,
      at: atIso,
      unread: !readAtMs || +new Date(atIso) > readAtMs,
      message:
        days > 0
          ? `[Quá hạn] Đơn thuê đồ ${label} đã quá hạn ${actionLabel} ${days} ngày (hạn ${displayVnDate(dueDate)}).`
          : `[${r.status === 'confirmed' ? 'Đã đến hạn' : 'Đến hạn trả đồ'}] Đơn thuê đồ ${label} đến hạn ${actionLabel} hôm nay (${displayVnDate(dueDate)}) nhưng chưa chuyển trạng thái.`,
    });
  }
  return items;
}

/** Chuyển danh sách đơn in ảnh đến/quá hạn giao dự kiến sang danh sách thông báo DTO. */
export function printDeadlineNotificationsDto(
  rows: ReadonlyArray<PrintDeadlineRow>,
  todayVn: string,
  readAtMs: number,
): DeadlineNotificationDto[] {
  const items: DeadlineNotificationDto[] = [];
  for (const r of rows) {
    const dueDate = r.estimated_delivery_at
      ? vnDateString(new Date(r.estimated_delivery_at))
      : vnDateString(new Date(+new Date(r.confirmed_at || r.created_at) + 5 * 86400000));
    if (dueDate > todayVn) continue;
    const days = diffCalendarDays(dueDate, todayVn);
    const atIso = new Date(`${dueDate}T00:00:00+07:00`).toISOString();
    items.push({
      _id: `deadline:print:${r.id}:${todayVn}`,
      bookingId: String(r.id),
      href: `/print-orders`,
      at: atIso,
      unread: !readAtMs || +new Date(atIso) > readAtMs,
      message:
        days > 0
          ? `[Quá hạn] Đơn in ảnh ${r.order_code} đã quá hạn giao ${days} ngày (hẹn ${displayVnDate(dueDate)}) nhưng chưa hoàn tất.`
          : `[Đã đến hạn] Đơn in ảnh ${r.order_code} đến hạn giao hôm nay (${displayVnDate(dueDate)}) nhưng chưa chuyển trạng thái.`,
    });
  }
  return items;
}
