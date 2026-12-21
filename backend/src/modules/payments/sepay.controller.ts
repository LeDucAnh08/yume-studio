import type { Request, Response } from 'express';
import { integer, SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  authenticateSePay,
  ingestSePayPayload,
  listPendingSePayReceipts,
  resolveRentalSePayReceipt,
  simulateSandboxPayment,
} from './sepay.service';

/** Xử lý yêu cầu giả lập thanh toán SePay trong môi trường sandbox. */
export const simulateSePay = handle(async (req: SqlRequest, res: Response) => {
  const result = await simulateSandboxPayment(
    actor(req),
    req.body?.reference,
    req.get('Idempotency-Key'),
  );
  sendResponse(res, 200, true, 'Đã giả lập thanh toán; không chuyển tiền thật.', result);
});

/** Tiếp nhận, xác thực chữ ký và xử lý webhook giao dịch từ SePay. */
export const handleSePayWebhook = async (req: Request, res: Response) => {
  try {
    if (!Buffer.isBuffer(req.body)) throw new SqlProblem(400, 'JSON raw body required');
    const signature = req.get('X-SePay-Signature'),
      timestamp = req.get('X-SePay-Timestamp');
    authenticateSePay(req.body, signature, timestamp);
    let payload: unknown;
    try {
      payload = JSON.parse(req.body.toString('utf8'));
    } catch {
      throw new SqlProblem(400, 'Invalid JSON');
    }
    await ingestSePayPayload(payload);
    res.status(200).json({ success: true });
  } catch (error) {
    const status = error instanceof SqlProblem ? error.status : 500;
    if (status >= 500)
      console.error(
        '[MySQL SePay]',
        error instanceof SqlProblem ? error.code || error.name : (error as Error).name,
      );
    res.status(status).json({
      success: false,
      message:
        status >= 500 ? 'Payment processing unavailable; retry delivery' : (error as Error).message,
    });
  }
};

/** Lấy danh sách biên lai SePay đang chờ xử lý hoặc cần đối soát theo trang. */
export const getSePayReceipts = handle(async (req: SqlRequest, res: Response) => {
  const page = integer(req.query.page ?? 1, 'Trang', 1, 100000),
    limit = integer(req.query.limit ?? 20, 'Số dòng', 1, 50);
  const result = await listPendingSePayReceipts(page, limit);
  sendResponse(res, 200, true, 'OK', result.data, { page, limit, total: result.total });
});

/** Đối soát thủ công một biên lai SePay cần kiểm tra vào đơn thuê trang phục. */
export const resolveRentalReceipt = handle(async (req: SqlRequest, res: Response) => {
  await resolveRentalSePayReceipt(actor(req), req.params.id, req.body?.rentalId, req.body?.note);
  sendResponse(res, 200, true, 'Đã đối soát giao dịch vào đơn thuê.');
});
