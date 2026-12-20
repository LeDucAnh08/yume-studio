import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import { roles } from '../../mysql/http';
import { requireClientPortal } from '../../middleware/featureFlags';
import {
  createRental,
  getRental,
  getRentals,
  postRentalAction,
} from './rentals.controller';

export function rentalRoutes() {
  const router = Router();
  router.use(requireClientPortal, sqlProtect, roles(1, 6, 7));
  router.get('/', getRentals);
  router.post('/', roles(6), createRental);
  router.get('/:id', getRental);
  router.post('/:id/actions', postRentalAction);
  return router;
}
