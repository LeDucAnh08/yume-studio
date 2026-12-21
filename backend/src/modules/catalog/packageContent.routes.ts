import { Router } from 'express';
import multer from 'multer';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { SqlProblem } from '../../mysql/database';
import { putPackageContent } from './packageContent.controller';

/** Khởi tạo Express Router cập nhật nội dung chi tiết và upload ảnh (multer) cho gói chụp kỷ yếu. */
export function packageContentRoutes() {
  const router = Router();
  router.use(sqlProtect, roles(1, 7));
  router.use((req, res, next) => (req.method === 'GET' ? next() : roles(1)(req, res, next)));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: 10, fileSize: 5 * 1024 * 1024, fields: 1, fieldSize: 100 * 1024 },
    fileFilter: (_req, file, done) =>
      done(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
  }).array('images', 10);

  router.put(
    '/:id/content',
    (req, res, next) =>
      upload(req, res, (error) =>
        error
          ? next(
              new SqlProblem(
                400,
                'Không nhận được ảnh. Tối đa 10 ảnh, 5 MB/ảnh và 100 KB nội dung.',
              ),
            )
          : next(),
      ),
    putPackageContent,
  );
  return router;
}
