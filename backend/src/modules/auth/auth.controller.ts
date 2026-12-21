import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { publicUser } from './auth.dto';
import {
  changeOwnPassword,
  confirmOwnEmailVerification,
  loginAccount,
  registerCustomer,
  requestOwnEmailVerification,
  signToken,
  updateOwnProfile,
} from './auth.service';

/** Xử lý yêu cầu đăng ký tài khoản khách hàng mới. */
export const register = handle(async (req: SqlRequest, res: Response) => {
  await registerCustomer(req.body);
  sendResponse(res, 201, true, 'Đăng ký thành công. Bạn có thể đăng nhập ngay.');
});

/** Xử lý yêu cầu đăng nhập và trả về token cùng thông tin người dùng. */
export const login = handle(async (req: SqlRequest, res: Response) => {
  const result = await loginAccount(req.body);
  sendResponse(res, 200, true, 'Login successful', result);
});

/** Trả về thông tin tài khoản của người dùng đang đăng nhập. */
export const getMe = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', { user: publicUser(actor(req)) });
});

/** Cấp lại JWT token mới cho người dùng đang đăng nhập. */
export const refreshToken = handle(async (req: SqlRequest, res: Response) => {
  const user = actor(req);
  sendResponse(res, 200, true, 'OK', { token: signToken(user._id), user: publicUser(user) });
});

/** Xử lý yêu cầu đổi mật khẩu của người dùng hiện tại. */
export const changePassword = handle(async (req: SqlRequest, res: Response) => {
  await changeOwnPassword(actor(req), req.body);
  sendResponse(res, 200, true, 'Đổi mật khẩu thành công');
});

/** Xử lý yêu cầu cập nhật họ tên hồ sơ của người dùng hiện tại. */
export const updateProfile = handle(async (req: SqlRequest, res: Response) => {
  const user = await updateOwnProfile(actor(req), req.body.name);
  sendResponse(res, 200, true, 'Cập nhật thành công', user);
});

/** Xử lý yêu cầu gửi email xác minh địa chỉ nhận thông báo cho người dùng. */
export const requestEmailVerification = handle(async (req: SqlRequest, res: Response) => {
  const result = await requestOwnEmailVerification(actor(req), req.body.email);
  sendResponse(res, 202, true, 'Đã tiếp nhận yêu cầu xác minh email.', result);
});

/** Xử lý yêu cầu xác nhận mã token xác minh email của người dùng. */
export const confirmEmailVerification = handle(async (req: SqlRequest, res: Response) => {
  const result = await confirmOwnEmailVerification(actor(req), req.body.token);
  sendResponse(res, 200, true, 'Đã xác minh email nhận thông báo.', result);
});
