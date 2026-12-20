import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import { roles } from '../../mysql/http';
import { getShootOrders } from './shootFeed.controller';

export function shootFeedRoutes() {
  const router = Router();
  for (const [path, personal] of [
    ['/shoot-orders', false],
    ['/photographer-orders', true],
  ] as const) {
    router.get(path, sqlProtect, roles(1, 3, 7), getShootOrders(personal));
  }
  return router;
}
