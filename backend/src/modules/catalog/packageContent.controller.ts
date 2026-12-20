import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { updatePackageContent } from './packageContent.service';

export const putPackageContent = handle(async (req: SqlRequest, res: Response) => {
  const files = (req.files || []) as Express.Multer.File[];
  const result = await updatePackageContent(actor(req), req.params.id, req.body.content, files);
  sendResponse(res, 200, true, 'Đã lưu nội dung gói.', result);
});
