import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { SqlProblem } from '../../mysql/database';
import { sendResponse } from '../../utils/response';
import {
  deleteCostume,
  deleteCostumeType,
  deletePackage,
  getPackageById,
  listConceptsCatalog,
  listCostumes,
  listCostumeTypes,
  listPackages,
  saveConceptCatalogItem,
  saveCostume,
  saveCostumeType,
  savePackage,
  uploadConceptImage,
} from './catalog.service';

/** Lấy danh sách tất cả loại trang phục. */
export const getCostumeTypes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCostumeTypes());
});

/** Tạo handler lưu mới hoặc cập nhật loại trang phục. */
export const saveType = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const saved = await saveCostumeType(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu loại trang phục', saved);
  });

/** Xóa một loại trang phục theo ID. */
export const removeCostumeType = handle(async (req: SqlRequest, res: Response) => {
  await deleteCostumeType(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa loại trang phục');
});

/** Lấy danh sách tất cả trang phục. */
export const getCostumes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCostumes());
});

/** Tạo handler lưu mới hoặc cập nhật thông tin trang phục. */
export const saveCostumeItem = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const result = await saveCostume(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu trang phục', result);
  });

/** Xóa một trang phục theo ID. */
export const removeCostume = handle(async (req: SqlRequest, res: Response) => {
  await deleteCostume(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa trang phục');
});

/** Lấy danh sách tất cả gói chụp kỷ yếu. */
export const getPackages = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPackages());
});

/** Lấy thông tin chi tiết một gói chụp kỷ yếu theo ID. */
export const getPackage = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPackageById(req.params.id));
});

/** Tạo handler lưu mới hoặc cập nhật gói chụp kỷ yếu. */
export const savePackageItem = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const saved = await savePackage(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu gói chụp', saved);
  });

/** Xóa một gói chụp kỷ yếu theo ID. */
export const removePackage = handle(async (req: SqlRequest, res: Response) => {
  await deletePackage(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa gói chụp');
});

/** Tạo handler lấy danh mục concept cho khách hàng hoặc trang quản lý. */
export const getConceptsCatalog = (manage: boolean) =>
  handle(async (_req: SqlRequest, res: Response) => {
    sendResponse(res, 200, true, 'OK', await listConceptsCatalog(manage));
  });

/** Lưu concept hoặc gói dịch vụ concept theo kind với Idempotency-Key. */
export const postConceptCatalogItem = handle(async (req: SqlRequest, res: Response) => {
  await saveConceptCatalogItem(actor(req), req.params.kind, req.body, req.get('Idempotency-Key'));
  sendResponse(res, 200, true, 'Đã lưu.');
});

/** Tải ảnh concept từ máy tính lên và trả về URL công khai để lưu vào concept. */
export const uploadConceptImageFile = handle(async (req: SqlRequest, res: Response) => {
  if (!req.file) throw new SqlProblem(400, 'Vui lòng chọn tệp ảnh.');
  const origin = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(
    /\/+$/,
    '',
  );
  const url = await uploadConceptImage(req.file, origin);
  sendResponse(res, 201, true, 'Đã tải ảnh lên.', { url });
});
