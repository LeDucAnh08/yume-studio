const assert = require('node:assert/strict');
const { test } = require('node:test');

const {
  crewShootReminderPayloadDto,
  vietnamCalendarDateOffset,
} = require('../src/modules/notifications/email.dto');

test('vietnamCalendarDateOffset computes exact +2 Vietnam calendar day across UTC midnight', () => {
  // 2026-12-24 23:30 VN -> +2 days = 2026-12-26
  assert.equal(vietnamCalendarDateOffset(new Date('2026-12-24T16:30:00.000Z'), 2), '2026-12-26');
  // 2026-12-25 00:30 VN -> +2 days = 2026-12-27
  assert.equal(vietnamCalendarDateOffset(new Date('2026-12-24T17:30:00.000Z'), 2), '2026-12-27');
});

test('crewShootReminderPayloadDto formats yearbook photographer reminder with unique dedupe key', () => {
  const dto = crewShootReminderPayloadDto({
    from: 'Yume Studio <noreply@yumestudio.vn>',
    origin: 'https://yumestudio.vn',
    fingerprint: 'fp123',
    namespace: 'studio:mysql:fp123',
    orderId: '82',
    externalOrderId: 'booking-82',
    scheduleId: '15',
    shootDate: '2026-12-26',
    startAt: '2026-12-26T00:00:00.000Z',
    endAt: '2026-12-26T08:00:00.000Z',
    location: 'Nam Đồng',
    className: '12A14',
    school: 'Lê Quý Đôn',
    packageName: 'Dấu ấn Tốt nghiệp',
    membersCount: 58,
    photographerId: '38',
    photographerName: 'Phan Danh Hùng',
    photographerRole: 'lead',
    to: 'hung@example.com',
    crew: [
      { name: 'Phan Danh Hùng', role: 'lead' },
      { name: 'Trần Anh Khoa', role: 'support' },
    ],
  });

  assert.equal(dto.kind, 'crew_shoot_reminder');
  assert.ok(dto.kind.length <= 30);
  assert.equal(dto.key, 'mysql-fp123:crew_shoot_reminder:82:38:2026-12-26');
  assert.equal(dto.userId, '38');
  assert.equal(dto.orderId, '82');
  assert.equal(dto.to, 'hung@example.com');
  assert.equal(dto.event.service, 'yearbook');
  assert.equal(dto.event.shootDate, '2026-12-26');
  assert.match(dto.message.subject, /26\/12\/2026/);
  assert.match(dto.message.text, /Thợ chính/);
  assert.match(dto.message.text, /12A14 · Lê Quý Đôn/);
  assert.match(dto.message.text, /Nam Đồng/);
  assert.match(dto.message.text, /Phan Danh Hùng \(chính\), Trần Anh Khoa \(hỗ trợ\)/);
  assert.match(dto.message.text, /https:\/\/yumestudio\.vn\/workflow-bookings\/booking-82/);
});
