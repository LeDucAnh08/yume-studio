import api from './api';
import type { User } from '../types';

export type ProposalService = 'yearbook' | 'concept' | 'rental';
export interface SaleProposal {
  _id: string;
  serviceType: ProposalService;
  clientId: string;
  clientName: string;
  version: number;
  status: string;
  payload?: Record<string, unknown>;
  editorState?: Record<string, unknown>;
  previewSummary?: Record<string, unknown>;
  previewFingerprint?: string | null;
  previewError?: string;
  orderPath: string | null;
  updatedAt: string;
  revisions: {
    version: number;
    payload: Record<string, unknown>;
    summary: Record<string, unknown>;
    sentBy: string;
    sentAt: string;
    responseNote?: string;
  }[];
}
const base = '/sales/order-proposals';
export const saleProposalService = {
  list: (page = 1) =>
    api
      .get<{ data: SaleProposal[]; pagination: { total: number } }>(base, { params: { page } })
      .then((r) => r.data),
  get: (id: string) => api.get<{ data: SaleProposal }>(`${base}/${id}`).then((r) => r.data.data),
  customers: (search = '') =>
    api
      .get<{
        data: Pick<User, '_id' | 'name' | 'username'>[];
      }>(`${base}/customers`, { params: { search } })
      .then((r) => r.data.data),
  create: (body: unknown) => api.post<{ data: SaleProposal }>(base, body).then((r) => r.data.data),
  action: (id: string, action: string, body: unknown) =>
    api.post<{ data: SaleProposal }>(`${base}/${id}/${action}`, body).then((r) => r.data.data),
  remove: (id: string, expectedVersion: number) =>
    api.delete(`${base}/${id}`, { data: { expectedVersion } }),
};
export const proposalLabels: Record<string, string> = {
  draft: 'Bản nháp',
  sent: 'Chờ khách xác nhận',
  declined: 'Khách yêu cầu chỉnh sửa',
  confirmed: 'Đã tạo đơn',
  withdrawn: 'Đã thu hồi',
};
export const proposalServiceLabels: Record<ProposalService, string> = {
  yearbook: 'Chụp kỉ yếu',
  concept: 'Chụp concept',
  rental: 'Thuê trang phục',
};
export const saleError = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } }).response?.data?.message ||
  'Chưa xử lý được yêu cầu. Vui lòng thử lại.';
const PREPARATION_KEY = 'yume.sale-preparation.v1';
const draftKeys = ['yume.booking-draft.v4', 'yume-concept-draft-v1', 'yume.rental-draft.v1'];
const legacyDraftKeys = ['yume.booking-draft.v1', 'yume.booking-draft.v2', 'yume.booking-draft.v3'];
export function getSalePreparation(): {
  actorId: string;
  clientId: string;
  clientName: string;
  serviceType: ProposalService;
  proposalId?: string;
  version?: number;
} | null {
  try {
    const context = JSON.parse(sessionStorage.getItem(PREPARATION_KEY) || 'null');
    const user = JSON.parse(localStorage.getItem('user') || 'null') as User | null;
    return context &&
      user &&
      user._id === context.actorId &&
      user.roles.some((r) => [0, 1, 7].includes(r))
      ? context
      : null;
  } catch {
    return null;
  }
}
export function startSalePreparation(
  user: User,
  client: { _id: string; name?: string },
  serviceType: ProposalService,
  proposal?: SaleProposal,
) {
  clearSalePreparationSession();
  const editorState = proposal?.editorState;
  for (const key of draftKeys) {
    sessionStorage.removeItem(key);
    if (editorState?.[key]) {
      sessionStorage.setItem(
        key,
        JSON.stringify({ ...(editorState[key] as object), ownerId: user._id }),
      );
    }
  }
  legacyDraftKeys.forEach((key) => sessionStorage.removeItem(key));
  sessionStorage.setItem(
    PREPARATION_KEY,
    JSON.stringify({
      actorId: user._id,
      clientId: client._id,
      clientName: client.name || '',
      serviceType,
      proposalId: proposal?._id,
      version: proposal?.version,
    }),
  );
  return serviceType === 'yearbook'
    ? '/sales/prepare/yearbook'
    : serviceType === 'rental'
      ? '/sales/prepare/rental'
      : '/concept-booking';
}
export const stopSalePreparation = () => {
  clearSalePreparationSession();
};
export function clearSalePreparationSession() {
  if (sessionStorage.getItem(PREPARATION_KEY))
    [...draftKeys, ...legacyDraftKeys].forEach((key) => sessionStorage.removeItem(key));
  sessionStorage.removeItem(PREPARATION_KEY);
  Object.keys(sessionStorage)
    .filter((key) => key.startsWith('yume.sale-drafts.'))
    .forEach((key) => sessionStorage.removeItem(key));
}
// A preparation belongs to this document. A new load must not resume an abandoned form.
try {
  clearSalePreparationSession();
} catch {
  // Keep the application available when browser storage is disabled.
}
export async function savePreparedProposal(serviceType: ProposalService, payload: unknown) {
  const context = getSalePreparation();
  if (!context || context.serviceType !== serviceType)
    throw new Error('Hãy chọn khách hàng và dịch vụ tại Yêu cầu đặt hộ.');
  const editorState = Object.fromEntries(
    draftKeys.map((key) => [key, JSON.parse(sessionStorage.getItem(key) || 'null')]),
  );
  return context.proposalId
    ? saleProposalService.action(context.proposalId, 'save', {
        expectedVersion: context.version,
        payload,
        editorState,
      })
    : saleProposalService.create({ clientId: context.clientId, serviceType, payload, editorState });
}
