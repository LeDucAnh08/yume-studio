import {
  externalAliases,
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
import { checkoutConceptSql } from '../conceptOrders/conceptOrders.service';
import { createRentalSql } from '../rentals/rentals.service';
import { createYearbook } from '../yearbook/yearbook.service';
import { isOperator } from './salePolicy';
import { proposalDto, saleSummary, saleSummaryFingerprint } from './saleProposals.dto';
import {
  countSaleProposals,
  deleteProposalRevisionsByProposalId,
  deleteSaleProposalById,
  findActiveCustomersBySearch,
  findLinkedProposalRevision,
  findSaleDashboardCounts,
  findSaleProposalById,
  findSaleProposalListRows,
  insertOrderEvent,
  insertProposalRevision,
  insertSaleProposal,
  lockActiveCustomerUser,
  lockCostumesByIds,
  lockCustomerForCreate,
  lockProposalRevisionByVersion,
  updateProposalRevision,
  updateSaleProposal,
} from './saleProposals.repository';

const services = ['yearbook', 'concept', 'rental'];

/** Kiểm tra dữ liệu JSON đầu vào của yêu cầu đặt hộ có hợp lệ và dưới 1 MB. */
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

/** Tải proposal theo ID (hỗ trợ lock FOR UPDATE), kiểm tra quyền xem và ẩn bản draft với khách hàng. */
async function loadProposal(unit: SqlUnit, id: string, user: SqlActor, lock = false) {
  const row = await findSaleProposalById(unit, id, lock);
  if (
    !row ||
    (!isOperator(user) &&
      (!user.roles.includes(6) || String(row.client_id) !== user.sqlId || row.status === 'draft'))
  )
    throw new SqlProblem(404, 'Không tìm thấy yêu cầu đặt hộ.');
  return row;
}

/** Đối chiếu summary fingerprint, tạo đơn chính thức (yearbook/concept/rental) cho khách và cập nhật trạng thái confirmed. */
async function placeProposalOrder(unit: SqlUnit, row: any, revision: any, user: SqlActor) {
  const payload = readJson<any>(revision.payload, {});
  if (row.service_type === 'rental') {
    const costumeIds: string[] = [];
    for (const line of payload.lines)
      costumeIds.push(await unit.resolve('costumes', line.costumeId, ['costumes']));
    await lockCostumesByIds(unit, costumeIds);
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
    const client = await lockActiveCustomerUser(unit, row.client_id);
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
  await updateProposalRevision(unit, revision.id, {
    order_id: orderId,
    responded_at: now,
  });
  await updateSaleProposal(unit, row.id, {
    status: 'confirmed',
    updated_at: now,
    updated_by: user.sqlId,
  });
  await insertOrderEvent(unit, {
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

/** Lấy các chỉ số thống kê tổng hợp cho dashboard Sale. */
export async function getSaleDashboard() {
  return readSql(async (unit) => {
    const row = await findSaleDashboardCounts(unit);
    return Object.fromEntries(Object.entries(row!).map(([key, value]) => [key, Number(value)]));
  });
}

/** Tìm kiếm khách hàng đang hoạt động phục vụ chọn khách khi tạo yêu cầu đặt hộ. */
export async function searchSaleCustomers(rawSearch: unknown) {
  const search = text(rawSearch || '', 100, false);
  return readSql(async (unit) => {
    const rows = await findActiveCustomersBySearch(unit, search);
    return Promise.all(
      rows.map(async (row) => ({
        _id: await unit.external('users', row.id, 'users'),
        name: row.name || row.username,
        username: row.username,
      })),
    );
  });
}

/** Liệt kê yêu cầu đặt hộ theo trang và phạm vi quyền của người dùng. */
export async function listSaleProposals(user: SqlActor, page: number) {
  return readSql(async (unit) => {
    const where = isOperator(user) ? '' : "WHERE client_id=? AND status<>'draft'";
    const params = isOperator(user) ? [] : [user.sqlId];
    const count = await countSaleProposals(unit, where, params);
    const rows = await findSaleProposalListRows(unit, where, params, 20, (page - 1) * 20);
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

/** Tạo bản nháp yêu cầu đặt hộ mới cho khách hàng đang hoạt động. */
export async function createSaleProposal(currentActor: SqlActor, body: Record<string, any>) {
  if (!services.includes(body.serviceType)) throw new SqlProblem(400, 'Chọn dịch vụ hợp lệ.');
  const payload = payloadInput(body.payload),
    editorState = body.editorState == null ? null : payloadInput(body.editorState);
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const clientId = await unit.resolve('users', body.clientId, ['users']);
    const client = await lockCustomerForCreate(unit, clientId);
    if (!client || client.role_id !== 6 || !client.is_active)
      throw new SqlProblem(400, 'Chọn tài khoản khách hàng đang hoạt động.');
    const id = await insertSaleProposal(unit, {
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

/** Lấy chi tiết một yêu cầu đặt hộ kèm tóm tắt xem trước và các phiên bản. */
export async function getSaleProposal(user: SqlActor, id: string) {
  return readSql(async (unit) => proposalDto(unit, await loadProposal(unit, id, user), user));
}

/** Xóa vĩnh viễn proposal chưa phát sinh đơn chính thức sau khi kiểm tra expectedVersion. */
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
    const linked = await findLinkedProposalRevision(unit, row.id);
    if (row.status === 'confirmed' || linked)
      throw new SqlProblem(409, 'Yêu cầu đã tạo đơn chính thức, không thể xóa lịch sử đặt hộ.');
    await deleteProposalRevisionsByProposalId(unit, row.id);
    await deleteSaleProposalById(unit, row.id);
  });
}

/** Thực thi action trên proposal (save, send, withdraw, decline, confirm, complete) với kiểm tra version và summaryFingerprint. */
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
    const revision = await lockProposalRevisionByVersion(unit, row.id, row.version);
    if (['confirm', 'complete'].includes(action) && row.status === 'confirmed')
      return proposalDto(unit, row, user);
    if (row.status === 'confirmed') throw new SqlProblem(409, 'Yêu cầu đã tạo đơn chính thức.');
    const now = new Date();
    if (action === 'save') {
      const payload = payloadInput(body.payload),
        editorState = body.editorState == null ? null : payloadInput(body.editorState);
      await updateSaleProposal(unit, row.id, {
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
      await insertProposalRevision(unit, {
        proposal_id: row.id,
        version: row.version,
        payload: json(payload),
        summary: json(summary),
        sent_by: user.sqlId,
        sent_at: now,
      });
      await updateSaleProposal(unit, row.id, {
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
        id: await insertProposalRevision(unit, {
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
      await updateSaleProposal(unit, row.id, {
        status: 'withdrawn',
        version: row.version + 1,
        updated_at: now,
        updated_by: user.sqlId,
      });
    } else {
      if (row.status !== 'sent' || !revision)
        throw new SqlProblem(409, 'Bản yêu cầu không còn chờ xác nhận.');
      if (action === 'decline') {
        await updateProposalRevision(unit, revision.id, {
          responded_at: now,
          response_note: text(body.note, 1000),
        });
        await updateSaleProposal(unit, row.id, {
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
