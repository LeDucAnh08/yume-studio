import { integer, readJson } from '../../mysql/database';

/** Chuyển đổi bản ghi đơn chụp kỷ yếu hoặc concept sang DTO thống nhất cho feed lịch chụp. */
export async function shootOrderDto(
  row: Record<string, any>,
  id: string,
  people: Record<string, any>[],
  userIds: Map<string, string>,
  includePaymentDetails: boolean,
) {
  const concept = row.service_type === 'concept',
    snapshot = readJson<Record<string, any>>(concept ? row.snapshot : row.package_snapshot, {});
  const own = concept
    ? row.own_role === 'photographer'
      ? 'lead'
      : 'editor'
    : row.own_role === 'lead'
      ? 'lead'
      : 'support';
  const crew = people.filter((person) => String(person.order_id) === String(row.id)),
    person = async (value: any) =>
      value
        ? {
            _id: userIds.get(String(value.id))!,
            name: value.name || value.username,
            username: value.username,
          }
        : null;
  const start = concept ? row.concept_start : row.start_at,
    end = concept ? row.concept_end : row.end_at,
    clock = (date: any, fallback?: string) =>
      date ? new Date(+new Date(date) + 25200000).toISOString().slice(11, 16) : fallback;
  const lead = crew.find((value) => ['lead', 'photographer'].includes(value.role));
  return {
    _id: id,
    bookingId: id,
    service: row.service_type,
    type: row.service_type,
    title: concept ? snapshot.conceptName : row.class_name || snapshot.name,
    packageName: snapshot.name,
    className: concept ? row.contact_name : row.class_name,
    school: row.school,
    contactName: row.contact_name,
    phone: row.phone,
    progressStatus: row.progress_status,
    packageReservation: row.package_reservation_status
      ? { status: row.package_reservation_status, expiresAt: row.package_reservation_expires_at }
      : null,
    conceptName: snapshot.conceptName,
    version: row.version,
    stage: row.stage,
    orderStage: row.stage,
    role: own,
    bookingStatus: concept
      ? ['cancelled', 'expired'].includes(row.concept_status)
        ? 'cancelled'
        : 'approved'
      : row.intake_status,
    lifecycle: concept ? row.concept_status : row.lifecycle,
    shootDate: row.shoot_date,
    startTime: clock(start, row.legacy_start_time),
    endTime: clock(end, row.legacy_end_time),
    shootWindow: start && end ? { startAt: start, endAt: end } : null,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    assignedPhotographer: await person(lead),
    assignedSupportPhotographers: await Promise.all(
      crew.filter((value) => value !== lead).map(person),
    ),
    actualShoot: concept
      ? row.own_role === 'photographer' &&
        ['confirmed', 'shot', 'completed'].includes(row.concept_status)
      : ['confirmed', 'completed'].includes(row.schedule_status),
    location: concept ? 'Studio' : row.location,
    deadline: concept
      ? null
      : readJson<Record<string, any>>(row.delivery_terms, {}).targetDate || null,
    completedAt: row.completed_at,
    acceptedAt: row.accepted_at,
    albumStatus: row.album_status,
    ...(includePaymentDetails
      ? {
          conceptNetReceived: concept ? integer(row.net_received) : undefined,
          refundDue: concept ? integer(row.refund_due) : undefined,
          ...(!concept
            ? (() => {
                const netReceived = integer(row.net_received),
                  payable = integer(row.payable),
                  rawRefund = Math.max(0, netReceived - payable),
                  cancelledOrExpired =
                    row.intake_status === 'cancelled' ||
                    row.lifecycle === 'cancelled' ||
                    row.package_reservation_status === 'expired';
                return {
                  payment: {
                    netReceived,
                    totalDue: Math.max(0, payable - netReceived),
                    refundDue:
                      !cancelledOrExpired &&
                      row.has_manual_cash &&
                      rawRefund > 0 &&
                      rawRefund < 1000
                        ? 0
                        : rawRefund,
                  },
                };
              })()
            : {}),
        }
      : {}),
  };
}
