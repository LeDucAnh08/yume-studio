import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { SqlProblem } from './database';

export type SqlActor = {
  _id: string;
  sqlId: string;
  username: string;
  name?: string;
  roles: (1 | 3 | 6 | 7)[];
  isActive: boolean;
  email?: string;
  emailVerifiedAt?: Date;
  notificationReadAt?: Date;
};
export interface SqlRequest extends Request {
  actor?: SqlActor;
}
/** Wrap Express async handler để tự động chuyển lỗi bị reject sang middleware `next(error)`. */
export const handle =
  (work: (req: SqlRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(work(req, res)).catch(next);
  };
/** Lấy thông tin người dùng đã xác thực từ request hoặc ném lỗi 401 nếu thiếu. */
export const actor = (req: SqlRequest): SqlActor => {
  if (!req.actor) throw new SqlProblem(401, 'Phiên đăng nhập đã hết hạn.');
  return req.actor;
};
/** Tạo middleware kiểm tra người dùng hiện tại có ít nhất một vai trò được phép. */
export const roles =
  (...allowed: number[]): RequestHandler =>
  (req, _res, next) => {
    try {
      if (!actor(req).roles.some((role) => allowed.includes(role)))
        throw new SqlProblem(403, 'Bạn không có quyền thực hiện thao tác này.');
      next();
    } catch (error) {
      next(error);
    }
  };
/** Middleware xử lý lỗi chuẩn hóa cho API MySQL, chuyển lỗi SQL và nghiệp vụ thành HTTP JSON. */
export function sqlError(error: Error, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (error instanceof SqlProblem) {
    res.status(error.status).json({ success: false, message: error.message, data: null });
    return;
  }
  const code = (error as Error & { code?: string }).code;
  if (code === 'ER_DUP_ENTRY') {
    res.status(409).json({
      success: false,
      message: 'Dữ liệu đã tồn tại hoặc yêu cầu đã được xử lý. Vui lòng tải lại.',
      data: null,
    });
    return;
  }
  if (
    ['ER_CHECK_CONSTRAINT_VIOLATED', 'ER_NO_REFERENCED_ROW_2', 'ER_ROW_IS_REFERENCED_2'].includes(
      code || '',
    )
  ) {
    res.status(409).json({
      success: false,
      message: 'Dữ liệu liên quan đã thay đổi hoặc không hợp lệ. Vui lòng kiểm tra lại.',
      data: null,
    });
    return;
  }
  console.error('[MySQL API]', code || error.name);
  res
    .status(503)
    .json({ success: false, message: 'Chưa thể xử lý yêu cầu. Vui lòng thử lại.', data: null });
}
