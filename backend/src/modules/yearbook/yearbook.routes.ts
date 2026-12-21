import { Router } from 'express';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { requireClientPortal } from '../../middleware/featureFlags';
import {
  createBooking,
  getBooking,
  getMemberIntake,
  getNotifications,
  getWorkflow,
  listBookings,
  listWorkflow,
  markNotificationsRead,
  patchBookingReview,
  patchCostumeHoldRelease,
  postMemberIntake,
  postWorkflowAction,
  postWorkflowMembers,
} from './yearbook.controller';

/** Khởi tạo bộ router cho các endpoint booking, workflow và nhập thông tin học sinh kỷ yếu. */
export function yearbookRoutes() {
  const bookings = Router(),
    workflows = Router(),
    memberIntake = Router();

  bookings.use(requireClientPortal, sqlProtect);
  workflows.use(sqlProtect);

  workflows.get('/', roles(1, 3, 6, 7), listWorkflow);
  bookings.get('/workflow', roles(1, 3, 6, 7), listWorkflow);
  bookings.get('/notifications', roles(1, 6, 7), getNotifications);
  bookings.post('/notifications/read', roles(1, 6, 7), markNotificationsRead);
  bookings.get('/', roles(1, 6, 7), listBookings);
  bookings.post('/', roles(6), createBooking);
  bookings.get('/workflow/:id', roles(1, 3, 6, 7), getWorkflow);
  bookings.get('/:id/workflow', roles(1, 3, 6, 7), getWorkflow);
  bookings.post('/:id/workflow/actions', roles(1, 3, 6, 7), postWorkflowAction);
  bookings.post('/:id/workflow/members', roles(6, 7), postWorkflowMembers);
  bookings.patch('/:id/review', roles(1, 7), patchBookingReview);
  bookings.patch('/:id/costume-hold/release', roles(1), patchCostumeHoldRelease);
  bookings.get('/:id', roles(1, 6, 7), getBooking);

  memberIntake.use(sqlProtect);
  memberIntake.get('/:token', getMemberIntake);
  memberIntake.post('/:token', postMemberIntake);

  return { bookings, workflows, memberIntake };
}
