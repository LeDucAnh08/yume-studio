import { externalAliases, integer, readJson, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { computeCashRoundingSurplus, paymentRequestsForOrder } from '../payments/payments.dto';
import { isOperator } from '../sale/salePolicy';
import {
  allowedYearbookCostumes,
  findYearbookBookingEvents,
  findYearbookCrewWithUsers,
  findYearbookDeliveries,
  findYearbookDeliveryItems,
  findYearbookEvents,
  findYearbookFeedback,
  findYearbookIntakeHolds,
  findYearbookRevisions,
  findYearbookSchedule,
  findYearbookWorkflowCostumes,
  yearbookAccess,
  yearbookChanges,
  yearbookPayments,
  yearbookQuote,
  yearbookRoster,
  type YearbookRow,
} from './yearbook.repository';
import { computeYearbookCostumePlan } from './yearbookCostumePlan';
import { yearbookEffectiveMemberCount, yearbookRequiredCrewCount } from './yearbookRoster';

/** Tính phần tiền dư lẻ (< 1.000 đ/lần thu) phát sinh do làm tròn lên khi thu tiền mặt/khác của đơn kỷ yếu. */
export function yearbookCashRoundingSurplus(params: {
  entries: ReadonlyArray<any>;
  quote: { total?: number; proposedAt?: Date | string } | Record<string, any> | null;
  quoteHistory?: ReadonlyArray<
    { total?: number; proposedAt?: Date | string } | Record<string, any>
  >;
  payable: number;
  cancelledOrExpired: boolean;
}) {
  if (params.cancelledOrExpired || !params.quote) return 0;
  const quotes = [...(params.quoteHistory || []), params.quote]
    .filter((q): q is { total: number; proposedAt?: Date | string } => typeof q?.total === 'number')
    .sort((a, b) => +new Date(a.proposedAt || 0) - +new Date(b.proposedAt || 0));
  return computeCashRoundingSurplus(
    params.entries,
    (entry) => {
      const at = +new Date(entry.receivedAt || 0);
      let matched = quotes[0]?.total ?? params.payable;
      for (const q of quotes) {
        if (!q.proposedAt || +new Date(q.proposedAt) <= at) matched = q.total;
      }
      return matched;
    },
    params.payable,
  );
}

/** Trả về thông tin hướng dẫn chuyển khoản ngân hàng từ biến môi trường. */
export function paymentInstructions() {
  return {
    bankName: process.env.PAYMENT_BANK_NAME?.trim() || '',
    accountName: process.env.PAYMENT_ACCOUNT_NAME?.trim() || '',
    accountNumber: process.env.PAYMENT_ACCOUNT_NUMBER?.trim() || '',
    transferTemplate: process.env.PAYMENT_TRANSFER_TEMPLATE?.trim() || 'YUME {bookingId}',
  };
}

/** Xác định giai đoạn hiển thị hiện tại của đơn kỷ yếu dựa trên lịch chụp và yêu cầu thay đổi. */
export function yearbookStage(
  row: YearbookRow,
  schedule: YearbookRow | null,
  change: YearbookRow | null = null,
  now = Date.now(),
) {
  if (row.intake_status === 'rejected') return 'rejected';
  if (row.intake_status === 'cancelled' || row.lifecycle === 'cancelled') return 'cancelled';
  if (row.intake_status === 'pending') return 'pending';
  const lifecycle =
    row.lifecycle === 'change_pending'
      ? change?.previousLifecycle || (schedule ? 'confirmed' : 'intake')
      : row.lifecycle || 'intake';
  if (['confirmed', 'shooting', 'editing', 'revision_requested'].includes(lifecycle)) {
    if (
      schedule?.start_at &&
      schedule?.end_at &&
      +new Date(schedule.end_at) > +new Date(schedule.start_at)
    )
      return now < +new Date(schedule.start_at)
        ? 'confirmed'
        : now < +new Date(schedule.end_at)
          ? 'active'
          : 'editing';
    return ['editing', 'revision_requested'].includes(lifecycle) ? 'editing' : 'confirmed';
  }
  return (
    (
      {
        intake: 'awaiting_confirmation',
        quoting: 'awaiting_confirmation',
        awaiting_deposit: 'awaiting_confirmation',
        ready_to_confirm: 'awaiting_confirmation',
        delivered: 'delivered',
        accepted: 'delivered',
        completed: 'completed',
      } as Record<string, string>
    )[lifecycle] || 'awaiting_confirmation'
  );
}

/** Tạo biểu thức SQL tính giai đoạn hiện tại của đơn kỷ yếu cho truy vấn danh sách. */
export function yearbookStageSql(y = 'y', s = 's') {
  const lifecycle = `(CASE WHEN ${y}.lifecycle='change_pending' THEN COALESCE((SELECT c.previous_lifecycle FROM order_changes c WHERE c.order_id=${y}.order_id AND c.is_current=1 LIMIT 1),CASE WHEN ${s}.id IS NOT NULL THEN 'confirmed' ELSE 'intake' END) ELSE COALESCE(${y}.lifecycle,'intake') END)`;
  return `CASE WHEN ${y}.intake_status='rejected' THEN 'rejected' WHEN ${y}.intake_status='cancelled' OR ${y}.lifecycle='cancelled' THEN 'cancelled' WHEN ${y}.intake_status='pending' THEN 'pending' WHEN ${lifecycle} IN ('delivered','accepted') THEN 'delivered' WHEN ${lifecycle}='completed' THEN 'completed' WHEN ${lifecycle} IN ('confirmed','shooting','editing','revision_requested') THEN CASE WHEN ${s}.start_at IS NOT NULL AND ${s}.end_at>${s}.start_at THEN CASE WHEN UTC_TIMESTAMP(3)<${s}.start_at THEN 'confirmed' WHEN UTC_TIMESTAMP(3)<${s}.end_at THEN 'active' ELSE 'editing' END WHEN ${lifecycle} IN ('editing','revision_requested') THEN 'editing' ELSE 'confirmed' END ELSE 'awaiting_confirmation' END`;
}

/** Map danh sách ảnh trong một lần bàn giao (local hoặc Drive) sang DTO trả về client. */
export async function photoList(unit: SqlUnit, deliveryId: string, orderId: string) {
  const rows = await findYearbookDeliveryItems(unit, deliveryId);
  if (!rows.length) return [];
  const orderPublicId = await unit.external('orders', orderId, 'bookings');
  const uploadedIds = rows.filter((i) => i.uploaded_file_id).map((i) => i.uploaded_file_id);
  const albumPhotoIds = rows
    .flatMap((i) => [i.original_photo_id, i.album_photo_id])
    .filter(Boolean);
  const [uploadedMap, albumPhotoMap] = await Promise.all([
    unit.externalMany('uploaded_delivery_files', uploadedIds),
    unit.externalMany('album_photos', albumPhotoIds),
  ]);
  return rows.map((item) => {
    if (item.uploaded_file_id) {
      const id = uploadedMap.get(String(item.uploaded_file_id)) || String(item.uploaded_file_id);
      return {
        id,
        source: 'local',
        name: item.name,
        width: item.width,
        height: item.height,
        ...(item.original_photo_id
          ? {
              originalPhotoId:
                albumPhotoMap.get(String(item.original_photo_id)) || String(item.original_photo_id),
            }
          : {}),
      };
    }
    const drive = readJson<Record<string, any>>(item.drive_metadata, {});
    const photoId = albumPhotoMap.get(String(item.album_photo_id)) || String(item.album_photo_id);
    return {
      id: photoId,
      source: 'drive',
      name: drive.name || '',
      width: drive.width,
      height: drive.height,
      version: item.photo_version,
      photoUrl: `/api/bookings/${orderPublicId}/album/photos/${photoId}`,
    };
  });
}

/** Tổng hợp dữ liệu booking và workflow kỷ yếu thành DTO chi tiết theo quyền người dùng. */
export async function yearbookDto(unit: SqlUnit, row: YearbookRow, user: SqlActor) {
  const access = await yearbookAccess(unit, row, user),
    monetary = access.operator || access.owner;
  const [
    { current: quote, history: quoteHistory },
    payments,
    changes,
    members,
    schedule,
    events,
    crew,
    deliveries,
    revisions,
    feedback,
  ] = await Promise.all([
    yearbookQuote(unit, row.id),
    yearbookPayments(unit, row.id),
    yearbookChanges(unit, row.id),
    yearbookRoster(unit, row),
    findYearbookSchedule(unit, row.id),
    findYearbookEvents(unit, row.id),
    findYearbookCrewWithUsers(unit, row.id),
    findYearbookDeliveries(unit, row.id),
    findYearbookRevisions(unit, row.id),
    findYearbookFeedback(unit, row.id),
  ]);
  const crewIds = await externalAliases(
    unit,
    'users',
    crew.map((entry) => String(entry.user_id)),
    'users',
  );
  const person = async (entry: YearbookRow) => ({
    _id: crewIds.get(String(entry.user_id))!,
    name: entry.name || undefined,
    username: entry.username,
  });
  const assigned = crew.filter((entry) => entry.phase === 'assigned'),
    resourceCrew = crew.filter((entry) => entry.phase === 'resource'),
    team = resourceCrew.length ? resourceCrew : assigned;
  const lead = team.find((entry) => entry.role === 'lead') || team[0];
  const support = team.filter((entry) => entry !== lead);
  const costumes = await findYearbookWorkflowCostumes(unit, row.id);
  const costumeDto = await Promise.all(
    costumes.map(async (item) => ({
      costumeId: await unit.external('costumes', item.costume_id, 'costumes'),
      size: item.size,
      quantity: item.quantity,
      receiveDate: item.receive_date,
      returnDate: item.return_date,
    })),
  );
  const deliveryHistory = await Promise.all(
    deliveries.map(async (delivery) => ({
      version: delivery.version,
      deliveryUrl: delivery.delivery_url || undefined,
      photos: await photoList(unit, delivery.id, row.id),
      deliveredAt: delivery.delivered_at,
    })),
  );
  const latest = deliveryHistory.find((delivery) => delivery.version === row.delivery_version);
  const requests = monetary ? await paymentRequestsForOrder(unit, row.id) : [];
  const payable =
    row.package_reservation_status === 'expired'
      ? 0
      : changes.current?.status === 'applied' && changes.current.finalPayable !== undefined
        ? changes.current.finalPayable
        : quote?.total || 0;
  const cancelledOrExpired =
    row.intake_status === 'cancelled' ||
    row.lifecycle === 'cancelled' ||
    row.package_reservation_status === 'expired';
  const roundingSurplus = monetary
    ? yearbookCashRoundingSurplus({
        entries: payments.entries,
        quote,
        quoteHistory,
        payable,
        cancelledOrExpired,
      })
    : 0;
  const publicId = await unit.external('orders', row.id, 'bookings');
  const instruction = paymentInstructions();
  return {
    booking: {
      _id: publicId,
      status: row.intake_status,
      createdAt: row.created_at,
      reviewedAt: row.reviewed_at,
      cancelledAt: row.cancelled_at,
      cancellationReason: row.cancellation_reason || undefined,
      packageName: row.packageSnapshot.name || '',
      packageId: monetary
        ? await unit.external('yearbook_packages', row.package_id, 'packages')
        : undefined,
      pricePerMember: row.packageSnapshot.pricePerMember,
      studentsPerCrew: row.packageSnapshot.studentsPerCrew ?? undefined,
      packageAgreement: monetary ? row.agreement : undefined,
      members: row.members_count,
      className: row.class_name || '',
      school: row.school || '',
      contactName: row.contact_name,
      phone: row.phone,
      startAt: row.requested_start_at,
      endAt: row.requested_end_at,
      location: row.location,
      note: row.note || '',
      costumeSelections: [],
      costumeHold: null,
    },
    workflow: {
      bookingId: publicId,
      orderStage: yearbookStage(row, schedule, changes.current),
      shootWindow:
        schedule?.start_at && schedule?.end_at
          ? {
              startAt: new Date(schedule.start_at).toISOString(),
              endAt: new Date(schedule.end_at).toISOString(),
            }
          : null,
      packageReservation: row.package_reservation_status
        ? {
            status: row.package_reservation_status,
            expiresAt: row.package_reservation_expires_at,
            photographers: await Promise.all(
              crew.filter((entry) => entry.phase === 'package_hold').map(person),
            ),
          }
        : null,
      version: row.version,
      lifecycle: row.intake_status === 'cancelled' ? 'cancelled' : row.lifecycle || 'intake',
      assignedPhotographer: lead ? await person(lead) : null,
      assignedSupportPhotographers: await Promise.all(support.map(person)),
      proposedSchedule: quote?.proposedSchedule || null,
      quote: monetary ? quote : null,
      quoteHistory: monetary ? quoteHistory : [],
      payments: monetary
        ? {
            ...payments,
            requiredDeposit: quote?.depositRequired || 0,
            totalDue: Math.max(0, payable - payments.netReceived),
            refundDue: Math.max(0, payments.netReceived - payable - roundingSurplus),
          }
        : null,
      depositPayment: requests.find((request: any) => request.kind === 'deposit') || null,
      balancePayment:
        requests.find(
          (request: any) => request.kind === 'balance' && request.status === 'pending',
        ) ||
        requests.filter((request: any) => request.kind === 'balance').at(-1) ||
        null,
      resources: row.workflow_created_at
        ? {
            scheduleId: schedule
              ? await unit.external('schedules', schedule.id, 'schedules')
              : null,
            scheduleDetails: schedule
              ? {
                  _id: await unit.external('schedules', schedule.id, 'schedules'),
                  shootDate: schedule.shoot_date,
                  startTime: schedule.start_at
                    ? new Date(+new Date(schedule.start_at) + 25200000).toISOString().slice(11, 16)
                    : schedule.legacy_start_time,
                  endTime: schedule.end_at
                    ? new Date(+new Date(schedule.end_at) + 25200000).toISOString().slice(11, 16)
                    : schedule.legacy_end_time,
                  location: schedule.location,
                }
              : null,
            photographers: await Promise.all(
              resourceCrew.map((entry) => crewIds.get(String(entry.user_id))!),
            ),
            costumes: costumeDto,
          }
        : null,
      members: members.map(
        ({ sqlId: _sql, requestFingerprint: _fingerprint, ...member }: any) => member,
      ),
      billedMembers: yearbookEffectiveMemberCount(row, members.length),
      requiredPhotographers: yearbookRequiredCrewCount(row, members.length),
      allowedCostumes: monetary ? await allowedYearbookCostumes(unit, row) : [],
      costumeAllocationPlan: access.operator
        ? (await computeYearbookCostumePlan(unit, row, members, schedule, events))?.dto || null
        : null,
      progress: row.workflow_created_at
        ? {
            status: row.progress_status || 'not_started',
            deliveryVersion: row.delivery_version || 0,
            deliveryUrl: row.delivery_url || undefined,
            photos: latest?.photos || [],
            deliveredAt: row.delivered_at,
            acceptedAt: row.accepted_at,
            acceptedDeliveryVersion: row.accepted_delivery_version,
            revisionRequests: await Promise.all(
              revisions.map(async (revision) => ({
                _id: await unit.external('revision_requests', revision.id, 'bookingworkflows'),
                note: revision.note,
                deliveryVersion: revision.delivery_version,
                at: revision.requested_at,
                resolvedAt: revision.resolved_at,
              })),
            ),
          }
        : null,
      deliveryHistory,
      changeRequest: monetary ? changes.current : null,
      changeHistory: monetary ? changes.history : [],
      feedback:
        monetary && feedback
          ? { rating: feedback.rating, comment: feedback.comment, at: feedback.submitted_at }
          : null,
      paymentInstructions: monetary ? instruction : null,
      paymentReady:
        monetary &&
        !!(instruction.bankName && instruction.accountName && instruction.accountNumber),
      events: events
        .filter(
          (event) =>
            access.operator ||
            (access.owner
              ? event.audience === 'client'
              : event.audience === 'photographer' ||
                ['photographer.assign', 'booking.expire'].includes(event.action)),
        )
        .map((event) => ({ action: event.action, message: event.message, at: event.occurred_at })),
      memberEntry: monetary ? { opened: !!row.member_entry_opened } : null,
      createdAt: row.workflow_created_at,
      updatedAt: row.workflow_updated_at,
    },
  };
}

/** Tạo DTO chi tiết booking kỷ yếu gồm costume hold intake, snapshot và order_events theo quyền xem. */
export async function bookingRecordDto(unit: SqlUnit, row: YearbookRow, user: SqlActor) {
  const dto = await yearbookDto(unit, row, user),
    access = await yearbookAccess(unit, row, user),
    holds = await findYearbookIntakeHolds(unit, row.id);
  return {
    ...dto.booking,
    client: await unit.external('users', row.client_id, 'users'),
    package: await unit.external('yearbook_packages', row.package_id, 'packages'),
    packageSnapshot: row.packageSnapshot,
    students: row.intakeStudents,
    reviewNote: row.review_note || '',
    assignedPhotographer: dto.workflow.assignedPhotographer,
    assignedSupportPhotographers: dto.workflow.assignedSupportPhotographers,
    events: (await findYearbookBookingEvents(unit, row.id, access.admin ? 'admin' : 'client')).map(
      (event) => ({
        _id: String(event.id),
        audience: event.audience,
        message: event.message,
        at: event.occurred_at,
      }),
    ),
    costumeSelections: await Promise.all(
      holds.map(async (hold) => ({
        costumeId: await unit.external('costumes', hold.costume_id, 'costumes'),
        name: hold.name_snapshot || '',
        typeId: hold.type_id_snapshot || undefined,
        typeName: hold.type_name_snapshot || '',
        size: hold.size,
        quantity: hold.quantity,
      })),
    ),
    costumeHold: holds[0]
      ? {
          status:
            holds[0].status === 'temporary' && +new Date(holds[0].expires_at) <= Date.now()
              ? 'expired'
              : holds[0].status,
          receiveDate: holds[0].receive_date,
          returnDate: holds[0].return_date,
          expiresAt: holds[0].expires_at,
          releasedAt: holds[0].released_at,
          releaseReason: holds[0].release_reason,
        }
      : null,
  };
}

/** Chuyển đổi danh sách đơn kỷ yếu và thông tin ekip thành mảng DTO cho feed. */
export function yearbookFeedDto(
  rows: YearbookRow[],
  crew: YearbookRow[],
  orderIds: Map<string, string>,
  userIds: Map<string, string>,
  user: SqlActor,
) {
  return rows.map((row) => {
    const snapshot = readJson<Record<string, any>>(row.package_snapshot, {}),
      details = readJson<Record<string, any>>(row.details, {}),
      proposed = readJson<Record<string, any>>(row.proposed_schedule, {}),
      team = crew.filter((person) => String(person.order_id) === String(row.id));
    const person = (value: any) =>
      value
        ? {
            _id: userIds.get(String(value.id))!,
            name: value.name || value.username,
            username: value.username,
          }
        : null;
    const lead = team.find((value) => value.role === 'lead'),
      image = details.gallery?.[0]?.id,
      net = integer(row.net_received),
      payable = integer(row.payable),
      cancelledOrExpired =
        row.intake_status === 'cancelled' ||
        row.lifecycle === 'cancelled' ||
        row.package_reservation_status === 'expired',
      rawRefund = Math.max(0, net - payable),
      refundDue =
        !cancelledOrExpired && row.has_manual_cash && rawRefund > 0 && rawRefund < 1000
          ? 0
          : rawRefund;
    return {
      _id: orderIds.get(String(row.id))!,
      bookingId: orderIds.get(String(row.id))!,
      service: 'yearbook',
      type: 'yearbook',
      clientId: userIds.get(String(row.client_id))!,
      contactName: row.contact_name,
      phone: row.phone,
      packageName: snapshot.name || '',
      className: row.class_name,
      school: row.school,
      startAt: row.requested_start_at,
      endAt: row.requested_end_at,
      shootDate: row.shoot_date || proposed.shootDate || row.requested_start_at,
      startTime: row.confirmed_start
        ? new Date(+new Date(row.confirmed_start) + 25200000).toISOString().slice(11, 16)
        : row.legacy_start_time || proposed.startTime,
      updatedAt: row.workflow_updated_at || row.updated_at,
      createdAt: row.created_at,
      bookingStatus: row.intake_status,
      status: row.intake_status,
      lifecycle: row.lifecycle || 'intake',
      orderStage: row.stage,
      shootWindow:
        row.confirmed_start && row.confirmed_end
          ? {
              startAt: new Date(row.confirmed_start).toISOString(),
              endAt: new Date(row.confirmed_end).toISOString(),
            }
          : null,
      progressStatus: row.progress_status,
      version: row.version,
      assignedPhotographer: person(lead),
      assignedSupportPhotographers: team.filter((value) => value.role === 'support').map(person),
      packageReservation: row.package_reservation_status
        ? { status: row.package_reservation_status, expiresAt: row.package_reservation_expires_at }
        : null,
      thumbnailUrl: image
        ? image.startsWith('/') || /^https?:\/\//i.test(image)
          ? image
          : '/api/media/packages/' + encodeURIComponent(image)
        : undefined,
      ...(isOperator(user) || String(row.client_id) === user.sqlId
        ? {
            payment: {
              netReceived: net,
              totalDue: Math.max(0, payable - net),
              refundDue,
            },
          }
        : {}),
    };
  });
}

/** Chuyển đổi danh sách sự kiện đơn kỷ yếu thành DTO thông báo kèm trạng thái chưa đọc. */
export function yearbookNotificationDto(
  events: YearbookRow[],
  bookingIds: string[],
  user: SqlActor,
) {
  return events.map((event, index) => ({
    _id: String(event.id),
    bookingId: bookingIds[index],
    ...(event.service_type === 'concept'
      ? { href: `/account/concept-orders/${bookingIds[index]}` }
      : {}),
    message: event.message,
    at: event.occurred_at,
    unread: +new Date(event.occurred_at) > +(user.notificationReadAt || 0),
  }));
}
