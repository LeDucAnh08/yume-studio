import type { Response } from 'express';
import { SqlProblem } from '../../mysql/database';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  deletePrintCatalogOption,
  getPrintCatalog,
  savePrintCatalogOption,
  uploadPrintCatalogImage,
} from './printCatalog.service';

export const listCatalog = handle(async (req: SqlRequest, res: Response) => {
  const data = await getPrintCatalog(actor(req), req.query.includeInactive === 'true');
  sendResponse(res, 200, true, 'OK', data);
});

export const uploadImage = handle(async (req: SqlRequest, res: Response) => {
  if (!req.file) throw new SqlProblem(400, 'Vui lòng chọn tệp ảnh minh họa.');
  const url = await uploadPrintCatalogImage(req.file);
  sendResponse(res, 201, true, 'Đã tải ảnh minh họa.', { url });
});

export const saveOption = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const saved = await savePrintCatalogOption(
      actor(req),
      editing,
      req.params.kind,
      req.params.id,
      req.body || {},
    );
    sendResponse(
      res,
      editing ? 200 : 201,
      true,
      editing ? 'Đã cập nhật lựa chọn sản phẩm in.' : 'Đã thêm lựa chọn sản phẩm in.',
      saved,
    );
  });

export const removeOption = handle(async (req: SqlRequest, res: Response) => {
  await deletePrintCatalogOption(actor(req), req.params.kind, req.params.id);
  sendResponse(res, 200, true, 'Đã xóa mềm lựa chọn sản phẩm in.');
});
