import { json as jsonBody, raw, Router } from 'express';
import { roles } from '../../mysql/http';
import { sqlProtect } from '../auth/auth.service';
import { paymentSimulationEnabled } from './payments.dto';
import { sendResponse } from '../../utils/response';
import {
  getSePayReceipts,
  handleSePayWebhook,
  resolveRentalReceipt,
  simulateSePay,
} from './sepay.controller';

/** Khởi tạo router định tuyến các API giả lập, webhook và đối soát biên lai SePay. */
export function paymentRoutes() {
  const router = Router();
  router.post(
    '/sepay/sandbox/simulate',
    (_req, res, next) => {
      if (!paymentSimulationEnabled()) {
        sendResponse(res, 404, false, 'Không có chức năng này.');
        return;
      }
      next();
    },
    sqlProtect,
    roles(1, 6),
    jsonBody({ limit: '2kb' }),
    simulateSePay,
  );
  router.post(
    '/sepay/webhook',
    raw({ type: 'application/json', limit: '32kb' }),
    handleSePayWebhook,
  );
  router.get('/sepay/receipts', sqlProtect, roles(1), getSePayReceipts);
  router.post(
    '/sepay/receipts/:id/resolve-rental',
    jsonBody({ limit: '4kb' }),
    sqlProtect,
    roles(1),
    resolveRentalReceipt,
  );
  return router;
}
