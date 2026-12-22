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

/** Lấy số liệu tổng quan công việc cho dashboard Sale. */
export const dashboard = handle(async (_req: SqlRequest, res: Response) => {
  const data = await getSaleDashboard();
  sendResponse(res, 200, true, 'OK', data);
});

/** Tìm kiếm tài khoản khách hàng đang hoạt động theo từ khóa. */
export const searchCustomers = handle(async (req: SqlRequest, res: Response) => {
  const result = await searchSaleCustomers(req.query.search);
  sendResponse(res, 200, true, 'OK', result);
});

/** Lấy danh sách yêu cầu đặt hộ có phân trang theo vai trò người gọi. */
export const listProposals = handle(async (req: SqlRequest, res: Response) => {
  const page = integer(req.query.page ?? 1, 'Trang', 1, 100000);
  const result = await listSaleProposals(actor(req), page);
  sendResponse(res, 200, true, 'OK', result.data, { page, limit: 20, total: result.total });
});

/** Tạo bản nháp yêu cầu đặt hộ cho khách hàng. */
export const createProposal = handle(async (req: SqlRequest, res: Response) => {
  const result = await createSaleProposal(actor(req), req.body);
  sendResponse(res, 201, true, 'Đã lưu nháp yêu cầu; chưa đặt dịch vụ.', result);
});

/** Lấy thông tin chi tiết một yêu cầu đặt hộ theo mã. */
export const getProposal = handle(async (req: SqlRequest, res: Response) => {
  const result = await getSaleProposal(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

/** Xóa vĩnh viễn yêu cầu đặt hộ chưa tạo đơn chính thức. */
export const deleteProposal = handle(async (req: SqlRequest, res: Response) => {
  await deleteSaleProposal(actor(req), req.params.id, req.body.expectedVersion);
  sendResponse(res, 200, true, 'Đã xóa yêu cầu đặt hộ.');
});

/** Thực thi các hành động xử lý trên yêu cầu đặt hộ (lưu, gửi, xác nhận, hoàn tất, rút, từ chối). */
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
