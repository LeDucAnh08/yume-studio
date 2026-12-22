import type { SqlUnit } from '../../mysql/database';
import type { AlbumService } from './albums.repository';
import { externalUploadedDeliveryFileId } from './deliveries.repository';

/** Chuyển đổi bản ghi tệp ảnh hậu kỳ đã tải lên sang DTO trả về cho client. */
export async function uploadDto(
  unit: SqlUnit,
  p: Record<string, any>,
  service: AlbumService = 'concept',
) {
  return {
    id: await externalUploadedDeliveryFileId(unit, p.id),
    source: 'local',
    name: p.name,
    width: p.width,
    height: p.height,
    ...(service === 'concept' ? { available: !p.deleted_at } : {}),
    ...(p.original_photo_id
      ? { originalPhotoId: await unit.external('album_photos', p.original_photo_id) }
      : {}),
  };
}

/** Parse chuỗi JSON drive_metadata của ảnh Drive nếu giá trị đầu vào ở dạng string. */
export function parseDrivePhotoMetadata(driveMetadata: unknown) {
  return typeof driveMetadata === 'string' ? JSON.parse(driveMetadata) : driveMetadata;
}
