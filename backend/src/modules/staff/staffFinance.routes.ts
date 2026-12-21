import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  getCategories,
  getTransaction,
  getTransactions,
  getTransactionsSummary,
  postCategory,
  postTransaction,
  putCategory,
  putOrDeleteTransaction,
  removeCategory,
} from './staffFinance.controller';

/** Khởi tạo router quản lý danh mục và giao dịch tài chính. */
export function financeRoutes() {
  const categories = Router(),
    transactions = Router();
  categories.use(sqlProtect, roles(1));
  transactions.use(sqlProtect, roles(1));

  categories.get('/', getCategories);
  categories.post('/', postCategory);
  categories.put('/:id', putCategory);
  categories.delete('/:id', removeCategory);

  transactions.get('/summary', getTransactionsSummary);
  transactions.get('/', getTransactions);
  transactions.get('/:id', getTransaction);
  transactions.post('/', postTransaction);
  transactions.put('/:id', putOrDeleteTransaction('put'));
  transactions.delete('/:id', putOrDeleteTransaction('delete'));

  return { categories, transactions };
}
