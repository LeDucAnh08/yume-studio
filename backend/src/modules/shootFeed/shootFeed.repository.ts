import type { SqlUnit } from '../../mysql/database';
import { yearbookStageSql } from '../yearbook/yearbook.dto';

export const conceptShootStageSql = `CASE WHEN c.status IN ('cancelled','expired') THEN 'cancelled' WHEN c.status='completed' THEN 'completed' WHEN c.status='shot' THEN 'editing' WHEN c.status='confirmed' THEN CASE WHEN UTC_TIMESTAMP(3)<c.start_at THEN 'confirmed' WHEN UTC_TIMESTAMP(3)<c.end_at THEN 'active' ELSE 'editing' END ELSE 'awaiting_confirmation' END`;
export const shootStageSql = `CASE WHEN o.service_type='yearbook' THEN ${yearbookStageSql()} ELSE ${conceptShootStageSql} END`;

/** Truy vấn danh sách đơn chụp kỷ yếu và concept kèm trạng thái tiến độ và thanh toán. */
export async function findShootOrderRows(
  unit: SqlUnit,
  userId: string,
  staffScope: boolean,
  service: string,
  stage: string,
  page: number,
  limit: number,
  range?: { start: Date; end: Date },
) {
  const where = ["o.service_type IN ('yearbook','concept')"],
    values: unknown[] = [];
  if (service) {
    where.push('o.service_type=?');
    values.push(service);
  }
  if (!staffScope) {
    where.push(
      "EXISTS(SELECT 1 FROM order_crew crew WHERE crew.order_id=o.id AND crew.user_id=? AND crew.phase IN ('assigned','resource'))",
    );
    values.push(userId);
  }
  if (stage) {
    where.push('(' + shootStageSql + ')=?');
    values.push(stage);
  }
  const completed =
    "(SELECT MAX(e.occurred_at) FROM order_events e WHERE e.order_id=o.id AND ((o.service_type='yearbook' AND e.action='workflow.completed') OR (o.service_type='concept' AND e.action='album.accept')))";
  if (range) {
    where.push(
      `((COALESCE(c.start_at, s.start_at, y.requested_start_at)>=? AND COALESCE(c.start_at,s.start_at,y.requested_start_at)<?) OR (${completed}>=? AND ${completed}<?))`,
    );
    values.push(range.start, range.end, range.start, range.end);
  }
  const from = `FROM orders o LEFT JOIN yearbook_orders y ON y.order_id=o.id LEFT JOIN concept_orders c ON c.order_id=o.id LEFT JOIN schedules s ON s.order_id=o.id LEFT JOIN albums a ON a.order_id=o.id LEFT JOIN quotes q ON q.order_id=o.id AND q.is_current=1 WHERE ${where.join(' AND ')}`;
  const total = Number((await unit.one('SELECT COUNT(*) AS count ' + from, values))!.count);
  const rows = await unit.rows(
    `SELECT o.id,o.service_type,o.version,o.contact_name,o.phone,o.updated_at,o.created_at,y.class_name,y.school,y.package_snapshot,y.intake_status,y.lifecycle,y.progress_status,y.package_reservation_status,y.package_reservation_expires_at,c.status AS concept_status,c.snapshot,c.refund_due,c.start_at AS concept_start,c.end_at AS concept_end,COALESCE(c.start_at,s.start_at,y.requested_start_at) AS shoot_date,s.start_at,s.end_at,s.status AS schedule_status,s.location,s.legacy_start_time,s.legacy_end_time,q.delivery_terms,a.status AS album_status,y.accepted_at,${completed} AS completed_at,${shootStageSql} AS stage,
    CASE WHEN y.package_reservation_status='expired' THEN 0 ELSE COALESCE((SELECT CASE WHEN change_row.status='applied' THEN change_row.final_payable ELSE NULL END FROM order_changes change_row WHERE change_row.order_id=o.id AND change_row.is_current=1 LIMIT 1),(SELECT SUM(l.quantity*l.unit_price) FROM quote_lines l WHERE l.quote_id=q.id),0) END AS payable,
    (SELECT crew.role FROM order_crew crew WHERE crew.order_id=o.id AND crew.user_id=? AND crew.phase='assigned' ORDER BY crew.id LIMIT 1) AS own_role,
    EXISTS(SELECT 1 FROM payments pm WHERE pm.order_id=o.id AND pm.source='manual' AND pm.method IN ('cash','other') AND pm.kind IN ('deposit','balance')) AS has_manual_cash,
    COALESCE((SELECT SUM(CASE WHEN p.kind='refund' THEN -p.amount ELSE p.amount END) FROM payments p WHERE p.order_id=o.id),0) AS net_received
    ${from} ORDER BY o.updated_at DESC,o.service_type,o.id DESC${range ? '' : ' LIMIT ? OFFSET ?'}`,
    [userId, ...values, ...(range ? [] : [limit, (page - 1) * limit])],
  );
  return { total, rows };
}

/** Lấy danh sách nhân sự được phân công cho các đơn chụp. */
export async function findAssignedOrderCrew(unit: SqlUnit, orderIds: string[]) {
  if (!orderIds.length) return [];
  return unit.rows(
    `SELECT c.order_id,c.role,c.phase,u.id,u.name,u.username FROM order_crew c JOIN users u ON u.id=c.user_id WHERE c.order_id IN (${orderIds.map(() => '?').join(',')}) AND c.phase='assigned' ORDER BY c.id`,
    orderIds,
  );
}
