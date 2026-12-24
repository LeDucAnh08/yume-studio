import { readJson } from '../../mysql/database';

export type OrderNotice = 'schedule_confirmed' | 'order_changed' | 'order_cancelled';

/** Escape các ký tự HTML đặc biệt trong chuỗi văn bản. */
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

/** Tạo cấu trúc nội dung email dạng văn bản thuần và HTML kèm nút liên kết. */
export function emailMessageDto(
  from: string,
  to: string,
  subject: string,
  text: string,
  href: string,
  label: string,
) {
  return {
    from,
    to: [to],
    subject,
    text: `${text}\n\n${label}: ${href}`,
    html: `<div lang="vi" style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:24px;line-height:1.6"><h1>${escape(subject)}</h1><p>${escape(text).replace(/\n/g, '<br>')}</p><p><a href="${escape(href)}">${escape(label)}</a></p></div>`,
  };
}

/** Tạo payload email thông báo duyệt dịch vụ hoặc bàn giao album ảnh cho khách hàng. */
export function serviceEmailPayloadDto(input: {
  from: string;
  origin: string;
  namespace: string;
  orderId: string;
  externalOrderId: string;
  serviceType: string;
  clientId: string;
  recipientName: string;
  to: string;
  event: 'service_approved' | 'photos_delivered';
  version?: number;
  yearbookOrder?: Record<string, any> | null;
}) {
  const service = input.serviceType === 'yearbook' ? 'chụp kỉ yếu' : 'chụp concept';
  let text = `Xin chào ${input.recipientName},\n`,
    label = 'Xem đơn dịch vụ';
  let awaitingDeposit = false;
  const href = `${input.origin}/account/${input.serviceType === 'yearbook' ? 'bookings' : 'concept-orders'}/${input.externalOrderId}${input.event === 'photos_delivered' ? '/delivery?version=' + input.version : ''}`;
  if (input.event === 'service_approved') {
    const order = input.yearbookOrder;
    if (!order) throw new Error('Approval email requires a yearbook order');
    text += `Studio đã duyệt yêu cầu ${service} của bạn (mã ${input.externalOrderId}).`;
    if (order.lifecycle === 'awaiting_deposit') {
      awaitingDeposit = true;
      const agreement = readJson<Record<string, any>>(order.agreement_snapshot, {});
      text += `\nTiền cọc theo thỏa thuận: ${Number(agreement.depositRequired || 0).toLocaleString('vi-VN')} đ.`;
      if (order.package_reservation_expires_at)
        text += `\nHạn đặt cọc: ${new Date(order.package_reservation_expires_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} (giờ Việt Nam).`;
      text +=
        '\nLịch đang được giữ tạm và chỉ được xác nhận khi đủ điều kiện đặt cọc. Đăng nhập để xem hướng dẫn thanh toán và tình trạng mới nhất.';
    } else
      text +=
        '\nStudio sẽ liên hệ tư vấn và xác nhận lịch chính thức. Vui lòng đăng nhập để xem chi tiết.';
  } else {
    if (!Number.isSafeInteger(input.version) || input.version! < 1)
      throw new Error('Delivery email requires an immutable version');
    text += `Thợ chụp đã bàn giao album ${service} của bạn (mã ${input.externalOrderId}), phiên bản ${input.version}.\nVui lòng đăng nhập để xem ảnh và phản hồi hoặc nghiệm thu theo trạng thái hiện tại của đơn.`;
    label = 'Xem ảnh bàn giao';
  }
  return {
    kind: input.event,
    userId: input.clientId,
    orderId: input.orderId,
    to: input.to,
    key: `mysql-${input.namespace.split(':').pop()}:${input.event}:${input.orderId}${input.event === 'photos_delivered' ? ':' + input.version : ''}`,
    message: emailMessageDto(
      input.from,
      input.to,
      input.event === 'service_approved'
        ? 'Yêu cầu dịch vụ đã được duyệt — Yume Studio'
        : 'Album ảnh của bạn đã được bàn giao — Yume Studio',
      text,
      href,
      label,
    ),
    event: { service: input.serviceType, deliveryVersion: input.version, awaitingDeposit },
  };
}

/** Tạo payload email thông báo trạng thái đơn hàng (xác nhận lịch, cập nhật đơn, hủy hoặc hết hạn). */
export function orderStateEmailPayloadDto(input: {
  from: string;
  origin: string;
  fingerprint: string;
  orderId: string;
  externalOrderId: string;
  service: 'yearbook' | 'concept' | 'rental';
  clientId: string;
  recipientName: string;
  to: string;
  event: OrderNotice;
  identityHash: string;
  reason: string;
  expired: boolean;
  schedule: Record<string, any> | null;
  crew: Record<string, any>[];
  quote: Record<string, any> | null;
  scheduleFingerprint: string;
  changeFingerprint: string;
}) {
  const route = { yearbook: 'bookings', concept: 'concept-orders', rental: 'rentals' }[
    input.service
  ];
  const name = { yearbook: 'chụp kỉ yếu', concept: 'chụp concept', rental: 'thuê trang phục' }[
    input.service
  ];
  const action =
    input.event === 'schedule_confirmed'
      ? 'Lịch chụp đã được chốt chính thức'
      : input.event === 'order_changed'
        ? 'Thay đổi đơn dịch vụ đã có hiệu lực'
        : input.expired
          ? 'Đơn dịch vụ đã hết hạn'
          : 'Đơn dịch vụ đã hủy';
  let text = `Xin chào ${input.recipientName},\n${action} cho dịch vụ ${name} của bạn (mã ${input.externalOrderId}).`;
  if (input.reason) text += `\nNội dung: ${input.reason}`;
  if (input.event !== 'order_cancelled') {
    if (input.schedule) {
      const date = (value: any) =>
        new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
      text +=
        input.schedule.start_at && input.schedule.end_at
          ? `\nLịch chụp: ${date(input.schedule.start_at)} – ${date(input.schedule.end_at)} (giờ Việt Nam).`
          : `\nNgày chụp: ${input.schedule.shoot_date}; ${input.schedule.legacy_start_time || ''} – ${input.schedule.legacy_end_time || ''} (giờ Việt Nam).`;
      if (input.schedule.location) text += `\nĐịa điểm: ${input.schedule.location}.`;
      if (input.crew.length)
        text += `\nEkip: ${input.crew.map((person) => `${person.name || person.username}${person.role === 'lead' ? ' (chính)' : ' (hỗ trợ)'}`).join(', ')}.`;
    } else if (input.service === 'rental' && input.quote) {
      const date = (value: any) => String(value).slice(0, 10).split('-').reverse().join('/');
      text += `\nNgày nhận: ${date(input.quote.receive_date)}.\nNgày trả: ${date(input.quote.return_date)}.`;
    } else text += '\nLịch chụp chính thức sẽ được xác nhận khi đơn đủ điều kiện.';
  }
  text += '\nĐăng nhập để xem chi tiết hiện hành và các khoản thanh toán hoặc cần hoàn trong đơn.';
  return {
    kind: input.event,
    userId: input.clientId,
    orderId: input.orderId,
    to: input.to,
    key: `mysql-${input.fingerprint}:${input.event}:${input.orderId}:${input.identityHash}`,
    message: emailMessageDto(
      input.from,
      input.to,
      `${action} — Yume Studio`,
      text,
      `${input.origin}/account/${route}/${input.externalOrderId}`,
      input.event === 'schedule_confirmed' ? 'Xem lịch chụp' : 'Xem chi tiết đơn',
    ),
    event: {
      service: input.service,
      terminalStatus: input.expired ? 'expired' : 'cancelled',
      stateFingerprint:
        input.event === 'schedule_confirmed' ? input.scheduleFingerprint : input.changeFingerprint,
    },
  };
}

/** Tạo payload email chứa liên kết xác minh địa chỉ email cho khách hàng. */
export function verifyEmailPayloadDto(input: {
  from: string;
  origin: string;
  fingerprint: string;
  userId: string;
  email: string;
  token: string;
  tokenHash: string;
}) {
  return {
    kind: 'verify_email',
    userId: input.userId,
    to: input.email,
    key: `mysql-verify:${input.fingerprint}:${input.userId}:${input.token}`,
    message: emailMessageDto(
      input.from,
      input.email,
      'Xác minh địa chỉ email của bạn — Yume Studio',
      'Đăng nhập bằng tài khoản đã yêu cầu để xác minh email nhận thông báo. Liên kết có hiệu lực trong 1 giờ, chỉ dùng một lần. Nếu không thực hiện yêu cầu này, hãy bỏ qua email.',
      `${input.origin}/account/verify-email#token=${input.token}`,
      'Xác minh email',
    ),
    event: { tokenHash: input.tokenHash },
  };
}

/** Tính ngày lịch Việt Nam (YYYY-MM-DD) cách thời điểm hiện tại `daysAhead` ngày. */
export function vietnamCalendarDateOffset(now: Date, daysAhead: number): string {
  const vnMs = +now + 7 * 3600000 + daysAhead * 86400000;
  return new Date(vnMs).toISOString().slice(0, 10);
}

/** Tạo payload email nhắc lịch chụp kỉ yếu cho thợ chụp trước ngày chụp 2 ngày. */
export function crewShootReminderPayloadDto(input: {
  from: string;
  origin: string;
  fingerprint: string;
  namespace: string;
  orderId: string;
  externalOrderId: string;
  scheduleId: string;
  shootDate: string;
  startAt?: Date | string | null;
  endAt?: Date | string | null;
  legacyStartTime?: string | null;
  legacyEndTime?: string | null;
  location?: string | null;
  className?: string | null;
  school?: string | null;
  packageName?: string | null;
  membersCount?: number | null;
  photographerId: string;
  photographerName: string;
  photographerRole: string;
  to: string;
  crew: ReadonlyArray<Record<string, any>>;
}) {
  const [y, m, d] = input.shootDate.split('-');
  const displayDate = y && m && d ? `${d}/${m}/${y}` : input.shootDate;
  const roleLabel = input.photographerRole === 'lead' ? 'Thợ chính' : 'Thợ hỗ trợ';
  const classLabel = [input.className, input.school].filter(Boolean).join(' · ');
  const timeText =
    input.startAt && input.endAt
      ? `${new Date(input.startAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} – ${new Date(input.endAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} ngày ${displayDate} (giờ Việt Nam)`
      : input.legacyStartTime && input.legacyEndTime
        ? `${input.legacyStartTime} – ${input.legacyEndTime} ngày ${displayDate} (giờ Việt Nam)`
        : `ngày ${displayDate} (giờ Việt Nam)`;

  let text = `Xin chào ${input.photographerName},\nBạn có lịch chụp kỉ yếu sau 2 ngày tới với vai trò ${roleLabel}.`;
  text += `\nMã đơn: ${input.externalOrderId}.`;
  if (classLabel) text += `\nLớp / Trường: ${classLabel}.`;
  if (input.packageName) text += `\nGói chụp: ${input.packageName}.`;
  if (input.membersCount) text += `\nSĩ số dự kiến: ${input.membersCount} học sinh.`;
  text += `\nThời gian: ${timeText}.`;
  if (input.location) text += `\nĐịa điểm: ${input.location}.`;
  if (input.crew.length) {
    text += `\nEkip chụp: ${input.crew
      .map(
        (person) =>
          `${person.name || person.username}${person.role === 'lead' ? ' (chính)' : ' (hỗ trợ)'}`,
      )
      .join(', ')}.`;
  }
  text +=
    '\nVui lòng kiểm tra danh sách học sinh, trang phục và chuẩn bị thiết bị trước buổi chụp.';

  return {
    kind: 'crew_shoot_reminder',
    userId: input.photographerId,
    orderId: input.orderId,
    to: input.to,
    key: `mysql-${input.fingerprint}:crew_shoot_reminder:${input.orderId}:${input.photographerId}:${input.shootDate}`,
    message: emailMessageDto(
      input.from,
      input.to,
      `Nhắc lịch chụp kỉ yếu ngày ${displayDate} — Yume Studio`,
      text,
      `${input.origin}/workflow-bookings/${input.externalOrderId}`,
      'Xem hồ sơ buổi chụp',
    ),
    event: {
      service: 'yearbook',
      shootDate: input.shootDate,
      scheduleId: input.scheduleId,
    },
  };
}

/** Tạo payload email nhắc lịch chụp (kỉ yếu hoặc concept) cho khách hàng trước 1 ngày. */
export function clientShootReminderPayloadDto(input: {
  from: string;
  origin: string;
  fingerprint: string;
  orderId: string;
  externalOrderId: string;
  service: 'yearbook' | 'concept';
  scheduleId: string;
  shootDate: string;
  startAt?: Date | string | null;
  endAt?: Date | string | null;
  legacyStartTime?: string | null;
  legacyEndTime?: string | null;
  location?: string | null;
  title?: string | null;
  clientId: string;
  recipientName: string;
  to: string;
  crew: ReadonlyArray<Record<string, any>>;
}) {
  const [y, m, d] = input.shootDate.split('-');
  const displayDate = y && m && d ? `${d}/${m}/${y}` : input.shootDate;
  const serviceName = input.service === 'yearbook' ? 'chụp kỉ yếu' : 'chụp concept';
  const route = input.service === 'yearbook' ? 'bookings' : 'concept-orders';
  const timeText =
    input.startAt && input.endAt
      ? `${new Date(input.startAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} – ${new Date(input.endAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} ngày ${displayDate} (giờ Việt Nam)`
      : input.legacyStartTime && input.legacyEndTime
        ? `${input.legacyStartTime} – ${input.legacyEndTime} ngày ${displayDate} (giờ Việt Nam)`
        : `ngày ${displayDate} (giờ Việt Nam)`;

  let text = `Xin chào ${input.recipientName},\nBạn có lịch ${serviceName} vào ngày mai (${displayDate}).`;
  text += `\nMã đơn: ${input.externalOrderId}.`;
  if (input.title) text += `\nNội dung: ${input.title}.`;
  text += `\nThời gian: ${timeText}.`;
  if (input.location) text += `\nĐịa điểm: ${input.location}.`;
  if (input.crew.length) {
    text += `\nEkip phụ trách: ${input.crew
      .map(
        (person) =>
          `${person.name || person.username}${person.role === 'lead' ? ' (chính)' : ' (hỗ trợ)'}`,
      )
      .join(', ')}.`;
  }
  text += '\nVui lòng đến đúng giờ và kiểm tra chi tiết đơn hàng trước buổi chụp.';

  return {
    kind: 'client_shoot_reminder',
    userId: input.clientId,
    orderId: input.orderId,
    to: input.to,
    key: `mysql-${input.fingerprint}:client_shoot_reminder:${input.orderId}:${input.shootDate}`,
    message: emailMessageDto(
      input.from,
      input.to,
      `Nhắc lịch ${serviceName} ngày ${displayDate} — Yume Studio`,
      text,
      `${input.origin}/account/${route}/${input.externalOrderId}`,
      'Xem chi tiết lịch chụp',
    ),
    event: {
      service: input.service,
      shootDate: input.shootDate,
      scheduleId: input.scheduleId,
    },
  };
}

/** Tạo payload email nhắc lịch nhận hoặc trả trang phục thuê cho khách hàng trước 1 ngày. */
export function clientRentalReminderPayloadDto(input: {
  from: string;
  origin: string;
  fingerprint: string;
  orderId: string;
  externalOrderId: string;
  phase: 'pickup' | 'return';
  receiveDate: string;
  returnDate: string;
  clientId: string;
  recipientName: string;
  to: string;
}) {
  const formatDay = (value: string) => {
    const clean = String(value).slice(0, 10);
    const [y, m, d] = clean.split('-');
    return y && m && d ? `${d}/${m}/${y}` : clean;
  };
  const targetDate = (input.phase === 'pickup' ? input.receiveDate : input.returnDate).slice(0, 10);
  const displayTarget = formatDay(targetDate);
  const displayReceive = formatDay(input.receiveDate);
  const displayReturn = formatDay(input.returnDate);
  const kind = input.phase === 'pickup' ? 'rental_pickup_reminder' : 'rental_return_reminder';
  const subject =
    input.phase === 'pickup'
      ? `Nhắc lịch nhận trang phục thuê ngày ${displayTarget} — Yume Studio`
      : `Nhắc lịch trả trang phục thuê ngày ${displayTarget} — Yume Studio`;

  let text =
    input.phase === 'pickup'
      ? `Xin chào ${input.recipientName},\nBạn có lịch nhận trang phục thuê vào ngày mai (${displayTarget}).`
      : `Xin chào ${input.recipientName},\nĐơn thuê trang phục của bạn đến hạn trả vào ngày mai (${displayTarget}).`;
  text += `\nMã đơn: ${input.externalOrderId}.`;
  text += `\nNgày nhận: ${displayReceive}.`;
  text += `\nNgày trả: ${displayReturn}.`;
  text +=
    input.phase === 'pickup'
      ? '\nVui lòng thanh toán đầy đủ phần tiền thuê còn lại (nếu có) và đến studio nhận đồ đúng hẹn.'
      : '\nVui lòng kiểm tra đủ số lượng, phụ kiện và gửi trả trang phục đúng hạn để tránh phát sinh phí trễ.';

  return {
    kind,
    userId: input.clientId,
    orderId: input.orderId,
    to: input.to,
    key: `mysql-${input.fingerprint}:${kind}:${input.orderId}:${targetDate}`,
    message: emailMessageDto(
      input.from,
      input.to,
      subject,
      text,
      `${input.origin}/account/rentals/${input.externalOrderId}`,
      'Xem chi tiết đơn thuê',
    ),
    event: {
      service: 'rental',
      phase: input.phase,
      targetDate,
    },
  };
}

/** Tạo DTO phản hồi kết quả yêu cầu gửi email xác minh. */
export function verificationRequestDto(email: string, testMode: boolean) {
  return { email, emailVerifiedAt: null, testMode };
}
