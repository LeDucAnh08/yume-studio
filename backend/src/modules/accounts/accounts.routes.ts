import { Router } from 'express';
import { roles } from '../../mysql/http';
import { sqlProtect } from '../auth/auth.service';
import {
  getManagedPhotographers,
  getRoles,
  getUser,
  listUsersFiltered,
  removeUser,
  saveUser,
} from './accounts.controller';

/** Khởi tạo các router quản lý tài khoản người dùng và vai trò. */
export function accountsRoutes() {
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

  return { users, roles: roleRouter };
}
