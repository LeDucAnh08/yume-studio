import type { Response } from 'express';
import { actor, handle, type SqlRequest } from '../../mysql/http';
import { sendResponse } from '../../utils/response';
import {
  deleteCostume,
  deleteCostumeType,
  deletePackage,
  getPackageById,
  listConceptsCatalog,
  listCostumes,
  listCostumeTypes,
  listPackages,
  saveConceptCatalogItem,
  saveCostume,
  saveCostumeType,
  savePackage,
} from './catalog.service';

export const getCostumeTypes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCostumeTypes());
});

export const saveType = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const saved = await saveCostumeType(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu loại trang phục', saved);
  });

export const removeCostumeType = handle(async (req: SqlRequest, res: Response) => {
  await deleteCostumeType(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa loại trang phục');
});

export const getCostumes = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listCostumes());
});

export const saveCostumeItem = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const result = await saveCostume(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu trang phục', result);
  });

export const removeCostume = handle(async (req: SqlRequest, res: Response) => {
  await deleteCostume(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa trang phục');
});

export const getPackages = handle(async (_req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await listPackages());
});

export const getPackage = handle(async (req: SqlRequest, res: Response) => {
  sendResponse(res, 200, true, 'OK', await getPackageById(req.params.id));
});

export const savePackageItem = (editing: boolean) =>
  handle(async (req: SqlRequest, res: Response) => {
    const saved = await savePackage(actor(req), editing, req.params.id, req.body);
    sendResponse(res, editing ? 200 : 201, true, 'Đã lưu gói chụp', saved);
  });

export const removePackage = handle(async (req: SqlRequest, res: Response) => {
  await deletePackage(actor(req), req.params.id);
  sendResponse(res, 200, true, 'Đã xóa gói chụp');
});

export const getConceptsCatalog = (manage: boolean) =>
  handle(async (_req: SqlRequest, res: Response) => {
    sendResponse(res, 200, true, 'OK', await listConceptsCatalog(manage));
  });

export const postConceptCatalogItem = handle(async (req: SqlRequest, res: Response) => {
  await saveConceptCatalogItem(
    actor(req),
    req.params.kind,
    req.body,
    req.get('Idempotency-Key'),
  );
  sendResponse(res, 200, true, 'Đã lưu.');
});
