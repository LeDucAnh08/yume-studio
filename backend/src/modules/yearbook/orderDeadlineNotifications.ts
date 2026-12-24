import type { SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import {
  conceptDeadlineNotificationsDto,
  printDeadlineNotificationsDto,
  rentalDeadlineNotificationsDto,
  vnDateString,
  yearbookDeadlineNotificationsDto,
  type DeadlineNotificationDto,
} from './orderDeadlineNotifications.dto';
import {
  findConceptDeadlineOrders,
  findDeadlineExternalIds,
  findPrintDeadlineOrders,
  findRentalDeadlineOrders,
  findYearbookDeadlineOrders,
} from './orderDeadlineNotifications.repository';

export type { DeadlineNotificationDto };

/** Tổng hợp thông báo các đơn chụp, thuê đồ, in ảnh đã đến hạn hoặc quá hạn nhưng chưa chuyển trạng thái cho Admin/Sale. */
export async function listOrderDeadlineNotifications(
  unit: SqlUnit,
  user: SqlActor,
): Promise<DeadlineNotificationDto[]> {
  const now = new Date();
  const todayVn = vnDateString(now);
  const readAtMs = user.notificationReadAt ? +new Date(user.notificationReadAt) : 0;

  const [ybRows, conceptRows, rentalRows, printRows] = await Promise.all([
    findYearbookDeadlineOrders(unit),
    findConceptDeadlineOrders(unit),
    findRentalDeadlineOrders(unit),
    findPrintDeadlineOrders(unit),
  ]);

  const [ybExtMap, conceptExtMap, rentalExtMap] = await Promise.all([
    findDeadlineExternalIds(
      unit,
      ybRows.map((r) => String(r.order_id)),
      'bookings',
    ),
    findDeadlineExternalIds(
      unit,
      conceptRows.map((r) => String(r.order_id)),
      'conceptorders',
    ),
    findDeadlineExternalIds(
      unit,
      rentalRows.map((r) => String(r.order_id)),
      'rentalorders',
    ),
  ]);

  const items: DeadlineNotificationDto[] = [
    ...yearbookDeadlineNotificationsDto(ybRows, ybExtMap, todayVn, readAtMs),
    ...conceptDeadlineNotificationsDto(conceptRows, conceptExtMap, now, todayVn, readAtMs),
    ...rentalDeadlineNotificationsDto(rentalRows, rentalExtMap, todayVn, readAtMs),
    ...printDeadlineNotificationsDto(printRows, todayVn, readAtMs),
  ];

  items.sort((a, b) => +new Date(b.at) - +new Date(a.at));
  return items;
}
