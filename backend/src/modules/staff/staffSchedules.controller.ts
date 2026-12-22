import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import { staffPage } from './staffData.service';
import {
  buildScheduleContractPdf,
  createSchedule,
  deleteSchedule,
  getLatestCustomerSchedule,
  getPhotographerCalendar,
  getScheduleById,
  getScheduleContractPdfData,
  listSchedules,
  updateSchedule,
} from './staffSchedules.service';

/** Tạo handler lấy lịch chụp của thợ chụp hiện tại hoặc theo ID thợ chỉ định. */
export const calendar = (mine: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const data = await getPhotographerCalendar(
      actor(req),
      mine,
      req.params.photographerId,
      req.query.from,
      req.query.to,
    );
    sendResponse(res, 200, true, 'OK', data);
  });

/** Xử lý yêu cầu lấy danh sách lịch chụp có phân trang và bộ lọc. */
export const getSchedules = handle(async (req: SqlRequest, res: Response) => {
  const paging = staffPage(req);
  const result = await listSchedules(actor(req), paging, req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.data, {
    total: result.total,
    page: paging.page,
    limit: paging.limit,
  });
});

/** Xử lý yêu cầu lấy lịch chụp gần nhất của một lớp học. */
export const getCustomerSchedule = handle(async (req: SqlRequest, res: Response) => {
  const result = await getLatestCustomerSchedule(actor(req), req.params.customer);
  sendResponse(res, 200, true, 'OK', result);
});

/** Xử lý yêu cầu xuất tệp PDF hợp đồng chụp kỷ yếu cho lịch chụp. */
export const getScheduleContract = handle(async (req: SqlRequest, res: Response) => {
  const { dto, quote } = await getScheduleContractPdfData(
    actor(req),
    req.params.id,
    req.method,
    req.body,
    req.query.quoteVersion,
  );
  const doc = buildScheduleContractPdf(dto, quote);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="hop-dong-${dto._id}.pdf"`);
  doc.pipe(res);
  doc.end();
});

/** Xử lý yêu cầu lấy thông tin chi tiết một lịch chụp. */
export const getSchedule = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getScheduleById(actor(req), req.params.id));
});

/** Xử lý yêu cầu tạo mới lịch chụp. */
export const postSchedule = handle(async (req: SqlRequest, res: Response) => {
  const result = await createSchedule(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo lịch chụp thành công', result);
});

/** Xử lý yêu cầu cập nhật thông tin lịch chụp. */
export const putSchedule = handle(async (req: SqlRequest, res: Response) => {
  const result = await updateSchedule(actor(req), req.params.id, req.method, req.body);
  sendResponse(res, 200, true, 'Cập nhật thành công', result);
});

/** Xử lý yêu cầu xóa lịch chụp. */
export const removeSchedule = handle(async (req: SqlRequest, res: Response) => {
  await deleteSchedule(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa lịch chụp');
});
