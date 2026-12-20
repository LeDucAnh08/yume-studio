import {
  entityId,
  externalAliases,
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
import { text } from '../catalog/catalog';
import { isOperator } from './salePolicy';
import { saleSummary, saleSummaryFingerprint } from './saleSummary';
import { createYearbook } from '../yearbook/yearbook.service';
import { checkoutConceptSql } from '../conceptOrders/conceptOrders.service';
import { createRentalSql } from '../rentals/rentals.service';

const services = ['yearbook', 'concept', 'rental'];

function payloadInput(value: any) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    JSON.stringify(value).length > 1000000
  )
    throw new SqlProblem(400, 'Thông tin yêu cầu không hợp lệ hoặc vượt quá 1 MB.');
  return value;
}

async function loadProposal(unit: SqlUnit, id: string, user: SqlActor, lock = false) {
  const row = await unit.one(
    'SELECT * FROM sales_order_proposals WHERE id=?' + (lock ? ' FOR UPDATE' : ''),
    [entityId(id)],
  );
  if (
    !row ||
    (!isOperator(user) &&
      (!user.roles.includes(6) || String(row.client_id) !== user.sqlId || row.status === 'draft'))
  )
    throw new SqlProblem(404, 'Không tìm thấy yêu cầu đặt hộ.');
  return row;
}

async function proposalDto(unit: SqlUnit, row: any, user: SqlActor) {
  const client = await unit.one('SELECT name,username FROM users WHERE id=?', [row.client_id]);
  const revisions = await unit.rows(
    'SELECT r.*,u.name AS sender_name,u.username AS sender_username FROM sales_proposal_revisions r JOIN users u ON u.id=r.sent_by WHERE r.proposal_id=? ORDER BY r.version DESC',
    [row.id],
  );
  const current = revisions.find((r) => r.version === row.version);
  let previewSummary = current ? readJson<Record<string, any>>(current.summary, {}) : undefined;
  let previewError: string | undefined;
  if (isOperator(user) && !current && row.status !== 'confirmed') {
    try {
      previewSummary = await saleSummary(unit, row.service_type, readJson(row.payload, {}));
    } catch (error) {
      if (!(error instanceof SqlProblem)) throw error;
      previewError = error.message;
    }
  }
  const order = current?.order_id
    ? await unit.one('SELECT id,service_type FROM orders WHERE id=?', [current.order_id])
    : null;
  const orderId = order
    ? await unit.external(
        'orders',
        order.id,
        row.service_type === 'yearbook'
          ? 'bookings'
          : row.service_type === 'concept'
            ? 'conceptorders'
            : 'rentalorders',
      )
    : null;
  return {
    _id: String(row.id),
    serviceType: row.service_type,
    clientId: await unit.external('users', row.client_id, 'users'),
    clientName: client?.name || client?.username || '',
    version: row.version,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(isOperator(user)
      ? {
          payload: readJson(row.payload, {}),
          editorState: readJson(row.editor_state, null),
          previewSummary,
          previewError,
          previewFingerprint: previewSummary ? saleSummaryFingerprint(previewSummary) : null,
        }
      : {}),
    revisions: revisions.map((r) => ({
      version: r.version,
      payload: readJson(r.payload, {}),
      summary: readJson(r.summary, {}),
      sentBy: r.sender_name || r.sender_username,
      sentAt: r.sent_at,
      respondedAt: r.responded_at,
      responseNote: r.response_note,
    })),
    orderPath: orderId
      ? row.service_type === 'yearbook'
        ? `/account/bookings/${orderId}`
        : row.service_type === 'concept'
          ? `/account/concept-orders/${orderId}?payment=deposit`
          : `/account/rentals/${orderId}?payment=deposit`
      : null,
  };
}

async function placeProposalOrder(unit: SqlUnit, row: any, revision: any, user: SqlActor) {
  const payload = readJson<any>(revision.payload, {});
  if (row.service_type === 'rental') {
    const costumeIds: string[] = [];
    for (const line of payload.lines)
      costumeIds.push(await unit.resolve('costumes', line.costumeId, ['costumes']));
    await unit.rows(
      `SELECT id FROM costumes WHERE id IN (${costumeIds.map(() => '?').join(',')}) ORDER BY id FOR UPDATE`,
      costumeIds,
    );
  }
  if (
    saleSummaryFingerprint(await saleSummary(unit, row.service_type, payload)) !==
    saleSummaryFingerprint(readJson(revision.summary, {}))
  )
    throw new SqlProblem(
      409,
      'Giá hoặc điều khoản đã thay đổi. Vui lòng chỉnh sửa và kiểm tra lại yêu cầu.',
    );
  let owner = user;
  if (isOperator(user)) {
    const client = await unit.one(
      'SELECT id,role_id,is_active,username,name FROM users WHERE id=? FOR UPDATE',
      [row.client_id],
    );
    if (!client || client.role_id !== 6 || !client.is_active)
      throw new SqlProblem(409, 'Tài khoản khách hàng không còn hoạt động.');
    owner = {
      _id: await unit.external('users', client.id, 'users'),
      sqlId: String(client.id),
      username: client.username,
      name: client.name || client.username,
      roles: [6],
      isActive: true,
    };
  }
  const key = `sale-proposal-${row.id}-${row.version}`;
  let orderId: string;
  if (row.service_type === 'yearbook')
    orderId = await unit.resolve(
      'orders',
      (await createYearbook(unit, owner, payload, key, user)).id,
      ['bookings'],
    );
  else {
    const created =
      row.service_type === 'concept'
        ? await checkoutConceptSql(owner, payload, key, unit, user)
        : await createRentalSql(owner, payload, key, unit, user);
    orderId = await unit.resolve(
      'orders',
      created.data._id,
      row.service_type === 'concept' ? ['conceptorders'] : ['rentalorders'],
    );
  }
  const now = new Date();
  await unit.update('sales_proposal_revisions', 'id', revision.id, {
    order_id: orderId,
    responded_at: now,
  });
  await unit.update('sales_order_proposals', 'id', row.id, {
    status: 'confirmed',
    updated_at: now,
    updated_by: user.sqlId,
  });
  await unit.insert('order_events', {
    order_id: orderId,
    source: row.service_type === 'yearbook' ? 'workflow' : row.service_type,
    action: isOperator(user) ? 'sale-proposal.complete' : 'sale-proposal.confirm',
    message: isOperator(user)
      ? `${user.name || user.username} tạo đơn đặt hộ cho ${owner.name || owner.username}; yêu cầu ${row.id}, phiên bản ${row.version}.`
      : `Khách xác nhận yêu cầu đặt hộ ${row.id}, phiên bản ${row.version}. Người soạn: ${await unit.external('users', revision.sent_by, 'users')}.`,
    actor_id: user.sqlId,
    audience: 'client',
    occurred_at: now,
  });
}

export async function getSaleDashboard() {
  return readSql(async (unit) => {
    const row = await unit.one(`SELECT
      (SELECT COUNT(*) FROM yearbook_orders WHERE intake_status='pending') AS pending,
      ((SELECT COUNT(*) FROM yearbook_orders WHERE lifecycle='awaiting_deposit')+(SELECT COUNT(*) FROM concept_orders WHERE status='awaiting_deposit')+(SELECT COUNT(*) FROM rental_orders WHERE status='awaiting_deposit')) AS awaitingDeposit,
      ((SELECT COUNT(*) FROM schedules WHERE status='confirmed' AND start_at>=UTC_TIMESTAMP(3) AND start_at<DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))+(SELECT COUNT(*) FROM concept_orders WHERE status='confirmed' AND start_at>=UTC_TIMESTAMP(3) AND start_at<DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY))) AS upcoming,
      (SELECT COUNT(*) FROM yearbook_orders y WHERE y.lifecycle='confirmed' AND (SELECT COUNT(*) FROM studentYearbook m WHERE m.order_id=y.order_id)<y.members_count) AS missingStudents,
      (SELECT COUNT(*) FROM rental_orders WHERE (status='confirmed' AND requested_receive_date BETWEEN DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR) AND DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)+INTERVAL 7 DAY) OR (status='checked_out' AND requested_return_date<=DATE(UTC_TIMESTAMP()+INTERVAL 7 HOUR)+INTERVAL 7 DAY)) AS rentalsDue,
      (SELECT COUNT(*) FROM sales_order_proposals WHERE status IN ('draft','sent','declined')) AS proposals`);
    return Object.fromEntries(Object.entries(row!).map(([key, value]) => [key, Number(value)]));
  });
}

export async function searchSaleCustomers(rawSearch: unknown) {
  const search = text(rawSearch || '', 100, false);
  return readSql(async (unit) => {
    const rows = await unit.rows(
      "SELECT id,username,name,email FROM users WHERE role_id=6 AND is_active=1 AND (?='' OR LOCATE(?,CONCAT(username,' ',COALESCE(name,''),' ',COALESCE(email,'')))>0) ORDER BY name,username LIMIT 30",
      [search, search],
    );
    return Promise.all(
      rows.map(async (row) => ({
        _id: await unit.external('users', row.id, 'users'),
        name: row.name || row.username,
        username: row.username,
      })),
    );
  });
}

export async function listSaleProposals(user: SqlActor, page: number) {
  return readSql(async (unit) => {
    const where = isOperator(user) ? '' : "WHERE client_id=? AND status<>'draft'";
    const params = isOperator(user) ? [] : [user.sqlId];
    const count = await unit.one(
      'SELECT COUNT(*) AS n FROM sales_order_proposals ' + where,
      params,
    );
    const rows = await unit.rows(
      `SELECT p.id,p.client_id,p.service_type,p.version,p.status,p.updated_at,u.name AS client_name,u.username AS client_username FROM sales_order_proposals p JOIN users u ON u.id=p.client_id ${where} ORDER BY p.updated_at DESC,p.id DESC LIMIT 20 OFFSET ${(page - 1) * 20}`,
      params,
    );
    const clients = await externalAliases(
      unit,
      'users',
      rows.map((row) => String(row.client_id)),
      'users',
    );
    return {
      data: rows.map((row) => ({
        _id: String(row.id),
        clientId: clients.get(String(row.client_id)),
        clientName: row.client_name || row.client_username,
        serviceType: row.service_type,
        version: row.version,
        status: row.status,
        updatedAt: row.updated_at,
        orderPath: null,
        revisions: [],
      })),
      total: Number(count!.n),
    };
  });
}

export async function createSaleProposal(currentActor: SqlActor, body: Record<string, any>) {
  if (!services.includes(body.serviceType)) throw new SqlProblem(400, 'Chọn dịch vụ hợp lệ.');
  const payload = payloadInput(body.payload),
    editorState = body.editorState == null ? null : payloadInput(body.editorState);
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const clientId = await unit.resolve('users', body.clientId, ['users']);
    const client = await unit.one('SELECT role_id,is_active FROM users WHERE id=? FOR UPDATE', [
      clientId,
    ]);
    if (!client || client.role_id !== 6 || !client.is_active)
      throw new SqlProblem(400, 'Chọn tài khoản khách hàng đang hoạt động.');
    const id = await unit.insert('sales_order_proposals', {
      client_id: clientId,
      service_type: body.serviceType,
      payload: json(payload),
      editor_state: json(editorState),
      created_by: user.sqlId,
      updated_by: user.sqlId,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return proposalDto(unit, await loadProposal(unit, id, user), user);
  });
}

export async function getSaleProposal(user: SqlActor, id: string) {
  return readSql(async (unit) => proposalDto(unit, await loadProposal(unit, id, user), user));
}

export async function deleteSaleProposal(
  currentActor: SqlActor,
  id: string,
  expectedVersion: unknown,
) {
  await transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await loadProposal(unit, id, user, true);
    if (row.version !== expectedVersion)
      throw new SqlProblem(409, 'Yêu cầu đã thay đổi. Vui lòng tải lại phiên bản mới.');
    const linked = await unit.one(
      'SELECT id FROM sales_proposal_revisions WHERE proposal_id=? AND order_id IS NOT NULL LIMIT 1 FOR UPDATE',
      [row.id],
    );
    if (row.status === 'confirmed' || linked)
      throw new SqlProblem(409, 'Yêu cầu đã tạo đơn chính thức, không thể xóa lịch sử đặt hộ.');
    await unit.execute('DELETE FROM sales_proposal_revisions WHERE proposal_id=?', [row.id]);
    await unit.execute('DELETE FROM sales_order_proposals WHERE id=?', [row.id]);
  });
}

export async function executeSaleProposalAction(
  currentActor: SqlActor,
  id: string,
  action: string,
  body: Record<string, any>,
) {
  if (!['save', 'send', 'withdraw', 'decline', 'confirm', 'complete'].includes(action))
    throw new SqlProblem(404, 'Thao tác không hợp lệ.');
  const pending =
    action === 'complete' ? await readSql((unit) => loadProposal(unit, id, currentActor)) : null;
  return transaction(async (unit) => {
    const user = await lockActor(
      unit,
      currentActor,
      ['confirm', 'decline'].includes(action) ? [6] : [1, 7],
      pending ? [String(pending.client_id)] : [],
    );
    const row = await loadProposal(unit, id, user, true);
    if (pending && String(row.client_id) !== String(pending.client_id))
      throw new SqlProblem(409, 'Khách hàng của yêu cầu đã thay đổi. Vui lòng tải lại.');
    if (row.version !== body.expectedVersion)
      throw new SqlProblem(409, 'Yêu cầu đã thay đổi. Vui lòng tải lại phiên bản mới.');
    const revision = await unit.one(
      'SELECT * FROM sales_proposal_revisions WHERE proposal_id=? AND version=? FOR UPDATE',
      [row.id, row.version],
    );
    if (['confirm', 'complete'].includes(action) && row.status === 'confirmed')
      return proposalDto(unit, row, user);
    if (row.status === 'confirmed') throw new SqlProblem(409, 'Yêu cầu đã tạo đơn chính thức.');
    const now = new Date();
    if (action === 'save') {
      const payload = payloadInput(body.payload),
        editorState = body.editorState == null ? null : payloadInput(body.editorState);
      await unit.update('sales_order_proposals', 'id', row.id, {
        payload: json(payload),
        editor_state: json(editorState),
        version: row.version + 1,
        status: 'draft',
        updated_by: user.sqlId,
        updated_at: now,
      });
    } else if (action === 'send') {
      if (row.status !== 'draft')
        throw new SqlProblem(409, 'Chỉ gửi bản nháp; muốn gửi lại hãy lưu phiên bản mới.');
      const payload = readJson<any>(row.payload, {}),
        summary = await saleSummary(unit, row.service_type, payload);
      await unit.insert('sales_proposal_revisions', {
        proposal_id: row.id,
        version: row.version,
        payload: json(payload),
        summary: json(summary),
        sent_by: user.sqlId,
        sent_at: now,
      });
      await unit.update('sales_order_proposals', 'id', row.id, {
        status: 'sent',
        updated_at: now,
        updated_by: user.sqlId,
      });
    } else if (action === 'complete') {
      if (!['draft', 'sent', 'declined'].includes(row.status))
        throw new SqlProblem(409, 'Chỉnh sửa và lưu nháp trước khi tạo đơn.');
      if (body.accepted !== true)
        throw new SqlProblem(
          400,
          'Kiểm tra thông tin, giá và điều khoản trước khi tạo đơn đặt hộ.',
        );
      const payload = readJson<any>(row.payload, {});
      const summary = revision
        ? readJson<Record<string, any>>(revision.summary, {})
        : await saleSummary(unit, row.service_type, payload);
      if (body.summaryFingerprint !== saleSummaryFingerprint(summary))
        throw new SqlProblem(
          409,
          'Thông tin giá hoặc điều khoản đã thay đổi. Tải lại yêu cầu và kiểm tra trước khi tạo đơn.',
        );
      const snapshot = revision || {
        id: await unit.insert('sales_proposal_revisions', {
          proposal_id: row.id,
          version: row.version,
          payload: json(payload),
          summary: json(summary),
          sent_by: user.sqlId,
          sent_at: now,
        }),
        payload: json(payload),
        summary: json(summary),
        sent_by: user.sqlId,
      };
      await placeProposalOrder(unit, row, snapshot, user);
    } else if (action === 'withdraw') {
      await unit.update('sales_order_proposals', 'id', row.id, {
        status: 'withdrawn',
        version: row.version + 1,
        updated_at: now,
        updated_by: user.sqlId,
      });
    } else {
      if (row.status !== 'sent' || !revision)
        throw new SqlProblem(409, 'Bản yêu cầu không còn chờ xác nhận.');
      if (action === 'decline') {
        await unit.update('sales_proposal_revisions', 'id', revision.id, {
          responded_at: now,
          response_note: text(body.note, 1000),
        });
        await unit.update('sales_order_proposals', 'id', row.id, {
          status: 'declined',
          updated_at: now,
        });
      } else {
        if (body.accepted !== true)
          throw new SqlProblem(400, 'Vui lòng đồng ý nội dung, giá và điều khoản trước khi đặt.');
        await placeProposalOrder(unit, row, revision, user);
      }
    }
    return proposalDto(unit, await loadProposal(unit, row.id, user), user);
  }, ['confirm', 'complete'].includes(action));
}
