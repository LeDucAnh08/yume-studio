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

export const uploadFiles = handle(async (req: SqlRequest, res: Response) => {
  const files = (req.files as Express.Multer.File[]) || [];
  const saved = await uploadPrintOrderFiles(actor(req), files);
  sendResponse(res, 201, true, 'Đã tải ảnh in lên.', saved);
});

export const getFile = handle(async (req: SqlRequest, res: Response) => {
  const file = await getPrintUploadedFile(actor(req), req.params.fileId);
  await sendPrintStoredFile(
    res,
    req.query.size === 'thumb' ? file.thumb_storage_id : file.storage_id,
    req.query.download === 'true' ? file.original_name : undefined,
  );
});

export const deleteFile = handle(async (req: SqlRequest, res: Response) => {
  await deletePrintUploadedFile(actor(req), req.params.fileId);
  sendResponse(res, 200, true, 'Đã xóa ảnh.');
});

export const getMyEntitlements = handle(async (req: SqlRequest, res: Response) => {
  const rows = await listMyPrintGiftEntitlements(actor(req), req.query.clientId);
  sendResponse(res, 200, true, 'OK', rows);
});

export const getAlbumContext = handle(async (req: SqlRequest, res: Response) => {
  const ctx = await getAlbumPrintContext(
    actor(req),
    req.params.sourceType,
    req.params.sourceOrderId,
  );
  sendResponse(res, 200, true, 'OK', ctx);
});

export const postQuote = handle(async (req: SqlRequest, res: Response) => {
  const quote = await quotePrintOrder(actor(req), req.body || {});
  sendResponse(res, 200, true, 'OK', quote);
});

export const postCreatePrintOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await createPrintOrder(
    actor(req),
    req.body || {},
    req.get('Idempotency-Key'),
  );
  sendResponse(res, 201, true, 'Đã tạo đơn in ảnh.', detail);
});

export const getPrintOrders = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPrintOrders(actor(req), req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result);
});

export const getPrintOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await getPrintOrderById(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', detail);
});

export const getOrderItemImage = handle(async (req: SqlRequest, res: Response) => {
  const found = await getPrintOrderItemImage(actor(req), req.params.id, req.params.itemId);
  try {
    await sendPrintStoredFile(
      res,
      req.query.size === 'thumb' ? found.file.thumb_storage_id : found.file.storage_id,
      req.query.download === 'true'
        ? found.item.file_name || found.file.original_name
        : undefined,
    );
  } catch (error) {
    if (error instanceof SqlProblem) throw error;
    throw error;
  }
});

export const patchOrderStatus = handle(async (req: SqlRequest, res: Response) => {
  const detail = await updatePrintOrderStatus(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã cập nhật trạng thái đơn in.', detail);
});

export const postCancelOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await cancelPrintOrder(actor(req), req.params.id, req.body?.reason);
  sendResponse(res, 200, true, 'Đã hủy đơn in ảnh.', detail);
});

export const postReconcileOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await reconcilePrintOrder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã xác nhận thanh toán thủ công cho đơn in.', detail);
});

export const postRefundOrder = handle(async (req: SqlRequest, res: Response) => {
  const detail = await refundPrintOrder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã ghi nhận hoàn tiền đơn in.', detail);
});

export const postOrderNote = handle(async (req: SqlRequest, res: Response) => {
  const detail = await addPrintOrderNote(actor(req), req.params.id, req.body?.note);
  sendResponse(res, 200, true, 'Đã lưu ghi chú đơn in.', detail);
});
