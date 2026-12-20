import { entityId, type SqlUnit } from '../../mysql/database';

export async function findYearbookPackageById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM yearbook_packages WHERE id=?', [id]);
}

export async function findActiveConceptById(unit: SqlUnit, id: string) {
  return unit.one('SELECT * FROM concepts WHERE id=? AND active=1', [id]);
}

export async function findActivePhotographerById(unit: SqlUnit, id: string) {
  return unit.one('SELECT name,username FROM users WHERE id=? AND is_active=1 AND role_id=3', [id]);
}

export async function findSaleProposalById(unit: SqlUnit, id: string, lock = false) {
  return unit.one('SELECT * FROM sales_order_proposals WHERE id=?' + (lock ? ' FOR UPDATE' : ''), [
    entityId(id),
  ]);
}

export async function findUserNameById(unit: SqlUnit, userId: string | number) {
  return unit.one('SELECT name,username FROM users WHERE id=?', [userId]);
}

export async function findProposalRevisionsWithSender(unit: SqlUnit, proposalId: string | number) {
  return unit.rows(
    'SELECT r.*,u.name AS sender_name,u.username AS sender_username FROM sales_proposal_revisions r JOIN users u ON u.id=r.sent_by WHERE r.proposal_id=? ORDER BY r.version DESC',
    [proposalId],
  );
}

export async function findOrderSummaryById(unit: SqlUnit, orderId: string | number) {
  return unit.one('SELECT id,service_type FROM orders WHERE id=?', [orderId]);
}

export async function lockCostumesByIds(unit: SqlUnit, costumeIds: string[]) {
  return unit.rows(
    `SELECT id FROM costumes WHERE id IN (${costumeIds.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`,
    costumeIds,
  );
}

export async function lockActiveCustomerUser(unit: SqlUnit, clientId: string | number) {
  return unit.one('SELECT id,role_id,is_active,username,name FROM users WHERE id=? FOR UPDATE', [
    clientId,
  ]);
}

export async function updateProposalRevision(
  unit: SqlUnit,
  revisionId: string | number,
  fields: Record<string, any>,
) {
  await unit.update('sales_proposal_revisions', 'id', String(revisionId), fields);
}

export async function updateSaleProposal(
  unit: SqlUnit,
  proposalId: string | number,
  fields: Record<string, any>,
) {
  await unit.update('sales_order_proposals', 'id', String(proposalId), fields);
}

export async function insertOrderEvent(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('order_events', fields);
}

export async function findSaleDashboardCounts(unit: SqlUnit) {
  return unit.one(`SELECT
      (SELECT COUNT(*) FROM yearbook_orders WHERE intake_status='pending') AS pending,
      ((SELECT COUNT(*) FROM yearbook_orders WHERE lifecycle='awaiting_deposit')+(SELECT COUNT(*) FROM concept_orders WHERE status='awaiting_deposit')+(SELECT COUNT(*) FROM rental_orders WHERE status='awaiting_deposit')) AS awaitingDeposit,
      ((SELECT COUNT(*) FROM schedules WHERE status='confirmed' AND start_at>=UTC_TIMESTAMP(3) AND start_at<DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))+(SELECT COUNT(*) FROM concept_orders WHERE status='confirmed' AND start_at>=UTC_TIMESTAMP(3) AND start_at<DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))) AS upcoming,
      (SELECT COUNT(*) FROM yearbook_orders y WHERE y.lifecycle='confirmed' AND (SELECT COUNT(*) FROM studentYearbook m WHERE m.order_id=y.order_id)<y.members_count) AS missingStudents,
      (SELECT COUNT(*) FROM rental_orders WHERE (status='confirmed' AND requested_receive_date BETWEEN DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR) AND DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)+INTERVAL 7 DAY) OR (status='checked_out' AND requested_return_date<=DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)+INTERVAL 7 DAY)) AS rentalsDue,
      (SELECT COUNT(*) FROM sales_order_proposals WHERE status IN ('draft','sent','declined')) AS proposals`);
}

export async function findActiveCustomersBySearch(unit: SqlUnit, search: string) {
  return unit.rows(
    "SELECT id,username,name,email FROM users WHERE role_id=6 AND is_active=1 AND (?='' OR LOCATE(?,CONCAT(username,' ',COALESCE(name,''),' ',COALESCE(email,'')))>0) ORDER BY name,username LIMIT 30",
    [search, search],
  );
}

export async function countSaleProposals(unit: SqlUnit, where: string, params: unknown[]) {
  return unit.one('SELECT COUNT(*) AS n FROM sales_order_proposals ' + where, params);
}

export async function findSaleProposalListRows(
  unit: SqlUnit,
  where: string,
  params: unknown[],
  limit: number,
  offset: number,
) {
  return unit.rows(
    `SELECT p.id,p.client_id,p.service_type,p.version,p.status,p.updated_at,u.name AS client_name,u.username AS client_username FROM sales_order_proposals p JOIN users u ON u.id=p.client_id ${where} ORDER BY p.updated_at DESC,p.id DESC LIMIT ${limit} OFFSET ${offset}`,
    params,
  );
}

export async function lockCustomerForCreate(unit: SqlUnit, clientId: string) {
  return unit.one('SELECT role_id,is_active FROM users WHERE id=? FOR UPDATE', [clientId]);
}

export async function insertSaleProposal(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('sales_order_proposals', fields);
}

export async function findLinkedProposalRevision(unit: SqlUnit, proposalId: string | number) {
  return unit.one(
    'SELECT id FROM sales_proposal_revisions WHERE proposal_id=? AND order_id IS NOT NULL LIMIT 1 FOR UPDATE',
    [proposalId],
  );
}

export async function deleteProposalRevisionsByProposalId(
  unit: SqlUnit,
  proposalId: string | number,
) {
  await unit.execute('DELETE FROM sales_proposal_revisions WHERE proposal_id=?', [proposalId]);
}

export async function deleteSaleProposalById(unit: SqlUnit, proposalId: string | number) {
  await unit.execute('DELETE FROM sales_order_proposals WHERE id=?', [proposalId]);
}

export async function lockProposalRevisionByVersion(
  unit: SqlUnit,
  proposalId: string | number,
  version: number,
) {
  return unit.one(
    'SELECT * FROM sales_proposal_revisions WHERE proposal_id=? AND version=? FOR UPDATE',
    [proposalId, version],
  );
}

export async function insertProposalRevision(unit: SqlUnit, fields: Record<string, any>) {
  return unit.insert('sales_proposal_revisions', fields);
}
