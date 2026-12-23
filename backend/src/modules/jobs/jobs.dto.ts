import type { SqlUnit } from '../../mysql/database';
import { findOrderServiceType } from './jobs.repository';

export type AlbumOperationProgress = {
  phase: 'queued' | 'scanning' | 'saving' | 'done';
  percent: number | null;
  foldersDone?: number;
  foldersTotal?: number;
  photosFound?: number;
  photosDone?: number;
  photosTotal?: number;
};

/** Phân tích tiến độ có cấu trúc từ trạng thái và thông điệp hiện hành của tác vụ đồng bộ. */
export function parseOperationProgress(
  status: string,
  message: string,
): AlbumOperationProgress | null {
  if (status === 'pending') return { phase: 'queued', percent: null };
  if (status === 'succeeded') return { phase: 'done', percent: 100 };
  if (status !== 'running') return null;
  const savingMatch = message.match(/^Đang lưu ảnh vào album · (\d+)\/(\d+) ảnh \((\d+)%\)$/);
  if (savingMatch) {
    return {
      phase: 'saving',
      percent: Math.min(100, Number(savingMatch[3])),
      photosDone: Number(savingMatch[1]),
      photosTotal: Number(savingMatch[2]),
    };
  }
  const foldersMatch = message.match(/^Đang quét Google Drive · (\d+)\/(\d+) thư mục · (\d+) ảnh$/);
  if (foldersMatch) {
    return {
      phase: 'scanning',
      percent: null,
      foldersDone: Number(foldersMatch[1]),
      foldersTotal: Number(foldersMatch[2]),
      photosFound: Number(foldersMatch[3]),
    };
  }
  const singleMatch = message.match(/^Đang quét Google Drive · (\d+) ảnh$/);
  if (singleMatch) {
    return {
      phase: 'scanning',
      percent: null,
      photosFound: Number(singleMatch[1]),
    };
  }
  return { phase: 'scanning', percent: null };
}

/** Chuyển đổi bản ghi background_operations sang DTO API kèm external ID của operation và order. */
export async function operationDto(unit: SqlUnit, row: Record<string, any>) {
  const order = await findOrderServiceType(unit, row.order_id);
  const message = row.message || '';
  return {
    id: await unit.external('background_operations', row.id, 'backgroundoperations'),
    service: order!.service_type,
    orderId: await unit.external(
      'orders',
      row.order_id,
      order!.service_type === 'yearbook' ? 'bookings' : 'conceptorders',
    ),
    status: row.status,
    message,
    progress: parseOperationProgress(row.status, message),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

/** Tạo DTO báo cáo trạng thái mode xử lý nền, worker heartbeat và thống kê các queue. */
export function jobsHealthDto(
  mode: string,
  workerSeenAt: Date | null,
  queues: { name: string; counts: Record<string, number> }[],
) {
  return {
    mode,
    workerSeenAt,
    queues,
  };
}
