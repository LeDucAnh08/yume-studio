import { Router } from 'express';
import { sqlProtect } from '../accounts/accounts.service';
import { roles } from '../../mysql/http';
import {
  getFeedbacks,
  patchFeedbackRead,
  removeFeedback,
} from './feedback.controller';

export function feedbackRoutes() {
  const router = Router();
  router.use(sqlProtect, roles(1));
  router.get('/', getFeedbacks);
  router.patch('/:id/read', patchFeedbackRead);
  router.delete('/:id', removeFeedback);
  return router;
}
