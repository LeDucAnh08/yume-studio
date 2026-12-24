import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { rentalPolicy } from '../rentals/rentals.dto';
import { sendResponse } from '../../utils/response';
import { SqlProblem } from '../../mysql/database';
import { storeFeedbackImage } from '../feedback/feedbackMedia';
import {
  countPublicStudents,
  createPublicStudent,
  getPortfolioStats,
  getPublicCustomerInfo,
  getPublicCustomerSchedule,
  getPublicPackage,
  listPhotographerAvailability,
  listPublicCostumes,
  listPublicCostumeTypes,
  listPublicPackageCostumes,
  listPublicPackages,
  submitPublicFeedback,
  listPublishedFeedbacks,
} from './public.service';

/** Trả về thống kê số lượng lớp và trường học cho trang portfolio công khai. */
export const portfolioStats = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPortfolioStats());
});

/** Trả về chính sách và điều khoản thuê trang phục hiện hành. */
export const getRentalPolicy = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', rentalPolicy());
});

/** Lấy danh sách loại trang phục cho thuê công khai. */
export const getPublicCostumeTypes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublicCostumeTypes());
});

/** Lấy danh sách trang phục cho thuê và tồn kho khả dụng theo bộ lọc. */
export const getPublicCostumes = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublicCostumes(req.query as Record<string, any>));
});

/** Lấy danh sách các gói chụp kỷ yếu công khai. */
export const getPublicPackages = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublicPackages());
});

/** Lấy thông tin chi tiết của một gói chụp kỷ yếu công khai. */
export const getPublicPackageDetail = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicPackage(req.params.id));
});

/** Lấy danh sách trang phục đi kèm gói chụp và số lượng còn trống theo khoảng thời gian. */
export const getPublicPackageCostumes = handle(async (req: SqlRequest, res: Response) => {
  const data = await listPublicPackageCostumes(req.params.id, req.query.startAt, req.query.endAt);
  sendResponse(res, 200, true, 'OK', data);
});

/** Lấy thông tin cơ bản của lớp học qua mã truy cập công khai. */
export const getPublicCustomer = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicCustomerInfo(req.params.id, req.query.access));
});

/** Đếm tổng số học sinh của lớp thông qua liên kết công khai. */
export const getPublicStudents = handle(async (req: SqlRequest, res: Response) => {
  const total = await countPublicStudents(req.query.customer, req.query.access);
  sendResponse(res, 200, true, 'OK', [], { total, page: 1, limit: 0 });
});

/** Tạo mới thông tin học sinh cho lớp qua biểu mẫu công khai. */
export const postPublicStudent = handle(async (req: SqlRequest, res: Response) => {
  const result = await createPublicStudent(actor(req), req.body);
  sendResponse(res, 201, true, 'Tạo học sinh thành công', result);
});

/** Lấy lịch chụp đầu tiên của lớp qua liên kết truy cập công khai. */
export const getPublicScheduleByCustomer = handle(async (req: SqlRequest, res: Response) => {
  const result = await getPublicCustomerSchedule(req.params.customer, req.query.access);
  sendResponse(res, 200, true, 'OK', result);
});

export const getPublishedFeedbacks = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPublishedFeedbacks());
});

/** Tiếp nhận đánh giá dịch vụ từ biểu mẫu phản hồi công khai. */
export const postPublicFeedback = handle(async (req: SqlRequest, res: Response) => {
  const id = await submitPublicFeedback(actor(req), req.body);
  sendResponse(res, 201, true, 'Đã nhận đánh giá.', { _id: id });
});

export const uploadPublicFeedbackImage = handle(async (req: SqlRequest, res: Response) => {
  if (!req.file) throw new SqlProblem(400, 'Vui lòng chọn ảnh feedback.');
  let id: string;
  try {
    id = await storeFeedbackImage(req.file.buffer);
  } catch (error) {
    throw new SqlProblem(400, error instanceof Error ? error.message : 'Ảnh không hợp lệ.');
  }
  const origin = (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(
    /\/+$/,
    '',
  );
  sendResponse(res, 201, true, 'Đã tải ảnh lên.', {
    url: `${origin}/api/media/feedback/${encodeURIComponent(id)}`,
  });
});

/** Kiểm tra tình trạng rảnh hoặc bận của các thợ chụp trong khoảng thời gian. */
export const getAvailability = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPhotographerAvailability(
    req.query.startAt,
    req.query.endAt,
    req.query.bookingId,
  );
  sendResponse(res, 200, true, 'OK', result);
});
