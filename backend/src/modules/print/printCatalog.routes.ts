import { Router } from 'express';
import multer from 'multer';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import { listCatalog, removeOption, saveOption, uploadImage } from './printCatalog.controller';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
});

/** Khởi tạo router quản lý danh mục sản phẩm in. */
export function sqlPrintCatalogRoutes() {
  const router = Router();
  router.use(sqlProtect);
  router.get('/', listCatalog);
  router.post('/upload-image', roles(1), upload.single('image'), uploadImage);
  router.post('/:kind', roles(1), saveOption(false));
  router.put('/:kind/:id', roles(1), saveOption(true));
  router.delete('/:kind/:id', roles(1), removeOption);
  return router;
}
