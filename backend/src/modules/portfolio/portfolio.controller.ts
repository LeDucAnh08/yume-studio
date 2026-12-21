import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  getOwnPortfolio,
  getPhotographerConcepts,
  getPortfolioReviewDetail,
  getPublicPortfolioById,
  listPortfolioReviews,
  resolvePortfolioMediaFile,
  reviewPortfolioSubmission,
  saveOwnPortfolio,
  updatePhotographerConcepts,
} from './portfolio.service';

/** Trả về file ảnh portfolio (công khai hoặc nội bộ sau khi kiểm tra quyền) kèm header no-store. */
export const getPortfolioMedia = handle(async (req: SqlRequest, res: Response) => {
  const filePath = await resolvePortfolioMediaFile(
    req.params.id,
    req.params.file,
    req.headers.authorization,
  );
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(filePath, (error) => {
    if (error && !res.headersSent) res.status(404).end();
  });
});

/** Trả về trạng thái và nội dung hồ sơ portfolio hiện tại của thợ chụp ảnh. */
export const getMyPortfolio = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getOwnPortfolio(actor(req)));
});

/** Trả về hồ sơ portfolio đã được công khai của một thợ chụp ảnh. */
export const getPublicPortfolio = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicPortfolioById(req.params.id));
});

/** Tạo handler lưu nháp hoặc gửi duyệt hồ sơ portfolio kèm ảnh tải lên. */
export const savePortfolio = (submit: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const images = (req.files as Express.Multer.File[]) || [];
    const data = await saveOwnPortfolio(actor(req), submit, req.body.content, images);
    sendResponse(
      res,
      200,
      true,
      submit ? 'Đã gửi portfolio chờ quản trị viên duyệt.' : 'Đã lưu nháp.',
      data,
    );
  });

/** Lấy danh sách concept được phân công cho thợ chụp ảnh. */
export const getAssignedConcepts = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPhotographerConcepts(req.params.id));
});

/** Cập nhật danh sách concept được phân công cho thợ chụp ảnh. */
export const putAssignedConcepts = handle(async (req: SqlRequest, res: Response) => {
  const data = await updatePhotographerConcepts(actor(req), req.params.id, req.body?.conceptIds);
  sendResponse(res, 200, true, 'Đã cập nhật phân công concept cho thợ.', data);
});

/** Lấy danh sách phân trang các bản gửi duyệt portfolio theo bộ lọc. */
export const getPortfolioReviews = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPortfolioReviews(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.rows, result.pagination);
});

/** Lấy chi tiết một bản gửi duyệt portfolio theo ID. */
export const getPortfolioReview = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPortfolioReviewDetail(req.params.id));
});

/** Tạo handler phê duyệt hoặc từ chối bản gửi portfolio của thợ chụp ảnh. */
export const decidePortfolioReview = (decision: 'approve' | 'reject') =>
  handle(async (req: SqlRequest, res: Response) => {
    const state = await reviewPortfolioSubmission(actor(req), decision, req.params.id, req.body);
    sendResponse(
      res,
      200,
      true,
      decision === 'approve'
        ? 'Đã duyệt và công khai portfolio.'
        : 'Đã từ chối; bản công khai cũ được giữ nguyên.',
      state,
    );
  });
