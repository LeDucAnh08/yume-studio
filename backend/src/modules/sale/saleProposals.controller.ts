import type { Response } from 'express';
import { integer } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  createSaleProposal,
  deleteSaleProposal,
  executeSaleProposalAction,
  getSaleDashboard,
  getSaleProposal,
  listSaleProposals,
  searchSaleCustomers,
} from './saleProposals.service';

export const dashboard = handle(async (_req: SqlRequest, res: Response) => {
  const data = await getSaleDashboard();
  sendResponse(res, 200, true, 'OK', data);
});

export const searchCustomers = handle(async (req: SqlRequest, res: Response) => {
  const result = await searchSaleCustomers(req.query.search);
  sendResponse(res, 200, true, 'OK', result);
});

export const listProposals = handle(async (req: SqlRequest, res: Response) => {
  const page = integer(req.query.page ?? 1, 'Trang', 1, 100000);
  const result = await listSaleProposals(actor(req), page);
  sendResponse(res, 200, true, 'OK', result.data, { page, limit: 20, total: result.total });
});

export const createProposal = handle(async (req: SqlRequest, res: Response) => {
  const result = await createSaleProposal(actor(req), req.body);
  sendResponse(res, 201, true, 'Đã lưu nháp yêu cầu; chưa đặt dịch vụ.', result);
});

export const getProposal = handle(async (req: SqlRequest, res: Response) => {
  const result = await getSaleProposal(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

export const deleteProposal = handle(async (req: SqlRequest, res: Response) => {
  await deleteSaleProposal(actor(req), req.params.id, req.body.expectedVersion);
  sendResponse(res, 200, true, 'Đã xóa yêu cầu đặt hộ.');
});

export const proposalAction = handle(async (req: SqlRequest, res: Response) => {
  const action = req.params.action;
  const result = await executeSaleProposalAction(actor(req), req.params.id, action, req.body);
  sendResponse(
    res,
    200,
    true,
    action === 'complete'
      ? 'Đã tạo đơn đặt hộ.'
      : action === 'confirm'
        ? 'Đã tạo đơn sau khi khách xác nhận.'
        : 'Đã cập nhật yêu cầu.',
    result,
  );
});
