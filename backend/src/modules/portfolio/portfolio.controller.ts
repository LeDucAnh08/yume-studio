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

export const getMyPortfolio = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getOwnPortfolio(actor(req)));
});

export const getPublicPortfolio = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPublicPortfolioById(req.params.id));
});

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

export const getAssignedConcepts = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPhotographerConcepts(req.params.id));
});

export const putAssignedConcepts = handle(async (req: SqlRequest, res: Response) => {
  const data = await updatePhotographerConcepts(
    actor(req),
    req.params.id,
    req.body?.conceptIds,
  );
  sendResponse(res, 200, true, 'Đã cập nhật phân công concept cho thợ.', data);
});

export const getPortfolioReviews = handle(async (req: SqlRequest, res: Response) => {
  const result = await listPortfolioReviews(req.query as Record<string, any>);
  sendResponse(res, 200, true, 'OK', result.rows, result.pagination);
});

export const getPortfolioReview = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPortfolioReviewDetail(req.params.id));
});

export const decidePortfolioReview = (decision: 'approve' | 'reject') =>
  handle(async (req: SqlRequest, res: Response) => {
    const state = await reviewPortfolioSubmission(
      actor(req),
      decision,
      req.params.id,
      req.body,
    );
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
