import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { getShootOrders } from './shootFeed.controller';

/** Khai báo route lấy danh sách đơn chụp toàn studio (/shoot-orders) và cá nhân (/photographer-orders) cho role 1, 3, 7. */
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
