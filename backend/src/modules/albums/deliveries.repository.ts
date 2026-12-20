import type { SqlUnit } from '../../mysql/database';

export async function publishedVersions(unit: SqlUnit, photoId: string) {
  return (
    await unit.rows(
      'SELECT d.version FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE i.uploaded_file_id=? ORDER BY d.version',
      [photoId],
    )
  ).map((p) => Number(p.version));
}

export async function findDeliveriesByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows('SELECT * FROM deliveries WHERE order_id=? ORDER BY version', [orderId]);
}

export async function findUploadedFilesByOrder(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT * FROM uploaded_delivery_files WHERE order_id=? AND deleted_at IS NULL ORDER BY created_at,id',
    [orderId],
  );
}

export async function isOriginalPhotoSelectedAndAvailable(
  unit: SqlUnit,
  orderId: string,
  photoId: string,
) {
  return !!(await unit.one(
    'SELECT p.id FROM album_photos p JOIN albums a ON a.id=p.album_id WHERE a.order_id=? AND p.id=? AND p.version=0 AND p.available=1 AND p.selected=1',
    [orderId, photoId],
  ));
}

export async function resolveUploadedDeliveryFileId(unit: SqlUnit, id: unknown) {
  return unit.resolve('uploaded_delivery_files', id);
}

export async function externalUploadedDeliveryFileId(unit: SqlUnit, id: string) {
  return unit.external('uploaded_delivery_files', id);
}

export async function findActiveUploadedFileForOrder(unit: SqlUnit, id: string, orderId: string) {
  return unit.one(
    'SELECT * FROM uploaded_delivery_files WHERE id=? AND order_id=? AND deleted_at IS NULL',
    [id, orderId],
  );
}

export async function insertDelivery(
  unit: SqlUnit,
  orderId: string,
  version: number,
  source: 'local' | 'drive',
  userId: string,
) {
  return unit.insert('deliveries', {
    order_id: orderId,
    version,
    source,
    delivered_by: userId,
    delivered_at: new Date(),
  });
}

export async function insertDeliveryItem(
  unit: SqlUnit,
  data: {
    delivery_id: string;
    uploaded_file_id: string | null;
    album_photo_id: string | null;
    position: number;
  },
) {
  return unit.insert('delivery_items', data);
}

export async function findUploadedFileDeletedAtForUpdate(unit: SqlUnit, id: string) {
  return unit.one('SELECT deleted_at FROM uploaded_delivery_files WHERE id=? FOR UPDATE', [id]);
}

export async function findUndeliveredUploadedPhotos(unit: SqlUnit, orderId: string) {
  return unit.rows(
    'SELECT p.* FROM uploaded_delivery_files p WHERE p.order_id=? AND p.original_photo_id IS NULL AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM delivery_items i WHERE i.uploaded_file_id=p.id) ORDER BY p.created_at,p.id',
    [orderId],
  );
}

export async function findUploadedFileByOrderAndKey(unit: SqlUnit, orderId: string, key: string) {
  return unit.one('SELECT * FROM uploaded_delivery_files WHERE order_id=? AND upload_key=?', [
    orderId,
    key,
  ]);
}

export async function softDeleteUndeliveredReplacementsForOriginal(
  unit: SqlUnit,
  orderId: string,
  originalId: string,
) {
  return unit.execute(
    'UPDATE uploaded_delivery_files p SET p.deleted_at=UTC_TIMESTAMP(3) WHERE p.order_id=? AND p.original_photo_id=? AND p.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM delivery_items i WHERE i.uploaded_file_id=p.id)',
    [orderId, originalId],
  );
}

export async function findOrderUploadStorageUsage(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT COUNT(*) AS count,COALESCE(SUM(bytes),0) AS bytes FROM uploaded_delivery_files WHERE order_id=? AND deleted_at IS NULL',
    [orderId],
  );
}

export async function countUndeliveredReplacementDrafts(unit: SqlUnit, orderId: string) {
  return unit.one(
    'SELECT COUNT(*) AS count FROM uploaded_delivery_files p WHERE order_id=? AND original_photo_id IS NOT NULL AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM delivery_items i WHERE i.uploaded_file_id=p.id)',
    [orderId],
  );
}

export async function insertUploadedDeliveryFile(
  unit: SqlUnit,
  fileId: string,
  row: Record<string, unknown>,
) {
  const id = await unit.insert('uploaded_delivery_files', row);
  await unit.remember('photos', fileId, 'uploaded_delivery_files', id);
  return id;
}

export async function findDeliveredDrivePhotoForOrder(
  unit: SqlUnit,
  photoId: string,
  orderId: string,
) {
  return unit.one(
    'SELECT p.* FROM album_photos p JOIN albums a ON a.id=p.album_id WHERE p.id=? AND a.order_id=? AND p.version>0 AND EXISTS(SELECT 1 FROM delivery_items i WHERE i.album_photo_id=p.id)',
    [photoId, orderId],
  );
}

export async function findUploadedFileByIdAndOrder(unit: SqlUnit, id: string, orderId: string) {
  return unit.one('SELECT * FROM uploaded_delivery_files WHERE id=? AND order_id=?', [id, orderId]);
}

export async function softDeleteUploadedDeliveryFile(unit: SqlUnit, id: string) {
  return unit.update('uploaded_delivery_files', 'id', id, {
    deleted_at: new Date(),
    updated_at: new Date(),
  });
}

export async function findDeliveryItemsByOrderAndVersion(
  unit: SqlUnit,
  orderId: string,
  version: number,
) {
  return unit.rows(
    'SELECT i.* FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE d.order_id=? AND d.version=? ORDER BY i.position',
    [orderId, version],
  );
}

export async function hasDeliveryItemForAlbumPhoto(unit: SqlUnit, photoId: string) {
  return !!(await unit.one('SELECT id FROM delivery_items WHERE album_photo_id=?', [photoId]));
}

export async function markDeliveryAccepted(unit: SqlUnit, orderId: string, version: number) {
  return unit.execute(
    'UPDATE deliveries SET accepted_at=UTC_TIMESTAMP(3) WHERE order_id=? AND version=?',
    [orderId, version],
  );
}

export async function isUploadedFileInDeliveryVersion(
  unit: SqlUnit,
  fileId: string,
  orderId: string,
  version: number,
) {
  return !!(await unit.one(
    'SELECT p.id FROM uploaded_delivery_files p JOIN delivery_items i ON i.uploaded_file_id=p.id JOIN deliveries d ON d.id=i.delivery_id WHERE p.id=? AND p.order_id=? AND p.deleted_at IS NULL AND d.version=?',
    [fileId, orderId, version],
  ));
}

export async function isAlbumPhotoInDeliveryVersion(
  unit: SqlUnit,
  photoId: string,
  albumId: string,
  orderId: string,
  version: number,
) {
  return !!(await unit.one(
    'SELECT p.id FROM album_photos p JOIN delivery_items i ON i.album_photo_id=p.id JOIN deliveries d ON d.id=i.delivery_id WHERE p.id=? AND p.album_id=? AND d.order_id=? AND d.version=?',
    [photoId, albumId, orderId, version],
  ));
}
