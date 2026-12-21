import type { Response } from 'express';
import { SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendPrintStoredFile } from './printStorage';
import { sendResponse } from '../../utils/response';
import {
  addPrintOrderNote,
  cancelPrintOrder,
  createPrintOrder,
  deletePrintUploadedFile,
  getAlbumPrintContext,
  getPrintOrderById,
  getPrintOrderItemImage,
  getPrintUploadedFile,
  listMyPrintGiftEntitlements,
  listPrintOrders,
  quotePrintOrder,
  reconcilePrintOrder,
  refundPrintOrder,
  updatePrintOrderStatus,
  uploadPrintOrderFiles,
} from './printOrders.service';

/** Tải lên nhiều tệp ảnh để chuẩn bị đặt đơn in. */
export const uploadFiles = handle(async (req: SqlRequest, res: Response) => {
  const files = (req.files as Express.Multer.File[]) || [];
  const saved = await uploadPrintOrderFiles(actor(req), files);
  sendResponse(res, 201, true, 'Đã tải ảnh in lên.', saved);
});

/** Trả về tệp ảnh in đã tải lên theo kích thước gốc hoặc ảnh thu nhỏ. */
export const getFile = handle(async (req: SqlRequest, res: Response) => {
  const file = await getPrintUploadedFile(actor(req), req.params.fileId);
  await sendPrintStoredFile(
    res,
    req.query.size === 'thumb' ? file.thumb_storage_id : file.storage_id,
    req.query.download === 'true' ? file.original_name : undefined,
  );
});

/** Xóa mềm tệp ảnh in đã tải lên nếu chưa gắn với đơn đang xử lý. */
export const deleteFile = handle(async (req: SqlRequest, res: Response) => {
  await deletePrintUploadedFile(actor(req), req.params.fileId);
  sendResponse(res, 200, true, 'Đã xóa ảnh.');
});

/** Lấy danh sách quyền lợi ảnh in tặng của khách hàng. */
export const getMyEntitlements = handle(async (req: SqlRequest, res: Response) => {
  const rows = await listMyPrintGiftEntitlements(actor(req), req.query.clientId);
  sendResponse(res, 200, true, 'OK', rows);
});

/** Lấy danh sách ảnh final và quyền lợi ảnh in tặng từ album của đơn chụp. */
export const getAlbumContext = handle(async (req: SqlRequest, res: Response) => {
  const ctx = await getAlbumPrintContext(
    actor(req),
    req.params.sourceType,
    req.params.sourceOrderId,
  );
  sendResponse(res, 200, true, 'OK', ctx);
});

/** Tính toán báo giá tạm tính cho đơn in ảnh. */
export const postQuote = handle(async (req: SqlRequest, res: Response) => {
  const quote = await quotePrintOrder(actor(req), req.body || {});
  sendResponse(res, 200, true, 'OK', quote);
});

/** Tạo đơn in ảnh mới với khóa chống trùng lặp Idempotency-Key. */
export const postCreatePrintOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await createPrintOrder(actor(req), req.body || {}, req.get('Idempotency-Key'));
  sendResponse(res, 201, true, 'Đã tạo đơn in ảnh.', detail);
});

/** Lấy danh sách đơn in ảnh có phân trang và bộ lọc. */
export const getPrintOrders = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPrintOrders(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

/** Lấy thông tin chi tiết một đơn in ảnh theo ID đơn. */
export const getPrintOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await getPrintOrderById(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', detail);
});

/** Trả về tệp ảnh của một mục hàng cụ thể trong đơn in. */
export const getOrderItemImage = handle(async (req: SqlRequest, res: Response) => {
  const found = await getPrintOrderItemImage(actor(req), req.params.id, req.params.itemId);
  try {
    await sendPrintStoredFile(
      res,
      req.query.size === 'thumb' ? found.file.thumb_storage_id : found.file.storage_id,
      req.query.download === 'true' ? found.item.file_name || found.file.original_name : undefined,
    );
  } catch (error) {
    if (error instanceof SqlProblem) throw error;
    throw error;
  }
});

/** Cập nhật trạng thái xử lý và thông tin vận chuyển của đơn in. */
export const patchOrderStatus = handle(async (req: SqlRequest, res: Response) => {
  const detail = await updatePrintOrderStatus(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã cập nhật trạng thái đơn in.', detail);
});

/** Hủy đơn in ảnh và hoàn lại lượt ảnh tặng chưa sử dụng nếu đủ điều kiện. */
export const postCancelOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await cancelPrintOrder(actor(req), req.params.id, req.body?.reason);
  sendResponse(res, 200, true, 'Đã hủy đơn in ảnh.', detail);
});

/** Xác nhận thanh toán thủ công cho đơn in ảnh đang chờ thanh toán. */
export const postReconcileOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await reconcilePrintOrder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã xác nhận thanh toán thủ công cho đơn in.', detail);
});

/** Ghi nhận giao dịch hoàn tiền cho đơn in ảnh. */
export const postRefundOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await refundPrintOrder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã ghi nhận hoàn tiền đơn in.', detail);
});

/** Thêm ghi chú hỗ trợ nội bộ vào đơn in ảnh và lưu lịch sử. */
export const postOrderNote = handle(async (req: SqlRequest, res: Response) => {
  const detail = await addPrintOrderNote(actor(req), req.params.id, req.body?.note);
  sendResponse(res, 200, true, 'Đã lưu ghi chú đơn in.', detail);
});
