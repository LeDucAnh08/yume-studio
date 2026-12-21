import { Router } from 'express';
import multer from 'multer';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { createRateLimit } from '../../middleware/authRateLimit';
import { sendResponse } from '../../utils/response';
import {
  decidePortfolioReview,
  getAssignedConcepts,
  getMyPortfolio,
  getPortfolioMedia,
  getPortfolioReview,
  getPortfolioReviews,
  getPublicPortfolio,
  putAssignedConcepts,
  savePortfolio,
} from './portfolio.controller';

/** Khởi tạo router định tuyến các API portfolio, tải ảnh, phân công concept và duyệt hồ sơ. */
export function portfolioRoutes() {
  const router = Router();
  router.get('/:id/portfolio-media/:file', getPortfolioMedia);
  router.get('/me/portfolio', sqlProtect, roles(3), getMyPortfolio);
  router.get('/:id/portfolio', sqlProtect, getPublicPortfolio);

  const receive = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 10, fields: 1, fieldSize: 300 * 1024, parts: 11 },
  }).array('images', 10);

  const upload = Router();
  upload.use(
    sqlProtect,
    roles(3),
    createRateLimit({
      limit: 20,
      windowMs: 60000,
      message: 'Bạn đang lưu quá nhanh. Vui lòng thử lại sau một phút.',
    }),
  );
  upload.use((req, res, next) => {
    if (!req.is('multipart/form-data')) {
      sendResponse(res, 400, false, 'Gửi nội dung bằng multipart/form-data.');
      return;
    }
    receive(req, res, (error) => {
      if (error) {
        sendResponse(
          res,
          (error as any).code === 'LIMIT_FILE_SIZE' ? 413 : 400,
          false,
          'Tối đa 10 ảnh mới mỗi lần lưu, 5 MB/ảnh.',
        );
        return;
      }
      next();
    });
  });
  upload.put('/', savePortfolio(false));
  upload.post('/submit', savePortfolio(true));
  upload.post('/publish', savePortfolio(true));
  router.use('/me/portfolio', upload);

  router.get('/:id/concepts', sqlProtect, roles(1), getAssignedConcepts);
  router.put('/:id/concepts', sqlProtect, roles(1), putAssignedConcepts);
  router.get('/portfolio-reviews', sqlProtect, roles(1), getPortfolioReviews);
  router.get('/portfolio-reviews/:id', sqlProtect, roles(1), getPortfolioReview);
  router.post(
    '/portfolio-reviews/:id/approve',
    sqlProtect,
    roles(1),
    decidePortfolioReview('approve'),
  );
  router.post(
    '/portfolio-reviews/:id/reject',
    sqlProtect,
    roles(1),
    decidePortfolioReview('reject'),
  );

  return router;
}
