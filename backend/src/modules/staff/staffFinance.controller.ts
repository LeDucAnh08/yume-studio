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

export const getCategories = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCategories(req.query.type));
});

export const postCategory = handle(async (req: SqlRequest, res: Response) => {
  const result = await createCategory(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo danh mục thành công', result);
});

export const putCategory = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateCategory(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

export const removeCategory = handle(async (req: SqlRequest, res: Response) => {
  await deleteCategory(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa danh mục');
});

export const getTransactionsSummary = handle(async (req: SqlRequest, res: Response) => {
  const rows = await getTransactionSummary(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', rows);
});

export const getTransactions = handle(async (req: SqlRequest, res: Response) => {
  const result = await listTransactions(req);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const getTransaction = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getTransactionById(req.params.id));
});

export const postTransaction = handle(async (req: SqlRequest, res: Response) => {
  const result = await createTransaction(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo giao dịch thành công', result);
});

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
