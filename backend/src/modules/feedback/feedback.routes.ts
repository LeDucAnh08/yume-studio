import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { getFeedbacks, patchFeedbackRead, removeFeedback } from './feedback.controller';

/** Khởi tạo router Express quản lý đánh giá (GET, PATCH read, DELETE) dành riêng cho admin (role 1). */
export function feedbackRoutes() {
  const router = Router();
  router.use(sqlProtect, roles(1));
  router.get('/', getFeedbacks);
  router.patch('/:id/read', patchFeedbackRead);
  router.delete('/:id', removeFeedback);
  return router;
}
