import api from './api';
import type { ApiResponse, PrintGiftConfig } from '../types';

export type PrintCatalogKind = 'materials' | 'sizes' | 'frames' | 'glasses' | 'products';

export interface PrintCatalogOption {
  _id: string;
  name: string;
  imageUrl?: string;
  extraPrice: number;
  active: boolean;
  displayOrder: number;
  widthCm?: number;
  heightCm?: number;
}

export interface PrintProductOption {
  _id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  basePrice: number;
  defaultMaterial?: string | null;
  defaultSize?: string | null;
  defaultFrame?: string | null;
  defaultGlass?: string | null;
  active: boolean;
  displayOrder: number;
}

export interface PrintCatalogData {
  materials: PrintCatalogOption[];
  sizes: PrintCatalogOption[];
  frames: PrintCatalogOption[];
  glasses: PrintCatalogOption[];
  products: PrintProductOption[];
}

export interface PrintUploadFileDto {
  _id: string;
  originalName: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  thumbnailUrl: string;
  originalUrl: string;
}

export interface AlbumPrintPhotoCandidate {
  id: string;
  sourceKind: 'album_local' | 'album_drive';
  fileName: string;
  width?: number;
  height?: number;
  thumbnailUrl: string;
}

export interface PrintGiftEntitlementDto extends PrintGiftConfig {
  _id?: string;
  sourceType?: 'yearbook' | 'concept';
  sourceOrderId?: string;
  packageName: string;
  totalQuantity: number;
  usedQuantity: number;
  expiresAt?: string | null;
}

export interface AlbumPrintContext {
  sourceType: 'yearbook' | 'concept';
  sourceOrderId: string;
  packageName: string;
  eligible: boolean;
  blockReason: string;
  printGift?: PrintGiftConfig;
  entitlement?: PrintGiftEntitlementDto | null;
  photos: AlbumPrintPhotoCandidate[];
}

export interface PrintQuoteItemInput {
  sourceKind: 'upload' | 'album_drive' | 'album_local';
  uploadFileId?: string;
  sourcePhotoId?: string;
  fileName: string;
  materialId: string;
  sizeId: string;
  frameId: string;
  glassId: string;
  quantity: number;
  note?: string;
}

export interface PrintQuoteResult {
  items: Array<
    PrintQuoteItemInput & {
      materialName: string;
      sizeName: string;
      frameName: string;
      glassName: string;
      freeUnits: number;
      paidUnits: number;
      unitPrintPrice: number;
      unitFramePrice: number;
      unitGlassPrice: number;
      printSubtotal: number;
      frameSubtotal: number;
      glassSubtotal: number;
      giftDiscount: number;
      lineTotal: number;
    }
  >;
  remainingGiftBefore: number;
  freeImagesUsed: number;
  remainingGiftAfter: number;
  extraImagesCount: number;
  printSubtotal: number;
  frameSubtotal: number;
  glassSubtotal: number;
  shippingFee: number;
  giftDiscount: number;
  extraFee: number;
  totalAmount: number;
  totalToPay: number;
  totalCopies: number;
  totalItems: number;
  giftExpired: boolean;
}

export type PrintOrderStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'received'
  | 'checking_file'
  | 'printing'
  | 'framing'
  | 'packing'
  | 'shipping'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'issue';

export const PRINT_STATUS_LABELS: Record<PrintOrderStatus, string> = {
  awaiting_payment: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  received: 'Đã tiếp nhận',
  checking_file: 'Đang kiểm tra file',
  printing: 'Đang in',
  framing: 'Đang gia công khung/kính',
  packing: 'Đang đóng gói',
  shipping: 'Đang vận chuyển',
  delivered: 'Đã giao',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
  issue: 'Có vấn đề cần xử lý',
};

export interface PrintOrderDto {
  _id: string;
  orderCode: string;
  client?: { _id: string; name?: string; username: string; email?: string };
  createdBy?: { _id: string; name?: string; username: string };
  assignedTo?: { _id: string; name?: string; username: string } | null;
  source: 'standalone' | 'album';
  albumServiceType?: 'yearbook' | 'concept';
  sourceOrderId?: string | null;
  packageName?: string;
  status: PrintOrderStatus;
  statusLabel: string;
  paymentStatus: 'unpaid' | 'pending' | 'paid' | 'free' | 'refunded' | 'partial_refund';
  paymentMethod?: string | null;
  pricing: {
    printSubtotal: number;
    frameSubtotal: number;
    glassSubtotal: number;
    shippingFee: number;
    giftDiscount: number;
    extraFee: number;
    totalAmount: number;
    totalToPay: number;
    freeImagesUsed: number;
    extraImagesCount: number;
    totalCopies: number;
    totalItems: number;
  };
  paymentReference?: string;
  studioNote: string;
  customerNote: string;
  expiresAt?: string | null;
  confirmedAt?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  allowedTransitions: PrintOrderStatus[];
  canManage: boolean;
  canUpdateStatus?: boolean;
  canSupport: boolean;
  canCancel: boolean;
  items: Array<
    PrintQuoteResult['items'][number] & {
      _id: string;
      thumbnailUrl: string;
      originalUrl: string;
    }
  >;
  statusHistory: Array<{
    _id: string;
    oldStatus: string;
    newStatus: string;
    oldStatusLabel: string;
    newStatusLabel: string;
    updatedByName?: string;
    note?: string;
    trackingCode?: string;
    at: string;
  }>;
  shipping?: {
    deliveryMethod: 'delivery' | 'pickup';
    recipientName: string;
    phone: string;
    address: string;
    note?: string;
    carrier?: string;
    trackingCode?: string;
    estimatedDeliveryAt?: string | null;
  } | null;
  payments: Array<{
    id: string;
    kind: 'payment' | 'refund';
    method: string;
    reference: string;
    amount: number;
    total: number;
    received: number;
    bankName?: string;
    accountNumber?: string;
    accountName?: string;
    expiresAt?: string;
    paidAt?: string;
    status: 'pending' | 'paid' | 'void' | 'refunded' | 'expired' | 'unavailable';
    demoSimulation?: boolean;
    qrUrl?: string | null;
  }>;
  activePayment?: PrintOrderDto['payments'][number] | null;
}

export const printApiError = (error: unknown, fallback = 'Không thể xử lý yêu cầu.') =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export const printService = {
  getCatalog: (includeInactive = false) =>
    api
      .get<ApiResponse<PrintCatalogData>>('/print-catalog', {
        params: includeInactive ? { includeInactive: 'true' } : undefined,
      })
      .then((r) => r.data.data),

  uploadCatalogImage: (file: File) => {
    const form = new FormData();
    form.append('image', file, file.name);
    return api
      .post<ApiResponse<{ url: string }>>('/print-catalog/upload-image', form)
      .then((r) => r.data.data);
  },

  createCatalogItem: (kind: PrintCatalogKind, body: Record<string, unknown>) =>
    api
      .post<ApiResponse<{ _id?: string } & Record<string, unknown>>>(`/print-catalog/${kind}`, body)
      .then((r) => r.data.data),

  updateCatalogItem: (kind: PrintCatalogKind, id: string, body: Record<string, unknown>) =>
    api
      .put<
        ApiResponse<{ _id?: string } & Record<string, unknown>>
      >(`/print-catalog/${kind}/${id}`, body)
      .then((r) => r.data.data),

  deleteCatalogItem: (kind: PrintCatalogKind, id: string) =>
    api
      .delete<
        ApiResponse<{ _id?: string } & Record<string, unknown>>
      >(`/print-catalog/${kind}/${id}`)
      .then((r) => r.data.data),

  uploadFiles: (files: File[]) => {
    const form = new FormData();
    for (const file of files) {
      form.append('photos', file, file.name);
    }
    return api
      .post<ApiResponse<PrintUploadFileDto[]>>('/print-orders/files', form)
      .then((r) => r.data.data);
  },

  deleteFile: (fileId: string) => api.delete(`/print-orders/files/${fileId}`).then(() => undefined),

  fetchProtectedBlob: (url: string, signal?: AbortSignal) => {
    const clean = url.startsWith('/api/') ? url.slice(4) : url;
    return api.get<Blob>(clean, { responseType: 'blob', signal }).then((r) => r.data);
  },

  getMyEntitlements: (clientId?: string) =>
    api
      .get<ApiResponse<PrintGiftEntitlementDto[]>>('/print-orders/entitlements/me', {
        params: clientId ? { clientId } : undefined,
      })
      .then((r) => r.data.data),

  getAlbumContext: (sourceType: 'yearbook' | 'concept', sourceOrderId: string) =>
    api
      .get<
        ApiResponse<AlbumPrintContext>
      >(`/print-orders/albums/${sourceType}/${encodeURIComponent(sourceOrderId)}/context`)
      .then((r) => r.data.data),

  quote: (payload: Record<string, unknown>) =>
    api
      .post<ApiResponse<PrintQuoteResult>>('/print-orders/quote', payload)
      .then((r) => r.data.data),

  createOrder: (payload: Record<string, unknown>, idempotencyKey: string) =>
    api
      .post<ApiResponse<PrintOrderDto>>('/print-orders', payload, {
        headers: { 'Idempotency-Key': idempotencyKey },
      })
      .then((r) => r.data.data),

  listOrders: (params?: Record<string, string | number | undefined>) =>
    api
      .get<
        ApiResponse<{
          items: PrintOrderDto[];
          total: number;
          page: number;
          limit: number;
          totalPages: number;
        }>
      >('/print-orders', { params })
      .then((r) => r.data.data),

  getOrder: (id: string) =>
    api
      .get<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}`)
      .then((r) => r.data.data),

  updateStatus: (id: string, body: Record<string, unknown>) =>
    api
      .patch<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}/status`, body)
      .then((r) => r.data.data),

  cancelOrder: (id: string, reason?: string) =>
    api
      .post<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}/cancel`, {
        reason,
      })
      .then((r) => r.data.data),

  reconcileOrder: (id: string, body: { method?: string; note: string }) =>
    api
      .post<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}/reconcile`, body)
      .then((r) => r.data.data),

  refundOrder: (id: string, body: { amount?: number; note: string }) =>
    api
      .post<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}/refund`, body)
      .then((r) => r.data.data),

  addNote: (id: string, note: string) =>
    api
      .post<ApiResponse<PrintOrderDto>>(`/print-orders/${encodeURIComponent(id)}/note`, { note })
      .then((r) => r.data.data),
};
