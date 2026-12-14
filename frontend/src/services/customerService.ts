import api from './api';
import type { ApiResponse, Customer, PaginatedApiResponse, PaginatedResponse } from '../types';
import type { WorkflowMember } from './bookingWorkflowService';

export * from '../utils/classCrmConstants';

export interface ClassStudents {
  source: 'booking' | 'legacy';
  students: Array<
    Pick<
      WorkflowMember,
      | '_id'
      | 'name'
      | 'gender'
      | 'contact'
      | 'height'
      | 'weight'
      | 'pantsSize'
      | 'shirtSize'
      | 'notes'
    >
  >;
}

export type CustomerListResponse = PaginatedResponse<Customer> & {
  stageCounts?: Record<string, number>;
  schools?: string[];
};

export const customerService = {
  getAll: (params?: Record<string, string | number>) =>
    api
      .get<PaginatedApiResponse<Customer>>('/customers', { params })
      .then((r) => ({ data: r.data.data, ...r.data.pagination }) as CustomerListResponse),
  getOne: (id: string) =>
    api.get<ApiResponse<Customer>>(`/customers/${id}`).then((r) => r.data.data),
  getStudents: (id: string) =>
    api.get<ApiResponse<ClassStudents>>(`/customers/${id}/students`).then((r) => r.data.data),
  create: (data: Record<string, unknown>) =>
    api.post<ApiResponse<Customer>>('/customers', data).then((r) => r.data.data),
  update: (id: string, data: Record<string, unknown>) =>
    api.put<ApiResponse<Customer>>(`/customers/${id}`, data).then((r) => r.data.data),
  remove: (id: string) => api.delete<ApiResponse<null>>(`/customers/${id}`).then((r) => r.data),
  updateStage: (id: string, data: Record<string, unknown>) =>
    api.post<ApiResponse<Customer>>(`/customers/${id}/stage`, data).then((r) => r.data.data),
  addNote: (id: string, note: string) =>
    api.post<ApiResponse<Customer>>(`/customers/${id}/notes`, { note }).then((r) => r.data.data),
  createFolder: (id: string, data?: { driveFolderUrl?: string; driveFolderId?: string }) =>
    api.post<ApiResponse<Customer>>(`/customers/${id}/folder`, data || {}).then((r) => r.data.data),
  createContract: (id: string, data: Record<string, unknown>) =>
    api.post<ApiResponse<Customer>>(`/customers/${id}/contract`, data).then((r) => r.data.data),
  getFeedbackLink: (id: string) =>
    api
      .get<ApiResponse<{ token: string; url: string }>>(`/customers/${id}/feedback-link`)
      .then((r) => r.data.data),
  getPublicLink: (id: string) =>
    api
      .get<ApiResponse<{ token: string }>>(`/customers/${id}/public-link`)
      .then((r) => r.data.data),
  /** A valid session and class access link are both required. */
  getPublic: (id: string) =>
    api
      .get<ApiResponse<Pick<Customer, '_id' | 'className' | 'school'>>>(`/public/customers/${id}`)
      .then((r) => r.data.data),
  portfolioStats: () =>
    api
      .get<ApiResponse<{ classes: number; schools: number }>>('/public/portfolio-stats')
      .then((r) => r.data.data),
  /** Legacy class lookup, available only after signing in. */
  listPublic: () =>
    api
      .get<ApiResponse<Pick<Customer, '_id' | 'className' | 'school'>[]>>(`/public/customers`)
      .then((r) => r.data.data),
};
