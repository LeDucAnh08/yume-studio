import { integer, readJson, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { paymentProviderConfig, paymentSimulationEnabled } from '../payments/payments.dto';
import { loadPrintOrderRelations } from './printOrders.repository';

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

export const PRINT_STATUS_TRANSITIONS: Record<PrintOrderStatus, readonly PrintOrderStatus[]> = {
  awaiting_payment: ['cancelled'],
  paid: ['received', 'checking_file', 'issue', 'cancelled'],
  received: ['checking_file', 'printing', 'issue', 'cancelled'],
  checking_file: ['printing', 'issue', 'cancelled'],
  printing: ['framing', 'packing', 'issue'],
  framing: ['packing', 'issue'],
  packing: ['shipping', 'delivered', 'issue'],
  shipping: ['delivered', 'issue'],
  delivered: ['completed', 'issue'],
  issue: ['received', 'checking_file', 'printing', 'framing', 'packing', 'shipping', 'cancelled'],
  completed: [],
  cancelled: [],
};

/** Kiểm tra người dùng có vai trò quản trị viên hay không. */
const isAdmin = (a: SqlActor) => a.roles.some((r) => r === 1);
/** Kiểm tra người dùng có vai trò quản trị viên hoặc Sale hay không. */
const isStaff = (a: SqlActor) => a.roles.some((r) => [1, 7].includes(r));

/** Chuyển đổi bản ghi thanh toán đơn in sang DTO kèm trạng thái và mã VietQR. */
export async function sqlPrintPaymentDto(unit: SqlUnit, row: Record<string, any>) {
  let active = false;
  let sandboxUi = false;
  try {
    const cfg = paymentProviderConfig();
    active =
      cfg.mode === row.mode &&
      cfg.bankCode === row.bank_code &&
      cfg.accountNumber === row.account_number &&
      cfg.bankGateway === row.bank_gateway;
    sandboxUi = paymentSimulationEnabled();
  } catch {
    /* disabled or rotated */
  }
  const status =
    row.status !== 'pending'
      ? row.status
      : !active
        ? 'unavailable'
        : row.expires_at && +new Date(row.expires_at) <= Date.now()
          ? 'expired'
          : 'pending';
  const total = integer(row.amount);
  const received = integer(row.received || 0);
  const amount = Math.max(0, total - received);
  return {
    id: await unit.external('print_payments', String(row.id), 'print_payments'),
    kind: row.kind,
    method: row.method,
    reference: row.reference,
    amount,
    total,
    received,
    bankName: row.bank_name || undefined,
    accountNumber: row.account_number || undefined,
    accountName: row.account_name || undefined,
    expiresAt: row.expires_at,
    paidAt: row.paid_at,
    status,
    demoSimulation: status === 'pending' && sandboxUi,
    qrUrl:
      status === 'pending' && row.bank_code && row.account_number
        ? `https://vietqr.app/img?${new URLSearchParams({
            acc: row.account_number,
            bank: row.bank_code,
            amount: String(amount),
            des: row.reference,
            template: 'qronly',
            holder: row.account_name || '',
          })}`
        : null,
  };
}

/** Chuyển đổi bản ghi đơn in cùng các quan hệ liên kết sang DTO chi tiết. */
export async function sqlPrintOrderDto(unit: SqlUnit, order: Record<string, any>, a: SqlActor) {
  const extId = await unit.external('print_orders', String(order.id), 'print_orders');
  const { clientRow, createdByRow, assignedRow, items, history, shipping, payments } =
    await loadPrintOrderRelations(unit, order);

  const ownerMatch = String(order.client_id) === a.sqlId;
  const mappedItems = await Promise.all(
    items.map(async (item) => {
      const extItemId = await unit.external(
        'print_order_items',
        String(item.id),
        'print_order_items',
      );
      return {
        _id: extItemId,
        sourceKind: item.source_kind,
        uploadFile: item.upload_file_id ? String(item.upload_file_id) : null,
        sourcePhotoId: item.source_photo_id || undefined,
        fileName: item.file_name,
        materialId: await unit.external(
          'print_materials',
          String(item.material_id),
          'print_materials',
        ),
        materialName: item.material_name,
        sizeId: await unit.external('print_sizes', String(item.size_id), 'print_sizes'),
        sizeName: item.size_name,
        frameId: await unit.external('print_frames', String(item.frame_id), 'print_frames'),
        frameName: item.frame_name,
        glassId: await unit.external('print_glasses', String(item.glass_id), 'print_glasses'),
        glassName: item.glass_name,
        quantity: item.quantity,
        freeUnits: item.free_units,
        paidUnits: item.paid_units,
        unitPrintPrice: integer(item.unit_print_price),
        unitFramePrice: integer(item.unit_frame_price),
        unitGlassPrice: integer(item.unit_glass_price),
        printSubtotal: integer(item.print_subtotal),
        frameSubtotal: integer(item.frame_subtotal),
        glassSubtotal: integer(item.glass_subtotal),
        giftDiscount: integer(item.gift_discount),
        lineTotal: integer(item.line_total),
        note: item.note || '',
        thumbnailUrl: item.upload_file_id
          ? `/api/print-orders/${extId}/items/${extItemId}/image?size=thumb`
          : '',
        originalUrl: item.upload_file_id
          ? `/api/print-orders/${extId}/items/${extItemId}/image`
          : '',
      };
    }),
  );

  const mappedPayments = await Promise.all(payments.map((p) => sqlPrintPaymentDto(unit, p)));
  for (const payment of mappedPayments)
    payment.demoSimulation = payment.demoSimulation && (ownerMatch || isAdmin(a));
  const activePayment =
    mappedPayments.find((p) => p.kind === 'payment' && p.status === 'pending') || null;
  const status = order.status as PrintOrderStatus;

  return {
    _id: extId,
    orderCode: order.order_code,
    client: clientRow
      ? {
          _id: await unit.external('users', String(clientRow.id), 'users'),
          name: clientRow.name,
          username: clientRow.username,
          email: clientRow.email,
        }
      : undefined,
    createdBy: createdByRow
      ? {
          _id: await unit.external('users', String(createdByRow.id), 'users'),
          name: createdByRow.name,
          username: createdByRow.username,
        }
      : undefined,
    assignedTo: assignedRow
      ? {
          _id: await unit.external('users', String(assignedRow.id), 'users'),
          name: assignedRow.name,
          username: assignedRow.username,
        }
      : null,
    source: order.source,
    albumServiceType: order.album_service_type || undefined,
    sourceOrderId: order.source_order_id
      ? await unit.external(
          'orders',
          String(order.source_order_id),
          order.album_service_type === 'concept' ? 'conceptorders' : 'bookings',
        )
      : null,
    packageName: order.package_name || '',
    status,
    statusLabel: PRINT_STATUS_LABELS[status] || status,
    paymentStatus: order.payment_status,
    pricing: readJson(order.pricing, {}),
    paymentReference: order.payment_reference || undefined,
    studioNote: order.studio_note || '',
    customerNote: order.customer_note || '',
    lockedAt: order.locked_at,
    confirmedAt: order.confirmed_at,
    expiresAt: order.expires_at,
    version: order.version,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    allowedTransitions: isStaff(a) ? PRINT_STATUS_TRANSITIONS[status] || [] : [],
    canManage: isAdmin(a),
    canUpdateStatus: isStaff(a),
    canSupport: isStaff(a),
    canCancel:
      (ownerMatch && ['awaiting_payment', 'paid', 'received'].includes(status)) ||
      (isAdmin(a) &&
        ['awaiting_payment', 'paid', 'received', 'checking_file', 'issue'].includes(status)),
    items: mappedItems,
    statusHistory: history.map((h) => ({
      _id: String(h.id),
      oldStatus: h.old_status,
      newStatus: h.new_status,
      oldStatusLabel: h.old_status
        ? PRINT_STATUS_LABELS[h.old_status as PrintOrderStatus] || h.old_status
        : '',
      newStatusLabel: PRINT_STATUS_LABELS[h.new_status as PrintOrderStatus] || h.new_status,
      updatedByName: h.updated_by_name,
      note: h.note || '',
      trackingCode: h.tracking_code || '',
      at: h.at,
    })),
    shipping: shipping
      ? {
          deliveryMethod: shipping.delivery_method,
          recipientName: shipping.recipient_name,
          phone: shipping.phone,
          address: shipping.address,
          note: shipping.note || '',
          carrier: shipping.carrier || '',
          trackingCode: shipping.tracking_code || '',
          estimatedDeliveryAt: shipping.estimated_delivery_at,
        }
      : null,
    payments: mappedPayments,
    activePayment,
  };
}

/** Chuẩn hóa thông tin quyền lợi ảnh in tặng cho album context của đơn chụp (từ DB hoặc snapshot gói). */
export async function albumContextEntitlementDto(
  unit: SqlUnit,
  entitlement: Record<string, any> | null,
  eligible: boolean,
  printGift: any,
  packageName: string,
  completedAt: Date | null,
) {
  if (entitlement) {
    return {
      id: String(entitlement.id),
      _id: await unit.external(
        'print_gift_entitlements',
        String(entitlement.id),
        'print_gift_entitlements',
      ),
      packageName: entitlement.package_name,
      totalQuantity: Number(entitlement.total_quantity),
      usedQuantity: Number(entitlement.used_quantity),
      sizeId: entitlement.size_id || undefined,
      sizeName: entitlement.size_name || undefined,
      materialId: entitlement.material_id || undefined,
      materialName: entitlement.material_name || undefined,
      includeFrame: !!entitlement.include_frame,
      includeGlass: !!entitlement.include_glass,
      allowCustomConfig: !!entitlement.allow_custom_config,
      extraPrintPrice: integer(entitlement.extra_print_price),
      expiresAt: entitlement.expires_at,
    };
  }
  if (eligible && printGift?.enabled && Number(printGift.quantity) > 0) {
    return {
      packageName,
      totalQuantity: Number(printGift.quantity),
      usedQuantity: 0,
      sizeId: printGift.sizeId,
      sizeName: printGift.sizeName,
      materialId: printGift.materialId,
      materialName: printGift.materialName,
      includeFrame: printGift.includeFrame === true,
      includeGlass: printGift.includeGlass === true,
      allowCustomConfig: printGift.allowCustomConfig === true,
      extraPrintPrice: Number(printGift.extraPrintPrice || 0),
      expiresAt: printGift.validDays
        ? new Date(+(completedAt || new Date()) + Number(printGift.validDays) * 86_400_000)
        : null,
    };
  }
  return null;
}

/** Chuyển đổi bản ghi quyền lợi ảnh in tặng sang DTO. */
export async function printGiftEntitlementDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: await unit.external('print_gift_entitlements', String(row.id), 'print_gift_entitlements'),
    sourceType: row.source_type,
    sourceOrderId: await unit.external(
      'orders',
      String(row.source_order_id),
      row.source_type === 'concept' ? 'conceptorders' : 'bookings',
    ),
    packageName: row.package_name,
    totalQuantity: row.total_quantity,
    usedQuantity: row.used_quantity,
    sizeId: row.size_id || undefined,
    sizeName: row.size_name || undefined,
    materialId: row.material_id || undefined,
    materialName: row.material_name || undefined,
    includeFrame: !!row.include_frame,
    includeGlass: !!row.include_glass,
    allowCustomConfig: !!row.allow_custom_config,
    extraPrintPrice: integer(row.extra_print_price),
    expiresAt: row.expires_at,
  };
}

/** Tạo DTO trả về thông tin tệp ảnh in vừa tải lên. */
export function printUploadedFileDto(
  fileId: string,
  originalName: string,
  stored: { mimeType: string; width: number; height: number; size: number },
) {
  return {
    _id: fileId,
    originalName,
    mimeType: stored.mimeType,
    width: stored.width,
    height: stored.height,
    size: stored.size,
    thumbnailUrl: `/api/print-orders/files/${fileId}?size=thumb`,
    originalUrl: `/api/print-orders/files/${fileId}`,
  };
}
