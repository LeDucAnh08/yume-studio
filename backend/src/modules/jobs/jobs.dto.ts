import type { SqlUnit } from '../../mysql/database';
import { findOrderServiceType } from './jobs.repository';

export async function operationDto(unit: SqlUnit, row: Record<string, any>) {
  const order = await findOrderServiceType(unit, row.order_id);
  return {
    id: await unit.external('background_operations', row.id, 'backgroundoperations'),
    service: order!.service_type,
    orderId: await unit.external(
      'orders',
      row.order_id,
      order!.service_type === 'yearbook' ? 'bookings' : 'conceptorders',
    ),
    status: row.status,
    message: row.message || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function jobsHealthDto(
  mode: string,
  workerSeenAt: Date | null,
  queues: { name: string; counts: Record<string, number> }[],
) {
  return {
    mode,
    workerSeenAt,
    queues,
  };
}
