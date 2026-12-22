import type { Response } from 'express';
import { integer } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { listShootOrders } from './shootFeed.service';

/** Tạo handler lấy danh sách đơn chụp theo chế độ cá nhân hoặc toàn studio. */
export const getShootOrders = (personal: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const page = integer(req.query.page ?? 1, 'Trang', 1, 100000);
    const limit = integer(req.query.limit ?? 20, 'Số bản ghi', 1, 50);
    const result = await listShootOrders(
      actor(req),
      personal,
      String(req.query.service || ''),
      String(req.query.stage || ''),
      page,
      limit,
    );
    sendResponse(res, 200, true, 'OK', result.data, result.pagination);
  });
