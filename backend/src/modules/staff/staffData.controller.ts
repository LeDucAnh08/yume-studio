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

/** Xử lý yêu cầu lấy danh sách lớp học có phân trang và bộ lọc. */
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

/** Xử lý yêu cầu lấy danh sách học sinh thuộc một lớp hoặc đơn kỷ yếu. */
export const getClassStudents = handle(async (req: SqlRequest, res: Response) => {
  const result = await listClassStudents(req.params.id, req.query.bookingId || req.query.orderId);
  sendResponse(res, 200, true, 'OK', result);
});

/** Tạo token link công khai để nhập danh sách học sinh cho lớp. */
export const getClassPublicLink = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassPublicLink(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

/** Tạo hoặc lấy link feedback sau buổi chụp của lớp. */
export const getClassFeedbackLink = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassFeedbackLink(actor(req), req.params.id);
  sendResponse(res, 200, true, 'OK', result);
});

/** Xử lý yêu cầu lấy thông tin chi tiết của một lớp học. */
export const getClass = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getClassById(req.params.id));
});

/** Xử lý yêu cầu tạo mới hồ sơ lớp học. */
export const postClass = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClass(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo khách hàng thành công', result);
});

/** Xử lý yêu cầu cập nhật thông tin hồ sơ lớp học. */
export const putClass = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateClass(actor(req), req.params.id, req.body);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

/** Xử lý yêu cầu chuyển trạng thái quy trình chăm sóc lớp học. */
export const postClassStage = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateClassStage(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã cập nhật trạng thái lớp.', result);
});

/** Xử lý yêu cầu thêm ghi chú hoạt động cho lớp học. */
export const postClassNote = handle(async (req: SqlRequest, res: Response) => {
  const result = await addClassNote(actor(req), req.params.id, req.body?.note);
  sendResponse(res, 200, true, 'Đã thêm ghi chú.', result);
});

/** Tạo tự động hoặc lưu link folder Google Drive cho lớp học. */
export const postClassFolder = handle(async (req: SqlRequest, res: Response) => {
  const result = await linkClassFolder(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã lưu folder Google Drive cho lớp.', result);
});

/** Xử lý yêu cầu tạo dữ liệu hợp đồng chụp kỷ yếu cho lớp học. */
export const postClassContract = handle(async (req: SqlRequest, res: Response) => {
  const result = await createClassContract(actor(req), req.params.id, req.body || {});
  sendResponse(res, 200, true, 'Đã tạo hợp đồng cho lớp.', result);
});

/** Xử lý yêu cầu xóa hồ sơ lớp học nếu chưa có dữ liệu liên kết. */
export const removeClass = handle(async (req: SqlRequest, res: Response) => {
  await deleteClass(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa khách hàng');
});

/** Xử lý yêu cầu lấy danh sách học sinh có phân trang và tìm kiếm. */
export const getStudents = handle(async (req: SqlRequest, res: Response) => {
  const paging = staffPage(req, 50);
  const result = await listStudents(paging, req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, result.pagination);
});

/** Xử lý yêu cầu lấy thông tin chi tiết của một học sinh. */
export const getStudent = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getStudentById(req.params.id));
});

/** Xử lý yêu cầu tạo mới thông tin học sinh cho lớp. */
export const postStudent = handle(async (req: SqlRequest, res: Response) => {
  const result = await createStudent(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo học sinh thành công', result);
});

/** Tạo Express handler cập nhật (PUT) hoặc xóa (DELETE) học sinh theo HTTP method. */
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
