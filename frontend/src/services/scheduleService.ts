import api from './api';
import type {
  ApiResponse,
  PaginatedApiResponse,
  PaginatedResponse,
  PublicScheduleResponse,
  Schedule,
  ScheduleResponse,
} from '../types';

export interface PersonalSchedule {
  _id: string;
  shootDate: string;
  startTime?: string;
  endTime?: string;
  location: string;
  status: Schedule['status'];
  notes: string;
  service: 'concept' | 'yearbook';
  title: string;
  role: 'lead' | 'support';
  workflowBooking?: string;
  conceptOrder?: string;
}

export const scheduleService = {
  myCalendar: (from: string, to: string, signal?: AbortSignal) =>
    api
      .get<ApiResponse<PersonalSchedule[]>>('/schedules/mine/calendar', {
        params: { from, to },
        signal,
      })
      .then((r) => r.data.data),
  photographerCalendar: (photographerId: string, from: string, to: string, signal?: AbortSignal) =>
    api
      .get<
        ApiResponse<PersonalSchedule[]>
      >(`/schedules/photographer/${encodeURIComponent(photographerId)}/calendar`, { params: { from, to }, signal })
      .then((r) => r.data.data),
  getAll: (params?: Record<string, string | number>) =>
    api
      .get<PaginatedApiResponse<ScheduleResponse>>('/schedules', { params })
      .then(
        (r) => ({ data: r.data.data, ...r.data.pagination }) as PaginatedResponse<ScheduleResponse>,
      ),
  getByCustomer: (customer: string) =>
    api
      .get<ApiResponse<ScheduleResponse | null>>(`/schedules/customer/${customer}`)
      .then((r) => r.data.data),
  /** Self-entry requires both an account session and the class access token. */
  getPublicByCustomer: (customer: string, access: string) =>
    api
      .get<
        ApiResponse<PublicScheduleResponse | null>
      >(`/public/schedules/customer/${customer}`, { params: { access } })
      .then((r) => r.data.data),
  getOne: (id: string) =>
    api.get<ApiResponse<ScheduleResponse>>(`/schedules/${id}`).then((r) => r.data.data),
  create: (data: Partial<Schedule>) =>
    api.post<ApiResponse<ScheduleResponse>>('/schedules', data).then((r) => r.data.data),
  update: (id: string, data: Partial<Schedule>) =>
    api.put<ApiResponse<ScheduleResponse>>(`/schedules/${id}`, data).then((r) => r.data.data),
  remove: (id: string) => api.delete<ApiResponse<null>>(`/schedules/${id}`).then((r) => r.data),
  downloadContract: async (id: string, filename: string) => {
    const res = await api.get(`/schedules/${id}/contract`, { responseType: 'blob' });
    const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `hop-dong-${filename}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  },
};
