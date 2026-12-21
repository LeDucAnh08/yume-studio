import { externalAliases, readSql, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { shootOrderDto } from './shootFeed.dto';
import {
  conceptShootStageSql,
  findAssignedOrderCrew,
  findShootOrderRows,
  shootStageSql,
} from './shootFeed.repository';

export { conceptShootStageSql, shootStageSql };

const stages = [
  'pending',
  'awaiting_confirmation',
  'confirmed',
  'active',
  'editing',
  'delivered',
  'completed',
  'cancelled',
  'rejected',
];

/** Tổng hợp dữ liệu đơn chụp kỷ yếu và concept kèm ekip và quyền xem thanh toán. */
export async function shootRows(
  unit: SqlUnit,
  user: SqlActor,
  service = '',
  personal = false,
  stage = '',
  page = 1,
  limit = 20,
  range?: { start: Date; end: Date },
) {
  if (!['', 'concept', 'yearbook'].includes(service) || (stage && !stages.includes(stage)))
    throw new SqlProblem(400, 'Bộ lọc đơn chụp không hợp lệ.');
  const staffScope = !personal && user.roles.some((role) => role === 1 || role === 7);
  const { total, rows } = await findShootOrderRows(
    unit,
    user.sqlId,
    staffScope,
    service,
    stage,
    page,
    limit,
    range,
  );
  const people = await findAssignedOrderCrew(
    unit,
    rows.map((row) => row.id),
  );
  const orderIds = await externalAliases(
    unit,
    'orders',
    rows.map((row) => String(row.id)),
  );
  const userIds = await externalAliases(
    unit,
    'users',
    people.map((row) => String(row.id)),
    'users',
  );
  const includePaymentDetails = !personal && user.roles.some((role) => role === 1 || role === 7);
  const data = [];
  for (const row of rows) {
    data.push(
      await shootOrderDto(
        row,
        orderIds.get(String(row.id))!,
        people,
        userIds,
        includePaymentDetails,
      ),
    );
  }
  return { data, pagination: { page, limit, total } };
}

/** Kiểm tra quyền xem đơn chụp cá nhân và trả về danh sách đơn chụp phân trang. */
export async function listShootOrders(
  user: SqlActor,
  personal: boolean,
  service: string,
  stage: string,
  page: number,
  limit: number,
) {
  if (personal && !user.roles.includes(3))
    throw new SqlProblem(403, 'Chỉ thợ chụp xem đơn cá nhân.');
  return readSql((unit) => shootRows(unit, user, service, personal, stage, page, limit));
}
