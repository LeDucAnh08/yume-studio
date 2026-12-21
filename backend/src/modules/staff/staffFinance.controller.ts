import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  createCategory,
  createTransaction,
  deleteCategory,
  getTransactionById,
  getTransactionSummary,
  listCategories,
  listTransactions,
  mutateTransaction,
  updateCategory,
} from './staffFinance.service';

/** Xử lý yêu cầu lấy danh sách danh mục thu chi. */
export const getCategories = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCategories(req.query.type));
});

/** Xử lý yêu cầu tạo mới danh mục thu chi. */
export const postCategory = handle(async (req: SqlRequest, res: Response) => {
  const result = await createCategory(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo danh mục thành công', result);
});

/** Xử lý yêu cầu cập nhật danh mục thu chi. */
export const putCategory = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateCategory(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

/** Xử lý yêu cầu xóa danh mục thu chi. */
export const removeCategory = handle(async (req: SqlRequest, res: Response) => {
  await deleteCategory(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa danh mục');
});

/** Xử lý yêu cầu lấy báo cáo tổng hợp thu chi theo từng lớp. */
export const getTransactionsSummary = handle(async (req: SqlRequest, res: Response) => {
  const rows = await getTransactionSummary(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', rows);
});

/** Xử lý yêu cầu lấy danh sách giao dịch tài chính có phân trang và bộ lọc. */
export const getTransactions = handle(async (req: SqlRequest, res: Response) => {
  const result = await listTransactions(req);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Xử lý yêu cầu lấy chi tiết một giao dịch tài chính. */
export const getTransaction = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getTransactionById(req.params.id));
});

/** Xử lý yêu cầu tạo mới giao dịch tài chính. */
export const postTransaction = handle(async (req: SqlRequest, res: Response) => {
  const result = await createTransaction(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo giao dịch thành công', result);
});

/** Tạo Express handler cập nhật (PUT) hoặc xóa (DELETE) giao dịch tài chính theo HTTP method. */
export const putOrDeleteTransaction = (method: 'put' | 'delete') =>
  handle(async (req: SqlRequest, res: Response) => {
    const result = await mutateTransaction(actor(req), method, req.params.id, req.body);
    sendResponse(
      res,
      200,
      true,
      method === 'delete' ? 'Đã xóa giao dịch' : 'Cập nhật thành công',
      result,
    );
  });
