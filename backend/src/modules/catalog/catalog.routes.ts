import { Router } from 'express';
import multer from 'multer';
import { sqlProtect } from '../auth/auth.service';
import { roles } from '../../mysql/http';
import {
  getConceptsCatalog,
  getCostumes,
  getCostumeTypes,
  getPackage,
  getPackages,
  postConceptCatalogItem,
  removeCostume,
  removeCostumeType,
  removePackage,
  saveCostumeItem,
  savePackageItem,
  saveType,
  uploadConceptImageFile,
} from './catalog.controller';

const conceptImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

/** Khởi tạo các Express Router cho danh mục loại trang phục, trang phục, gói kỷ yếu và concept kèm middleware phân quyền. */
export function catalogRoutes() {
  const types = Router();
  types.use(sqlProtect, roles(1, 7));
  types.use((req, res, next) => (req.method === 'GET' ? next() : roles(1)(req, res, next)));
  types.get('/', getCostumeTypes);
  types.post('/', saveType(false));
  types.put('/:id', saveType(true));
  types.delete('/:id', removeCostumeType);

  const costumes = Router();
  costumes.use(sqlProtect, roles(1, 7));
  costumes.use((req, res, next) => (req.method === 'GET' ? next() : roles(1)(req, res, next)));
  costumes.get('/', getCostumes);
  costumes.post('/', saveCostumeItem(false));
  costumes.put('/:id', saveCostumeItem(true));
  costumes.delete('/:id', removeCostume);

  const packages = Router();
  packages.use(sqlProtect, roles(1, 7));
  packages.use((req, res, next) => (req.method === 'GET' ? next() : roles(1)(req, res, next)));
  packages.get('/', getPackages);
  packages.get('/:id', getPackage);
  packages.post('/', savePackageItem(false));
  packages.put('/:id', savePackageItem(true));
  packages.delete('/:id', removePackage);

  const concepts = Router();
  concepts.use(sqlProtect);
  concepts.get('/', getConceptsCatalog(false));
  concepts.get('/manage', roles(1), getConceptsCatalog(true));
  concepts.post(
    '/upload-image',
    roles(1),
    conceptImageUpload.single('image'),
    uploadConceptImageFile,
  );
  concepts.post('/:kind', roles(1), postConceptCatalogItem);

  return { types, costumes, packages, concepts };
}
