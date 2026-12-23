import type { SqlUnit } from '../../mysql/database';
import { costumeDto, packageDto } from '../catalog/catalog.dto';
import { classDto, staffPerson } from './staffData.dto';
import { loadScheduleDtoRelations } from './staffSchedules.repository';

const HOUR = 3600000;

/** Chuyển đổi mốc thời gian sang chuỗi giờ phút theo múi giờ Việt Nam. */
const clock = (value: Date | string | null, legacy?: string) =>
  value ? new Date(+new Date(value) + 7 * HOUR).toISOString().slice(11, 16) : legacy || undefined;

/** Chuyển đổi bản ghi lịch chụp và các liên kết sang định dạng DTO trả về API. */
export async function scheduleDto(unit: SqlUnit, row: Record<string, any>) {
  const { cls, pkg, crew, costumes, reservations, order } = await loadScheduleDtoRelations(
    unit,
    row,
  );
  const lead = crew.find((entry) => entry.role === 'lead');
  return {
    _id: await unit.external('schedules', row.id, 'schedules'),
    customer: cls ? await classDto(unit, cls) : null,
    package: pkg ? await packageDto(unit, pkg) : null,
    costumes: await Promise.all(costumes.map((item) => costumeDto(unit, item))),
    shootDate: new Date(row.shoot_date + 'T00:00:00+07:00'),
    startTime: clock(row.start_at, row.legacy_start_time),
    endTime: clock(row.end_at, row.legacy_end_time),
    location: row.location || '',
    leadPhotographer: lead ? await staffPerson(unit, lead.user_id) : null,
    supportPhotographers: await Promise.all(
      crew
        .filter((entry) => entry.role === 'support')
        .map((item) => staffPerson(unit, item.user_id)),
    ),
    bookedBy: await staffPerson(unit, row.booked_by),
    status: row.status,
    notes: row.notes || '',
    contractUrl: row.contract_url,
    driveFolderUrl: row.drive_folder_url,
    driveFolderId: row.drive_folder_id,
    conceptTitle: row.concept_title,
    conceptOrder:
      order?.service_type === 'concept'
        ? await unit.external('orders', row.order_id, 'conceptorders')
        : undefined,
    workflowBooking:
      order?.service_type === 'yearbook'
        ? await unit.external('orders', row.order_id, 'bookings')
        : undefined,
    ...(order
      ? {
          [order.service_type === 'concept' ? 'conceptOrder' : 'workflowBooking']:
            await unit.external(
              'orders',
              row.order_id,
              order.service_type === 'concept' ? 'conceptorders' : 'bookings',
            ),
        }
      : {}),
    costumeReservations: await Promise.all(
      reservations.map(async (item) => ({
        costume: await unit.external('costumes', item.costume_id, 'costumes'),
        size: item.size,
        quantity: item.quantity,
        receiveDate: new Date(item.receive_date + 'T00:00:00+07:00'),
        returnDate: new Date(item.return_date + 'T00:00:00+07:00'),
      })),
    ),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Chuyển đổi lịch chụp thành mục hiển thị gọn trên lịch cá nhân của thợ chụp. */
export function photographerCalendarItemDto(
  dto: Awaited<ReturnType<typeof scheduleDto>>,
  role: string,
  _mine?: boolean,
) {
  return {
    _id: dto._id,
    shootDate: dto.shootDate,
    startTime: dto.startTime,
    endTime: dto.endTime,
    location: dto.location,
    status: dto.status,
    notes: dto.notes,
    service: dto.conceptOrder ? 'concept' : 'yearbook',
    title: dto.conceptOrder
      ? dto.conceptTitle || 'Chụp concept'
      : dto.customer?.className || dto.package?.name || 'Chụp kỉ yếu',
    role,
    ...(dto.workflowBooking ? { workflowBooking: dto.workflowBooking } : {}),
    ...(dto.conceptOrder ? { conceptOrder: dto.conceptOrder } : {}),
  };
}
