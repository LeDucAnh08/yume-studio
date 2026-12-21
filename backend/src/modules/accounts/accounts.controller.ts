import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  deleteManagedUser,
  getUserById,
  listActiveRoles,
  listManagedPhotographers,
  listUsersByFilter,
  saveManagedUser,
} from './accounts.service';

/** Trả về handler liệt kê người dùng theo điều kiện lọc SQL. */
export const listUsersFiltered = (filter: string, values: unknown[] = []) =>
  handle(async (_req: SqlRequest, res: Response) => {
    const rows = await listUsersByFilter(filter, values);
    sendResponse(res, 200, true, 'OK', rows);
  });

/** Xử lý yêu cầu lấy danh sách thợ chụp ảnh kèm trạng thái duyệt hồ sơ và thống kê lịch chụp. */
export const getManagedPhotographers = handle(async (_req: SqlRequest, res: Response) => {
  const result = await listManagedPhotographers();
  sendResponse(res, 200, true, 'OK', result);
});

/** Xử lý yêu cầu lấy thông tin chi tiết một người dùng theo ID. */
export const getUser = handle(async (req: SqlRequest, res: Response) => {
  const user = await getUserById(req.params.id);
  sendResponse(res, 200, true, 'OK', user);
});

/** Trả về handler tạo mới hoặc cập nhật tài khoản người dùng. */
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

/** Xử lý yêu cầu xóa một tài khoản người dùng theo ID. */
export const removeUser = handle(async (req: SqlRequest, res: Response) => {
  await deleteManagedUser(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa người dùng');
});

/** Xử lý yêu cầu lấy danh sách các vai trò đang hoạt động. */
export const getRoles = handle(async (_req: SqlRequest, res: Response) => {
  const rows = await listActiveRoles();
  sendResponse(res, 200, true, 'OK', rows);
});
