import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { createRentalSql, getRentalById, listRentals, rentalCommandSql } from './rentals.service';

/** Lấy danh sách đơn thuê trang phục có phân trang theo vai trò người dùng. */
export const getRentals = handle(async (req: SqlRequest, res: Response) => {
  const result = await listRentals(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Tạo mới đơn thuê trang phục tự động và giữ hàng tạm thời. */
export const createRental = handle(async (req: SqlRequest, res: Response) => {
  const result = await createRentalSql(actor(req), req.body, req.get('Idempotency-Key'));
  sendResponse(res, result.replay ? 200 : 201, true, 'Đã nhận yêu cầu thuê.', result.data);
});

/** Lấy thông tin chi tiết một đơn thuê trang phục theo mã đơn. */
export const getRental = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getRentalById(actor(req), String(req.params.id)));
});

/** Thực thi hành động chuyển trạng thái hoặc cập nhật trên đơn thuê trang phục. */
export const postRentalAction = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(
    res,
    200,
    true,
    'Đã cập nhật đơn thuê.',
    await rentalCommandSql(String(req.params.id), actor(req), req.body, req.get('Idempotency-Key')),
  );
});
