import type { SqlUnit } from '../../mysql/database';
import { classDto } from '../staff/staffData.service';
import { findFeedbackClassById } from './feedback.repository';

/** Chuyển đổi bản ghi đánh giá từ cơ sở dữ liệu sang DTO phản hồi API. */
export async function feedbackDto(unit: SqlUnit, row: Record<string, any>) {
  const cls = row.class_id ? await findFeedbackClassById(unit, row.class_id) : null;
  return {
    _id: await unit.external('feedback', row.id, 'feedbacks'),
    customer: cls ? await classDto(unit, cls) : null,
    phone: row.phone,
    crewFeedback: row.crew_rating
      ? { rating: row.crew_rating, description: row.crew_description }
      : undefined,
    albumFeedback: row.album_rating
      ? { rating: row.album_rating, description: row.album_description }
      : undefined,
    rating: row.rating,
    comment: row.comment,
    content: row.content,
    suggestion: row.suggestion,
    targetType: row.target_type || 'studio',
    targetId: row.target_id || '',
    targetName: row.target_name || '',
    imageUrl: row.image_url || '',
    isPublished: !!row.is_published,
    displayOrder: Number(row.display_order || 0),
    isRead: !!row.is_read,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
