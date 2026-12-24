import api from './api';
import type {
  ApiResponse,
  Feedback,
  FeedbackResponse,
  PaginatedApiResponse,
  PaginatedResponse,
} from '../types';

export interface FeedbackListResponse extends PaginatedResponse<FeedbackResponse> {
  totalRead: number;
  totalUnread: number;
}

export interface FeedbackSubmitPayload {
  customer?: string;
  phone?: string;
  crewFeedback: { rating: number; description?: string };
  albumFeedback: { rating: number; description?: string };
  content?: string;
  suggestion?: string;
  rating?: number;
  comment?: string;
  targetType?: 'studio' | 'package' | 'concept';
  targetId?: string;
  targetName?: string;
  imageUrl?: string;
}

export const feedbackService = {
  getAll: (params?: Record<string, string | number>) =>
    api
      .get<PaginatedApiResponse<FeedbackResponse>>('/feedbacks', { params })
      .then(
        (r) => ({ data: r.data.data, ...r.data.pagination }) as unknown as FeedbackListResponse,
      ),
  markRead: (id: string, isRead = true) =>
    api.patch<ApiResponse<Feedback>>(`/feedbacks/${id}/read`, { isRead }).then((r) => r.data.data),
  remove: (id: string) => api.delete<ApiResponse<null>>(`/feedbacks/${id}`).then((r) => r.data),
  update: (id: string, data: { isPublished?: boolean; displayOrder?: number; isRead?: boolean }) =>
    api.patch<ApiResponse<Feedback>>(`/feedbacks/${id}/read`, data).then((r) => r.data.data),
  create: (data: Record<string, unknown>) =>
    api.post<ApiResponse<FeedbackResponse>>('/feedbacks', data).then((r) => r.data.data),
  edit: (id: string, data: Record<string, unknown>) =>
    api.put<ApiResponse<FeedbackResponse>>(`/feedbacks/${id}`, data).then((r) => r.data.data),
  uploadImage: async (file: File) => {
    const form = new FormData();
    form.append('image', file);
    return api
      .post<ApiResponse<{ url: string }>>('/public/feedback/upload-image', form)
      .then((r) => r.data.data.url);
  },
  published: () =>
    api.get<ApiResponse<FeedbackResponse[]>>('/public/feedbacks').then((r) => r.data.data),
  submit: (data: FeedbackSubmitPayload) =>
    api.post<ApiResponse<{ _id: string }>>('/public/feedback', data).then((r) => r.data.data),
};
