import { Router } from 'express';
import { roles } from '../../mysql/http';
import { authRateLimit } from '../../middleware/authRateLimit';
import { requireClientPortal } from '../../middleware/featureFlags';
import {
  changePassword,
  confirmEmailVerification,
  getMe,
  login,
  refreshToken,
  register,
  requestEmailVerification,
  updateProfile,
} from './auth.controller';
import { sqlProtect } from './auth.service';

/** Khởi tạo các route xác thực, tài khoản cá nhân và xác minh email. */
export function authRoutes() {
  const router = Router();
  router.post('/register', requireClientPortal, authRateLimit, register);
  router.post('/login', authRateLimit, login);
  router.get('/me', sqlProtect, getMe);
  router.post('/refresh', sqlProtect, refreshToken);
  router.patch('/change-password', sqlProtect, changePassword);
  router.patch('/profile', sqlProtect, updateProfile);
  router.post(
    '/email/request',
    requireClientPortal,
    sqlProtect,
    roles(6),
    authRateLimit,
    requestEmailVerification,
  );
  router.post(
    '/email/confirm',
    requireClientPortal,
    sqlProtect,
    roles(6),
    authRateLimit,
    confirmEmailVerification,
  );
  return router;
}
