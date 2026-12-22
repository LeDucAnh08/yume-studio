import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  createProposal,
  dashboard,
  deleteProposal,
  getProposal,
  listProposals,
  proposalAction,
  searchCustomers,
} from './saleProposals.controller';

/** Khai báo các route dashboard Sale và quản lý yêu cầu đặt hộ (role 1, 6, 7). */
export function saleProposalRoutes() {
  const router = Router();
  router.use(sqlProtect, roles(1, 6, 7));
  router.get('/dashboard', roles(1, 7), dashboard);
  router.get('/customers', roles(1, 7), searchCustomers);
  router.get('/', listProposals);
  router.post('/', roles(1, 7), createProposal);
  router.get('/:id', getProposal);
  router.delete('/:id', roles(1, 7), deleteProposal);
  router.post('/:id/:action', proposalAction);
  return router;
}
