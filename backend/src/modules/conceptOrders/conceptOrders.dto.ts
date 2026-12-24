import { SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { findUserDisplayName } from './conceptOrders.repository';

/** Kiểm tra người dùng hiện tại có phải quản trị viên hay không. */
export const adminConcept = (by: SqlActor) => by.roles.some((role) => role === 1);
/** Kiểm tra người dùng hiện tại có phải chủ sở hữu của đơn concept hay không. */
export const ownerConcept = (order: any, by: SqlActor) => order.clientSqlId === by.sqlId;
/** Kiểm tra người dùng có được phân công chụp hoặc hậu kỳ cho đơn concept hay không. */
export const assignedConcept = (order: any, by: SqlActor) =>
  [order.photographerSqlId, order.editorSqlId].includes(by.sqlId);
/** Tính tổng số tiền thực thu ròng (đã trừ hoàn tiền) của đơn concept. */
export const netConcept = (order: any) =>
  order.payments.reduce(
    (sum: number, payment: any) =>
      sum + (payment.kind === 'refund' ? -payment.amount : payment.amount),
    0,
  );
/** Kiểm tra đơn concept có đủ điều kiện đổi lịch một lần trước 48 giờ hay không. */
export const canRescheduleConcept = (order: any, now = Date.now()) =>
  order.status === 'confirmed' &&
  order.rescheduleCount === 0 &&
  +order.startAt - now >= 48 * 3600000;

/** Tính tiền giữ lại và tiền hoàn khi khách tự hủy đơn concept (ném 409 nếu quá hạn hoặc sai trạng thái). */
export function cancellationConcept(order: any, now = Date.now()) {
  const cutoff = Math.min(+new Date(order.originalStartAt), +new Date(order.startAt)),
    remaining = cutoff - now;
  if (now >= +order.startAt || !['awaiting_deposit', 'confirmed'].includes(order.status))
    throw new SqlProblem(409, 'Đơn không còn được tự hủy. Liên hệ Studio.');
  const received = netConcept(order),
    kept =
      order.status === 'awaiting_deposit' || remaining >= 48 * 3600000
        ? 0
        : remaining >= 24 * 3600000
          ? Math.ceil(order.snapshot.deposit / 2)
          : order.snapshot.deposit;
  return { retained: Math.min(kept, received), refundDue: Math.max(0, received - kept) };
}

/** Thêm một event lịch sử vào order.events (gắn tiền tố Sale nếu actor là role 7). */
export const conceptEvent = (order: any, action: string, message: string, by?: SqlActor) =>
  order.events.push({
    action,
    message: by?.roles.includes(7) ? `Sale ${by.name || by.username}: ${message}` : message,
    at: new Date(),
    actorSqlId: by?.sqlId,
  });

/** Map trạng thái nội bộ của đơn concept sang orderStage hiển thị cho UI (hoặc null). */
export function conceptStage(status: string): string | null {
  return (
    (
      {
        confirmed: 'deposited',
        shot: 'handing_over',
        completed: 'completed',
        cancelled: 'cancelled',
        expired: 'cancelled',
      } as Record<string, string>
    )[status] || null
  );
}

/** Map tham số lọc view sang danh sách status đơn concept hợp lệ (ném 400 nếu không hợp lệ). */
export function conceptStatuses(view: unknown) {
  const stages: Record<string, string[]> = {
    deposited: ['confirmed'],
    handing_over: ['shot'],
    completed: ['completed'],
    cancelled: ['cancelled', 'expired'],
  };
  if (view === 'all') return Object.values(stages).flat();
  if (typeof view !== 'string' || !Object.prototype.hasOwnProperty.call(stages, view))
    throw new SqlProblem(400, 'Trạng thái đơn concept không hợp lệ.');
  return stages[view];
}

/** Tìm sự kiện báo nghỉ đột xuất gần nhất đang còn hiệu lực (chưa đổi thợ / chưa hủy / chưa chụp). */
export function activePhotographerEmergency(order: any) {
  if (order.status !== 'confirmed' || !Array.isArray(order.events)) return null;
  const relevant = order.events.filter((e: any) =>
    [
      'photographer-emergency',
      'swap-photographer',
      'emergency-refund',
      'cancel',
      'exception-cancel',
      'shot',
    ].includes(e.action),
  );
  const latest = relevant[relevant.length - 1];
  return latest?.action === 'photographer-emergency' ? latest : null;
}

/** Chuyển đổi dữ liệu đơn concept sang DTO phản hồi phù hợp với quyền người xem. */
export async function conceptOrderDto(unit: SqlUnit, order: any, by: SqlActor) {
  const monetary = ownerConcept(order, by) || adminConcept(by) || by.roles.includes(7),
    status =
      order.status === 'awaiting_deposit' && +new Date(order.reservation.expiresAt) <= Date.now()
        ? 'expired'
        : order.status;
  const result: any = {
    _id: order._id,
    client: order.client,
    concept: order.concept,
    package: order.package,
    snapshot: monetary
      ? order.snapshot
      : {
          name: order.snapshot.name,
          conceptName: order.snapshot.conceptName,
          durationMinutes: order.snapshot.durationMinutes,
          retouchQuota: order.snapshot.retouchQuota,
          decor: order.snapshot.decor,
        },
    contactName: order.contactName,
    phone: order.phone,
    people: order.people,
    brief: order.brief,
    references: order.references,
    photographer: order.photographer,
    editor: order.editor,
    startAt: order.startAt,
    endAt: order.endAt,
    originalStartAt: order.originalStartAt,
    status,
    reservation: order.reservation,
    costumes: order.costumes.map(({ costumeSqlId: _id, ...value }: any) => value),
    wardrobeMeasurements: order.wardrobeMeasurements,
    wardrobe: order.wardrobe,
    schedule: order.schedule,
    shotAt: order.shotAt,
    rescheduleCount: order.rescheduleCount,
    paymentRequests: monetary
      ? order.paymentRequests.map((payment: any) => ({
          ...payment,
          demoSimulation: payment.demoSimulation && (ownerConcept(order, by) || adminConcept(by)),
        }))
      : [],
    ...(monetary
      ? {
          payments: order.payments,
          refundDue: order.refundDue,
          retained: order.retained,
          netReceived: netConcept(order),
        }
      : {}),
    version: order.version,
    events: order.events.map(({ _sqlId: _id, ...value }: any) => value),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    orderStage: conceptStage(status),
    canManage: adminConcept(by) || by.roles.includes(7),
    canEdit: adminConcept(by) || assignedConcept(order, by),
    canAccount: adminConcept(by),
    isOwner: ownerConcept(order, by),
    canReschedule: ownerConcept(order, by) && canRescheduleConcept(order),
    canCancel:
      ownerConcept(order, by) &&
      ['awaiting_deposit', 'confirmed'].includes(status) &&
      +order.startAt > Date.now(),
    photographerEmergency: order.photographerEmergency || null,
  };
  if (!monetary)
    for (const [property, id] of [
      ['photographerName', order.photographerSqlId],
      ['editorName', order.editorSqlId],
    ])
      if (id) {
        const user = await findUserDisplayName(unit, id);
        if (user) result[property] = user.name || user.username;
      }
  return result;
}
