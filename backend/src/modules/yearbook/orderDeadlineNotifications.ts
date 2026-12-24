import { externalAliases, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';

export type DeadlineNotificationDto = {
  _id: string;
  bookingId: string;
  message: string;
  at: string;
  unread: boolean;
  href: string;
};

function vnDateString(date: Date) {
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

/** Tổng hợp thông báo các đơn chụp, thuê đồ, in ảnh đã đến hạn hoặc quá hạn nhưng chưa chuyển trạng thái cho Admin/Sale. */
export async function listOrderDeadlineNotifications(
  unit: SqlUnit,
  user: SqlActor,
): Promise<DeadlineNotificationDto[]> {
  const now = new Date();
  const todayVn = vnDateString(now);
  const readAtMs = user.notificationReadAt ? +new Date(user.notificationReadAt) : 0;
  const items: DeadlineNotificationDto[] = [];

  // 1. Đơn chụp kỷ yếu: đã chốt lịch (confirmed) nhưng đã đến/quá ngày chụp
  const ybRows = await unit.rows<{
    order_id: string | number;
    class_name: string | null;
    contact_name: string | null;
    shoot_at: Date | string | null;
    updated_at: Date | string | null;
  }>(
    `SELECT y.order_id, y.class_name, o.contact_name,
            COALESCE(s.start_at, s.shoot_date, y.requested_start_at) AS shoot_at,
            COALESCE(y.workflow_updated_at, o.updated_at) AS updated_at
     FROM yearbook_orders y
     JOIN orders o ON o.id = y.order_id
     LEFT JOIN schedules s ON s.order_id = y.order_id
     WHERE y.intake_status = 'approved'
       AND y.lifecycle = 'confirmed'
       AND COALESCE(s.start_at, s.shoot_date, y.requested_start_at) IS NOT NULL
     ORDER BY shoot_at ASC
     LIMIT 50`,
  );
  if (ybRows.length) {
    const extMap = await externalAliases(
      unit,
      'orders',
      ybRows.map((r) => String(r.order_id)),
      'bookings',
    );
    for (const r of ybRows) {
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
  }

  // 2. Đơn chụp concept: đã xác nhận (confirmed) nhưng đến/quá giờ chụp mà chưa chuyển Đã chụp
  const conceptRows = await unit.rows<{
    order_id: string | number;
    contact_name: string | null;
    start_at: Date | string | null;
    end_at: Date | string | null;
  }>(
    `SELECT c.order_id, o.contact_name, c.start_at, c.end_at
     FROM concept_orders c
     JOIN orders o ON o.id = c.order_id
     WHERE c.status = 'confirmed'
       AND c.start_at IS NOT NULL
     ORDER BY c.start_at ASC
     LIMIT 50`,
  );
  if (conceptRows.length) {
    const extMap = await externalAliases(
      unit,
      'orders',
      conceptRows.map((r) => String(r.order_id)),
      'conceptorders',
    );
    for (const r of conceptRows) {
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
  }

  // 3. Đơn thuê trang phục: confirmed (chưa giao đồ) hoặc handed_over (chưa trả đồ)
  const rentalRows = await unit.rows<{
    order_id: string | number;
    contact_name: string | null;
    status: string;
    receive_date: Date | string | null;
    return_date: Date | string | null;
  }>(
    `SELECT r.order_id, o.contact_name, r.status,
            COALESCE(q.receive_date, r.requested_receive_date) AS receive_date,
            COALESCE(q.return_date, r.requested_return_date) AS return_date
     FROM rental_orders r
     JOIN orders o ON o.id = r.order_id
     LEFT JOIN quotes q ON q.order_id = r.order_id AND q.is_current = 1
     WHERE r.status IN ('confirmed', 'checked_out', 'handed_over')
     ORDER BY COALESCE(q.receive_date, r.requested_receive_date) ASC
     LIMIT 50`,
  );
  if (rentalRows.length) {
    const extMap = await externalAliases(
      unit,
      'orders',
      rentalRows.map((r) => String(r.order_id)),
      'rentalorders',
    );
    for (const r of rentalRows) {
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
  }

  // 4. Đơn in ảnh: chưa hoàn tất/hủy nhưng đến hoặc quá hạn giao dự kiến
  const printRows = await unit.rows<{
    id: string | number;
    order_code: string;
    status: string;
    estimated_delivery_at: Date | string | null;
    confirmed_at: Date | string | null;
    created_at: Date | string;
  }>(
    `SELECT p.id, p.order_code, p.status, s.estimated_delivery_at, p.confirmed_at, p.created_at
     FROM print_orders p
     LEFT JOIN print_shipping_information s ON s.print_order_id = p.id
     WHERE p.status IN ('confirmed', 'printing', 'framing', 'ready_for_pickup', 'shipping')
     ORDER BY COALESCE(s.estimated_delivery_at, p.confirmed_at, p.created_at) ASC
     LIMIT 50`,
  );
  for (const r of printRows) {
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

  items.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  return items;
}
