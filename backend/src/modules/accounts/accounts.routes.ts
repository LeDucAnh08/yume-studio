import { Router } from 'express';
import { sqlProtect } from './accounts.service';
import { roles } from '../../mysql/http';
import { authRateLimit } from '../../middleware/authRateLimit';
import { requireClientPortal } from '../../middleware/featureFlags';
import {
  changePassword,
  confirmEmailVerification,
  getManagedPhotographers,
  getMe,
  getRoles,
  getUser,
  listUsersFiltered,
  login,
  refreshToken,
  register,
  removeUser,
  requestEmailVerification,
  retiredAccountRequests,
  saveUser,
  updateProfile,
} from './accounts.controller';

export function accountsRoutes() {
  const auth = Router();
  auth.post('/register', requireClientPortal, authRateLimit, register);
  auth.post('/login', authRateLimit, login);
  auth.get('/me', sqlProtect, getMe);
  auth.post('/refresh', sqlProtect, refreshToken);
  auth.patch('/change-password', sqlProtect, changePassword);
  auth.patch('/profile', sqlProtect, updateProfile);
  auth.post(
    '/email/request',
    requireClientPortal,
    sqlProtect,
    roles(6),
    authRateLimit,
    requestEmailVerification,
  );
  auth.post(
    '/email/confirm',
    requireClientPortal,
    sqlProtect,
    roles(6),
    authRateLimit,
    confirmEmailVerification,
  );

  const users = Router();
  users.use(sqlProtect);
  users.get('/photographers', roles(1, 3, 7), listUsersFiltered('WHERE role_id=3 AND is_active=1'));
  users.get('/photographers/manage', roles(1), getManagedPhotographers);
  users.get(
    '/coordinators',
    roles(1, 7),
    listUsersFiltered('WHERE role_id IN (1,7) AND is_active=1'),
  );
  users.use(roles(1));
  users.get('/', listUsersFiltered(''));
  users.get('/:id', getUser);
  users.post('/', saveUser(false));
  users.put('/:id', saveUser(true));
  users.delete('/:id', removeUser);

  const roleRouter = Router();
  roleRouter.get('/', sqlProtect, roles(1), getRoles);

  const retiredRequests = Router();
  retiredRequests.use(retiredAccountRequests);

  return { auth, users, roles: roleRouter, accountRequests: retiredRequests };
}
