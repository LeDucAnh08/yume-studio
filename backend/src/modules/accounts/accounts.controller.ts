import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { publicUser } from './accounts.dto';
import {
  changeOwnPassword,
  confirmOwnEmailVerification,
  deleteManagedUser,
  getUserById,
  listActiveRoles,
  listManagedPhotographers,
  listUsersByFilter,
  loginAccount,
  registerCustomer,
  requestOwnEmailVerification,
  saveManagedUser,
  signToken,
  updateOwnProfile,
} from './accounts.service';

export const register = handle(async (req: SqlRequest, res: Response) => {
  await registerCustomer(req.body);
  sendResponse(res, 201, true, 'Đăng ký thành công. Bạn có thể đăng nhập ngay.');
});

export const login = handle(async (req: SqlRequest, res: Response) => {
  const result = await loginAccount(req.body);
  sendResponse(res, 200, true, 'Login successful', result);
});

export const getMe = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', { user: publicUser(actor(req)) });
});

export const refreshToken = handle(async (req: SqlRequest, res: Response) => {
  const user = actor(req);
  sendResponse(res, 200, true, 'OK', { token: signToken(user._id), user: publicUser(user) });
});

export const changePassword = handle(async (req: SqlRequest, res: Response) => {
  await changeOwnPassword(actor(req), req.body);
  sendResponse(res, 200, true, 'Đổi mật khẩu thành công');
});

export const updateProfile = handle(async (req: SqlRequest, res: Response) => {
  const user = await updateOwnProfile(actor(req), req.body.name);
  sendResponse(res, 200, true, 'Cập nhật thành công', user);
});

export const requestEmailVerification = handle(async (req: SqlRequest, res: Response) => {
  const result = await requestOwnEmailVerification(actor(req), req.body.email);
  sendResponse(res, 202, true, 'Đã tiếp nhận yêu cầu xác minh email.', result);
});

export const confirmEmailVerification = handle(async (req: SqlRequest, res: Response) => {
  const result = await confirmOwnEmailVerification(actor(req), req.body.token);
  sendResponse(res, 200, true, 'Đã xác minh email nhận thông báo.', result);
});

export const listUsersFiltered = (filter: string, values: unknown[] = []) =>
  handle(async (_req: SqlRequest, res: Response) => {
    const rows = await listUsersByFilter(filter, values);
    sendResponse(res, 200, true, 'OK', rows);
  });

export const getManagedPhotographers = handle(async (_req: SqlRequest, res: Response) => {
  const result = await listManagedPhotographers();
  sendResponse(res, 200, true, 'OK', result);
});

export const getUser = handle(async (req: SqlRequest, res: Response) => {
  const user = await getUserById(req.params.id);
  sendResponse(res, 200, true, 'OK', user);
});

export const saveUser = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const user = await saveManagedUser(actor(req), editing, req.params.id, req.body);
    sendResponse(
      res,
      editing ? 200 : 201,
      true,
      editing ? 'Cập nhật thành công' : 'Tạo người dùng thành công',
      user,
    );
  });

export const removeUser = handle(async (req: SqlRequest, res: Response) => {
  await deleteManagedUser(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa người dùng');
});

export const getRoles = handle(async (_req: SqlRequest, res: Response) => {
  const rows = await listActiveRoles();
  sendResponse(res, 200, true, 'OK', rows);
});

export const retiredAccountRequests = (_req: SqlRequest, res: Response) =>
  sendResponse(res, 410, false, 'Tài khoản thợ do quản trị viên tạo trực tiếp.');
