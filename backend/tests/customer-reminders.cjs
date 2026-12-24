const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  clientShootReminderPayloadDto,
  clientRentalReminderPayloadDto,
  vietnamCalendarDateOffset,
} = require('../src/modules/notifications/email.dto');

test('vietnamCalendarDateOffset computes exact +1 Vietnam calendar day across UTC midnight', () => {
  // 2026-12-24 23:30 VN -> +1 day = 2026-12-25
  assert.equal(vietnamCalendarDateOffset(new Date('2026-12-24T16:30:00.000Z'), 1), '2026-12-25');
  // 2026-12-25 00:30 VN -> +1 day = 2026-12-26
  assert.equal(vietnamCalendarDateOffset(new Date('2026-12-24T17:30:00.000Z'), 1), '2026-12-26');
});

test('clientShootReminderPayloadDto formats yearbook and concept shoot reminders for customers', () => {
  const yearbook = clientShootReminderPayloadDto({
    from: 'Yume Studio <noreply@yumestudio.vn>',
    origin: 'https://yumestudio.vn',
    fingerprint: 'fp123',
    orderId: '82',
    externalOrderId: 'booking-82',
    service: 'yearbook',
    scheduleId: '15',
    shootDate: '2026-12-25',
    startAt: '2026-12-25T00:00:00.000Z',
    endAt: '2026-12-25T08:00:00.000Z',
    location: 'Trường THPT Lê Quý Đôn',
    title: '12A14 · Lê Quý Đôn',
    clientId: '99',
    recipientName: 'Nguyễn Minh',
    to: 'minh@example.com',
    crew: [{ name: 'Phan Danh Hùng', role: 'lead' }],
  });

  assert.equal(yearbook.kind, 'client_shoot_reminder');
  assert.ok(yearbook.kind.length <= 30);
  assert.equal(yearbook.key, 'mysql-fp123:client_shoot_reminder:82:2026-12-25');
  assert.equal(yearbook.event.service, 'yearbook');
  assert.equal(yearbook.event.shootDate, '2026-12-25');
  assert.match(yearbook.message.subject, /chụp kỉ yếu ngày 25\/12\/2026/);
  assert.match(yearbook.message.text, /12A14 · Lê Quý Đôn/);
  assert.match(yearbook.message.text, /https:\/\/yumestudio\.vn\/account\/bookings\/booking-82/);

  const concept = clientShootReminderPayloadDto({
    from: 'Yume Studio <noreply@yumestudio.vn>',
    origin: 'https://yumestudio.vn',
    fingerprint: 'fp123',
    orderId: '91',
    externalOrderId: 'concept-91',
    service: 'concept',
    scheduleId: '22',
    shootDate: '2026-12-25',
    startAt: '2026-12-25T02:00:00.000Z',
    endAt: '2026-12-25T04:00:00.000Z',
    location: 'Yume Studio',
    title: 'Nàng thơ mùa thu',
    clientId: '100',
    recipientName: 'Trần Lan',
    to: 'lan@example.com',
    crew: [],
  });

  assert.equal(concept.kind, 'client_shoot_reminder');
  assert.equal(concept.key, 'mysql-fp123:client_shoot_reminder:91:2026-12-25');
  assert.match(concept.message.subject, /chụp concept ngày 25\/12\/2026/);
  assert.match(
    concept.message.text,
    /https:\/\/yumestudio\.vn\/account\/concept-orders\/concept-91/,
  );
});

test('clientRentalReminderPayloadDto formats pickup and return reminders with distinct kinds and keys', () => {
  const pickup = clientRentalReminderPayloadDto({
    from: 'Yume Studio <noreply@yumestudio.vn>',
    origin: 'https://yumestudio.vn',
    fingerprint: 'fp123',
    orderId: '55',
    externalOrderId: 'rental-55',
    phase: 'pickup',
    receiveDate: '2026-12-25',
    returnDate: '2026-12-27',
    clientId: '101',
    recipientName: 'Lê Anh',
    to: 'anh@example.com',
  });

  assert.equal(pickup.kind, 'rental_pickup_reminder');
  assert.ok(pickup.kind.length <= 30);
  assert.equal(pickup.key, 'mysql-fp123:rental_pickup_reminder:55:2026-12-25');
  assert.equal(pickup.event.service, 'rental');
  assert.equal(pickup.event.phase, 'pickup');
  assert.equal(pickup.event.targetDate, '2026-12-25');
  assert.match(pickup.message.subject, /nhận trang phục thuê ngày 25\/12\/2026/);
  assert.match(pickup.message.text, /https:\/\/yumestudio\.vn\/account\/rentals\/rental-55/);

  const returned = clientRentalReminderPayloadDto({
    from: 'Yume Studio <noreply@yumestudio.vn>',
    origin: 'https://yumestudio.vn',
    fingerprint: 'fp123',
    orderId: '55',
    externalOrderId: 'rental-55',
    phase: 'return',
    receiveDate: '2026-12-25',
    returnDate: '2026-12-27',
    clientId: '101',
    recipientName: 'Lê Anh',
    to: 'anh@example.com',
  });

  assert.equal(returned.kind, 'rental_return_reminder');
  assert.ok(returned.kind.length <= 30);
  assert.equal(returned.key, 'mysql-fp123:rental_return_reminder:55:2026-12-27');
  assert.equal(returned.event.phase, 'return');
  assert.equal(returned.event.targetDate, '2026-12-27');
  assert.match(returned.message.subject, /trả trang phục thuê ngày 27\/12\/2026/);
  assert.match(returned.message.text, /đến hạn trả vào ngày mai \(27\/12\/2026\)/);
});
