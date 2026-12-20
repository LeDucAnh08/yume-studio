import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  addClassNote,
  createClass,
  createClassContract,
  createClassFeedbackLink,
  createClassPublicLink,
  createStudent,
  deleteClass,
  getClassById,
  getStudentById,
  linkClassFolder,
  listClasses,
  listClassStudents,
  listStudents,
  mutateStudent,
  staffPage,
  updateClass,
  updateClassStage,
} from './staffData.service';

export const getClasses = handle(async (req: SqlRequest, res: Response) => {
  const paging = staffPage(req);
  const result = await listClasses(actor(req), paging, req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, {
    page: paging.page,
    limit: paging.limit,
    total: result.total,
    stageCounts: result.stageCounts,
    schools: result.schools,
  });
});

export const getClassStudents = handle(async (req: SqlRequest, res: Response) => {
  const result = await listClassStudents(
    req.params.id,
    req.query.bookingId || req.query.orderId,
  );
  sendResponse(res, 200, true, 'OK', result);
});

export const getClassPublicLink = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassPublicLink(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

export const getClassFeedbackLink = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassFeedbackLink(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

export const getClass = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getClassById(req.params.id));
});

export const postClass = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClass(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo khách hàng thành công', result);
});

export const putClass = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateClass(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

export const postClassStage = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateClassStage(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã cập nhật trạng thái lớp.', result);
});

export const postClassNote = handle(async (req: SqlRequest, res: Response) => {
  const result = await addClassNote(actor(req), req.params.id, req.body?.note);
  sendResponse(res, 200, true, 'Đã thêm ghi chú.', result);
});

export const postClassFolder = handle(async (req: SqlRequest, res: Response) => {
  const result = await linkClassFolder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã lưu folder Google Drive cho lớp.', result);
});

export const postClassContract = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassContract(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã tạo hợp đồng cho lớp.', result);
});

export const removeClass = handle(async (req: SqlRequest, res: Response) => {
  await deleteClass(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa khách hàng');
});

export const getStudents = handle(async (req: SqlRequest, res: Response) => {
  const paging = staffPage(req, 50);
  const result = await listStudents(paging, req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

export const getStudent = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getStudentById(req.params.id));
});

export const postStudent = handle(async (req: SqlRequest, res: Response) => {
  const result = await createStudent(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo học sinh thành công', result);
});

export const putOrDeleteStudent = (method: 'put' | 'delete') =>
  handle(async (req: SqlRequest, res: Response) => {
    const result = await mutateStudent(actor(req), method, req.params.id, req.body);
    sendResponse(
      res,
      200,
      true,
      method === 'delete' ? 'Đã xóa học sinh' : 'Cập nhật thành công',
      result,
    );
  });
