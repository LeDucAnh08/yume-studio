import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  entityId,
  integer,
  json,
  mapWithConcurrency,
  readJson,
  readSql,
  runThrottledExpiry,
  SqlProblem,
  SqlProblem as WorkflowProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import { deliveryFile, type DriveImage, readDriveImage } from '../albums/albumTransport';
import { paymentProviderConfig } from '../payments/payments.dto';
import { loadSqlPrintCatalogLookup } from './printCatalog.service';
import { calculatePrintQuote, type QuoteItemInput } from './printPricing';
import { removePrintFiles, storePrintImageBuffer } from './printStorage';
import { yearbookQuote } from '../yearbook/yearbook.repository';
import {
  albumContextEntitlementDto,
  PRINT_STATUS_LABELS,
  PRINT_STATUS_TRANSITIONS,
  printGiftEntitlementDto,
  printUploadedFileDto,
  sqlPrintOrderDto,
  sqlPrintPaymentDto,
  type PrintOrderStatus,
} from './printOrders.dto';
import {
  decrementPrintGiftEntitlementUsed,
  ensureFinanceCategory,
  externalAlbumPhotoId,
  externalOrderId,
  externalPrintUploadedFileId,
  externalUploadedDeliveryFileId,
  externalUploadedDeliveryFileKey,
  findActiveClientForUpdate,
  findActiveOrderItemByUploadFileId,
  findActivePrintUploadedFileById,
  findActivePrintUploadedFileForUpdate,
  findAlbumByOrderAndService,
  findAlbumPhotoById,
  findAvailableAlbumPhotoById,
  findConceptOrderByOrderId,
  findDeliveryByOrderAndVersion,
  findExpiredAwaitingPrintOrderForUpdate,
  findOpenRevisionRequest,
  findOrderByIdAndService,
  findPaidConceptBalanceRequest,
  findPendingConceptPaymentRequest,
  findPendingPrintPaymentForUpdate,
  findPrintGiftEntitlementById,
  findPrintGiftEntitlementBySource,
  findPrintGiftEntitlementQuotaForUpdate,
  findPrintGiftEntitlementUsedForUpdate,
  findPrintOrderByCheckoutKeyForUpdate,
  findPrintOrderById,
  findPrintOrderByIdForUpdate,
  findPrintOrderItemByOrderAndId,
  findPrintPaymentByReferenceForUpdate,
  findPrintShippingForUpdate,
  findPrintUploadedFileByIdAny,
  findUploadedDeliveryFileById,
  findYearbookOrderByOrderId,
  incrementPrintGiftEntitlementUsed,
  insertFinanceTransaction,
  insertPrintGiftEntitlement,
  insertPrintOrder,
  insertPrintOrderItem,
  insertPrintOrderStatusHistory,
  insertPrintPayment,
  insertPrintShippingInformation,
  insertPrintUploadedFile,
  linkSepayReceiptToPrintOrder,
  listDeliveryItemsByDeliveryId,
  listExpiredAwaitingPrintOrderIds,
  listPrintGiftEntitlementsByClient,
  listPrintOrderStatusHistoryForUpdate,
  queryPrintOrders,
  resolveAlbumPhotoId,
  resolveOrderId,
  resolvePrintOptionId,
  resolvePrintOrderId,
  resolvePrintOrderItemId,
  resolvePrintUploadedFileId,
  resolveUploadedDeliveryFileId,
  resolveUserId,
  sumOrderNetPayments,
  sumPaidPrintPayments,
  sumRefundPrintPayments,
  updatePrintOrder,
  updatePrintPayment,
  updatePrintShippingInformation,
  updatePrintUploadedFile,
  updateSepayReceipt,
  voidPendingPrintPayments,
} from './printOrders.repository';

export { sqlPrintOrderDto, sqlPrintPaymentDto, type PrintOrderStatus };

const PRINT_PAYMENT_HOLD_MS = 30 * 60_000;

/** Kiểm tra người dùng có vai trò quản trị viên hay không. */
const isAdmin = (a: SqlActor) => a.roles.some((r) => r === 1);
/** Kiểm tra người dùng có vai trò quản trị viên hoặc Sale hay không. */
const isStaff = (a: SqlActor) => a.roles.some((r) => [1, 7].includes(r));

/** Tạo hash SHA-256 từ JSON payload để đối chiếu idempotency. */
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Validate, trim và giới hạn độ dài chuỗi đầu vào; ném lỗi 400 nếu không hợp lệ. */
const text = (value: unknown, max: number, required = true) => {
  if (typeof value !== 'string') {
    if (!required && (value === undefined || value === null)) return '';
    throw new SqlProblem(400, 'Dữ liệu văn bản không hợp lệ.');
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw new SqlProblem(400, 'Thiếu thông tin bắt buộc.');
  if (trimmed.length > max) throw new SqlProblem(400, `Nội dung tối đa ${max} ký tự.`);
  return trimmed;
};

/** Chuẩn hóa và kiểm tra định dạng số điện thoại nhận hàng. */
const phoneText = (value: unknown) => {
  const clean = text(value, 30, true).replace(/\s+/g, '');
  if (!/^(?:\+?84|0)\d{8,11}$/.test(clean)) {
    throw new SqlProblem(400, 'Số điện thoại nhận hàng không hợp lệ.');
  }
  return clean;
};

/** Sinh mã đơn in ảnh duy nhất theo ngày và chuỗi ngẫu nhiên. */
const createOrderCode = () => {
  const day = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10).replace(/-/g, '');
  return `IN-${day}-${randomBytes(3).toString('hex').toUpperCase()}`;
};

/** Thực thi hàm tính giá và chuyển đổi lỗi nghiệp vụ sang SqlProblem. */
function wrapQuoteError<T>(work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof WorkflowProblem) throw new SqlProblem(error.status, error.message);
    throw error;
  }
}

/** Kiểm tra điều kiện, tải danh sách ảnh final và đồng bộ quyền lợi ảnh in tặng từ album đơn chụp. */
async function getSqlAlbumPrintContext(
  unit: SqlUnit,
  sourceType: 'yearbook' | 'concept',
  rawOrderId: string,
  a: SqlActor,
  writeEntitlement: boolean,
) {
  const collection = sourceType === 'yearbook' ? 'bookings' : 'conceptorders';
  const orderId = await resolveOrderId(unit, rawOrderId, collection);
  const order = await findOrderByIdAndService(unit, orderId, sourceType);
  if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn chụp.');
  if (String(order.client_id) !== a.sqlId && !isStaff(a)) {
    throw new SqlProblem(403, 'Không có quyền truy cập đơn chụp này.');
  }

  const album = await findAlbumByOrderAndService(unit, orderId, sourceType);
  let packageId = '';
  let packageName = '';
  let printGift: any;
  let blockReason = '';
  let version = 0;
  let completedAt: Date | null = null;

  if (sourceType === 'yearbook') {
    const yb = await findYearbookOrderByOrderId(unit, orderId);
    if (!yb) throw new SqlProblem(404, 'Không tìm thấy đơn chụp kỷ yếu.');
    packageId = String(yb.package_id);
    const snap = readJson<Record<string, any>>(yb.package_snapshot, {});
    packageName = snap.name || 'Gói kỷ yếu';
    printGift = snap.printGift;

    const { current: quote } = await yearbookQuote(unit, orderId);
    const payRow = await sumOrderNetPayments(unit, orderId);
    const paidInFull =
      quote && integer(quote.total) > 0 && integer(payRow?.net || 0) >= integer(quote.total);
    const selectionDone =
      !album || !['draft', 'selecting', 'awaiting_extra'].includes(album.status);
    const openRevision = await findOpenRevisionRequest(unit, orderId);
    version = Number(yb.delivery_version || 0);
    completedAt = yb.accepted_at ? new Date(yb.accepted_at) : null;
    if (!paidInFull) blockReason = 'Cần thanh toán đầy đủ trước khi chọn ảnh in.';
    else if (!selectionDone) blockReason = 'Cần hoàn tất chọn ảnh trong album trước khi in.';
    else if (!['accepted', 'completed'].includes(yb.lifecycle) || openRevision || version <= 0)
      blockReason = 'Chỉ được chọn ảnh in sau khi hoàn tất feedback và nghiệm thu ảnh final.';
  } else {
    const co = await findConceptOrderByOrderId(unit, orderId);
    if (!co) throw new SqlProblem(404, 'Không tìm thấy đơn chụp concept.');
    packageId = String(co.concept_id);
    const snap = readJson<Record<string, any>>(co.snapshot, {});
    packageName = snap.name || 'Gói concept';
    printGift = snap.printGift;

    const balancePaid = await findPaidConceptBalanceRequest(unit, orderId);
    const pendingPay = await findPendingConceptPaymentRequest(unit, orderId);
    version = Number(album?.delivery_version || 0);
    completedAt = album?.updated_at ? new Date(album.updated_at) : null;
    if (!balancePaid || pendingPay) blockReason = 'Cần thanh toán đầy đủ trước khi chọn ảnh in.';
    else if (!album || ['draft', 'selecting', 'awaiting_extra'].includes(album.status))
      blockReason = 'Cần hoàn tất chọn ảnh trong album trước khi in.';
    else if (
      album.status !== 'completed' ||
      version <= 0 ||
      !['shot', 'completed'].includes(co.status)
    )
      blockReason = 'Chỉ được chọn ảnh in sau khi hoàn tất feedback và nghiệm thu ảnh final.';
  }

  const photos: Array<{
    id: string;
    sourceKind: 'album_local' | 'album_drive';
    fileName: string;
    width?: number;
    height?: number;
    thumbnailUrl: string;
  }> = [];

  if (version > 0) {
    const delivery = await findDeliveryByOrderAndVersion(unit, orderId, version);
    if (delivery) {
      const items = await listDeliveryItemsByDeliveryId(unit, delivery.id);
      const extOrder = await externalOrderId(unit, orderId, collection);
      for (const item of items) {
        if (item.uploaded_file_id) {
          const f = await findUploadedDeliveryFileById(unit, item.uploaded_file_id);
          if (f) {
            const extFile = await externalUploadedDeliveryFileId(
              unit,
              String(f.id),
              sourceType === 'yearbook' ? 'bookingdeliveryphotos' : 'conceptdeliveryphotos',
            );
            photos.push({
              id: extFile,
              sourceKind: 'album_local',
              fileName: f.name,
              width: f.width,
              height: f.height,
              thumbnailUrl:
                sourceType === 'yearbook'
                  ? `/api/bookings/${extOrder}/delivery/photos/${extFile}?size=thumb`
                  : `/api/concept-orders/${extOrder}/delivery/photos/${extFile}?size=thumb`,
            });
          }
        } else if (item.album_photo_id) {
          const p = await findAvailableAlbumPhotoById(unit, item.album_photo_id);
          if (p) {
            const extPhoto = await externalAlbumPhotoId(unit, String(p.id));
            photos.push({
              id: extPhoto,
              sourceKind: 'album_drive',
              fileName: p.drive_name || 'anh-final.jpg',
              width: p.width,
              height: p.height,
              thumbnailUrl:
                sourceType === 'yearbook'
                  ? `/api/bookings/${extOrder}/delivery/drive-photos/${extPhoto}?size=thumb`
                  : `/api/concept-orders/${extOrder}/album/photos/${extPhoto}?size=thumb`,
            });
          }
        }
      }
    }
  }

  if (!blockReason && photos.length === 0) {
    blockReason = 'Chưa có tệp ảnh final trong album để chọn in.';
  }
  const eligible = !blockReason && photos.length > 0;

  let entitlement = await findPrintGiftEntitlementBySource(
    unit,
    sourceType,
    orderId,
    writeEntitlement,
  );

  if (
    eligible &&
    !entitlement &&
    writeEntitlement &&
    printGift?.enabled &&
    Number(printGift.quantity) > 0
  ) {
    const now = new Date();
    const expiresAt = printGift.validDays
      ? new Date(+(completedAt || now) + Number(printGift.validDays) * 86_400_000)
      : null;
    const entId = await insertPrintGiftEntitlement(unit, {
      client_id: order.client_id,
      source_type: sourceType,
      source_order_id: orderId,
      album_id: album?.id || null,
      package_id: packageId,
      package_name: packageName,
      total_quantity: Number(printGift.quantity),
      used_quantity: 0,
      size_id: printGift.sizeId || null,
      size_name: printGift.sizeName || null,
      material_id: printGift.materialId || null,
      material_name: printGift.materialName || null,
      include_frame: printGift.includeFrame === true,
      include_glass: printGift.includeGlass === true,
      allow_custom_config: printGift.allowCustomConfig === true,
      extra_print_price: Number(printGift.extraPrintPrice || 0),
      expires_at: expiresAt,
      created_at: now,
      updated_at: now,
    });
    entitlement = await findPrintGiftEntitlementById(unit, entId);
  }

  const normalizedEntitlement = await albumContextEntitlementDto(
    unit,
    entitlement,
    eligible,
    printGift,
    packageName,
    completedAt,
  );

  return {
    sourceType,
    sourceOrderId: await externalOrderId(unit, orderId, collection),
    sqlOrderId: orderId,
    clientSqlId: String(order.client_id),
    albumSqlId: album ? String(album.id) : null,
    packageSqlId: packageId,
    packageName,
    eligible,
    blockReason,
    printGift,
    entitlement: normalizedEntitlement,
    photos,
  };
}

/** Đọc buffer ảnh final từ file bàn giao local hoặc Google Drive; ném lỗi 404/409 nếu không có. */
async function resolveSqlAlbumPhotoBuffer(
  unit: SqlUnit,
  sourceKind: 'album_local' | 'album_drive',
  externalPhotoId: string,
) {
  if (sourceKind === 'album_local') {
    const id = await resolveUploadedDeliveryFileId(unit, externalPhotoId);
    const fileKey = await externalUploadedDeliveryFileKey(unit, id);
    try {
      return await readFile(deliveryFile(fileKey, false));
    } catch {
      try {
        return await readFile(deliveryFile(id, false));
      } catch {
        throw new SqlProblem(
          409,
          'Không tìm thấy tệp ảnh gốc trên máy chủ. Vui lòng liên hệ studio kiểm tra lại bản bàn giao.',
        );
      }
    }
  }
  const id = await resolveAlbumPhotoId(unit, externalPhotoId);
  const p = await findAlbumPhotoById(unit, id);
  if (!p) throw new SqlProblem(404, 'Không tìm thấy ảnh nguồn từ album.');
  const drive: DriveImage = {
    id: p.drive_file_id,
    resourceKey: p.resource_key || undefined,
    name: p.drive_name,
    mimeType: p.mime_type,
    version: p.drive_version,
    checksum: p.checksum || undefined,
    size: Number(p.size_bytes || 0),
    width: p.width || 0,
    height: p.height || 0,
    folderId: '',
  };
  try {
    const img = await readDriveImage(drive, false);
    return img.bytes;
  } catch (error) {
    if (error instanceof WorkflowProblem) throw new SqlProblem(error.status, error.message);
    throw error;
  }
}

/** Đối soát và áp dụng giao dịch thanh toán SePay cho đơn in ảnh. */
export async function applySqlPrintReceipt(
  unit: SqlUnit,
  receipt: Record<string, any>,
  reference: string,
) {
  const payment = await findPrintPaymentByReferenceForUpdate(unit, reference);
  const order = payment ? await findPrintOrderByIdForUpdate(unit, payment.print_order_id) : null;
  if (order) {
    await linkSepayReceiptToPrintOrder(unit, receipt.id, order.id);
  }
  const config = paymentProviderConfig();
  let reason = '';
  if (receipt.direction !== 'in') {
    await updateSepayReceipt(unit, String(receipt.id), {
      status: 'ignored',
      reason: 'Giao dịch tiền ra',
      updated_at: new Date(),
    });
    return;
  }
  if (!order || !payment) {
    await updateSepayReceipt(unit, String(receipt.id), {
      status: 'review',
      reason: 'Không tìm thấy yêu cầu thanh toán đơn in',
      updated_at: new Date(),
    });
    return;
  }
  if (
    receipt.mode !== config.mode ||
    payment.mode !== config.mode ||
    payment.bank_code !== config.bankCode ||
    payment.account_number !== config.accountNumber ||
    receipt.account_number !== payment.account_number ||
    receipt.gateway !== config.bankGateway ||
    receipt.gateway !== payment.bank_gateway
  )
    reason = 'Sai cấu hình tài khoản/ngân hàng';
  else if (payment.status !== 'pending' || order.status !== 'awaiting_payment')
    reason = 'Đơn in không còn ở trạng thái chờ thanh toán';
  else if (
    (payment.expires_at && +new Date(payment.expires_at) <= Date.now()) ||
    (payment.expires_at && +new Date(receipt.transaction_at) >= +new Date(payment.expires_at)) ||
    +new Date(receipt.transaction_at) < +new Date(payment.created_at) - 1000 ||
    +new Date(receipt.transaction_at) > Date.now() + 300000
  )
    reason = 'Tiền đến ngoài thời hạn thanh toán';
  else if (integer(receipt.amount) !== integer(payment.amount) - integer(payment.received || 0))
    reason =
      integer(receipt.amount) < integer(payment.amount) - integer(payment.received || 0)
        ? 'Thanh toán thiếu số tiền đơn in'
        : 'Số tiền vượt khoản cần thanh toán';

  if (reason) {
    await updateSepayReceipt(unit, String(receipt.id), {
      status: 'review',
      reason,
      updated_at: new Date(),
    });
    return;
  }

  const now = new Date();
  const catId = await ensureFinanceCategory(unit, 'Thu tiền in ảnh', 'income');
  const txId = await insertFinanceTransaction(unit, {
    category_id: catId,
    type: 'income',
    amount: integer(payment.amount),
    description: `Thu đơn in ảnh ${order.order_code}`,
    transaction_at: now,
    created_by: order.client_id,
    refund_processed: false,
    payment_source: 'sepay',
    provider_receipt_id: receipt.id,
    print_order_id: order.id,
    print_payment_id: payment.id,
    created_at: now,
    updated_at: now,
  });
  await updatePrintPayment(unit, String(payment.id), {
    received: integer(payment.amount),
    status: 'paid',
    paid_at: now,
    provider_receipt_id: receipt.id,
    transaction_id: txId,
    updated_at: now,
  });
  await updatePrintOrder(unit, String(order.id), {
    status: 'paid',
    payment_status: 'paid',
    confirmed_at: now,
    locked_at: order.locked_at || now,
    version: Number(order.version) + 1,
    updated_at: now,
  });
  await insertPrintOrderStatusHistory(unit, {
    print_order_id: order.id,
    old_status: order.status,
    new_status: 'paid',
    updated_by: order.client_id,
    updated_by_name: 'Hệ thống SePay',
    note: `Xác nhận thanh toán SePay (${integer(receipt.amount).toLocaleString('vi-VN')} đ)`,
    tracking_code: '',
    at: now,
  });
  await updateSepayReceipt(unit, String(receipt.id), {
    status: 'applied',
    print_order_id: order.id,
    print_payment_id: payment.id,
    updated_at: now,
  });
}

/** Hoàn lượt ảnh tặng nếu đơn hủy trước sản xuất; ném lỗi 409 nếu lịch sử hoặc quota không khớp. */
async function releaseUnusedPrintGift(unit: SqlUnit, order: Record<string, any>, now: Date) {
  const used = Number(readJson<Record<string, any>>(order.pricing, {}).freeImagesUsed || 0);
  if (!order.entitlement_id || used <= 0) return;
  const history = await listPrintOrderStatusHistoryForUpdate(unit, order.id);
  const production = new Set([
    'printing',
    'framing',
    'packing',
    'shipping',
    'delivered',
    'completed',
  ]);
  if (
    production.has(order.status) ||
    history.some((h) => production.has(h.old_status) || production.has(h.new_status))
  )
    return;
  let previous = '';
  for (const entry of history) {
    if (entry.old_status !== previous) {
      throw new SqlProblem(
        409,
        'Lịch sử đơn in không đầy đủ. Cần kiểm tra trước khi hoàn lượt ảnh tặng.',
      );
    }
    previous = entry.new_status;
  }
  if (!history.length || previous !== order.status) {
    throw new SqlProblem(
      409,
      'Lịch sử đơn in không đầy đủ. Cần kiểm tra trước khi hoàn lượt ảnh tặng.',
    );
  }
  const entitlement = await findPrintGiftEntitlementUsedForUpdate(unit, order.entitlement_id);
  if (!entitlement || Number(entitlement.used_quantity) < used) {
    throw new SqlProblem(409, 'Số lượt ảnh tặng không khớp. Cần kiểm tra trước khi hoàn lượt.');
  }
  await decrementPrintGiftEntitlementUsed(unit, order.entitlement_id, used, now);
}

/** Tự động hủy các đơn in quá hạn thanh toán và giải phóng lượt ảnh tặng liên quan. */
export async function expireSqlPrintOrders() {
  const rows = await readSql((unit) => listExpiredAwaitingPrintOrderIds(unit));
  for (const row of rows) {
    await transaction(async (unit) => {
      const order = await findExpiredAwaitingPrintOrderForUpdate(unit, row.id);
      if (!order) return;
      const now = new Date();
      await releaseUnusedPrintGift(unit, order, now);
      await voidPendingPrintPayments(unit, order.id, now);
      await updatePrintOrder(unit, String(order.id), {
        status: 'cancelled',
        payment_status: 'unpaid',
        version: Number(order.version) + 1,
        updated_at: now,
      });
      await insertPrintOrderStatusHistory(unit, {
        print_order_id: order.id,
        old_status: 'awaiting_payment',
        new_status: 'cancelled',
        updated_by: order.client_id,
        updated_by_name: 'Hệ thống',
        note: 'Hết thời hạn thanh toán SePay; đơn tự động hủy và hoàn lượt ảnh tặng (nếu có).',
        tracking_code: '',
        at: now,
      });
    }, true);
  }
}

/** Lưu danh sách tệp ảnh tải lên và tạo bản ghi tệp ảnh in cho người dùng. */
export async function uploadPrintOrderFiles(a: SqlActor, files: Express.Multer.File[]) {
  if (!files.length) throw new SqlProblem(400, 'Vui lòng chọn ít nhất 1 tệp ảnh.');
  const saved = [];
  for (const file of files) {
    let stored;
    try {
      stored = await storePrintImageBuffer(file.buffer);
    } catch (error) {
      if (error instanceof WorkflowProblem) throw new SqlProblem(error.status, error.message);
      throw error;
    }
    const now = new Date();
    const originalName = (file.originalname || 'anh-in.jpg').slice(0, 255);
    const fileId = await transaction(async (unit) => {
      const id = await insertPrintUploadedFile(unit, {
        owner_id: a.sqlId,
        original_name: originalName,
        mime_type: stored.mimeType,
        width: stored.width,
        height: stored.height,
        size_bytes: stored.size,
        storage_id: stored.storageId,
        thumb_storage_id: stored.thumbStorageId,
        deleted_at: null,
        created_at: now,
        updated_at: now,
      });
      return externalPrintUploadedFileId(unit, id);
    });
    saved.push(printUploadedFileDto(fileId, originalName, stored));
  }
  return saved;
}

/** Lấy thông tin tệp ảnh in đã tải lên sau khi kiểm tra quyền truy cập. */
export async function getPrintUploadedFile(a: SqlActor, fileId: string) {
  const file = await readSql(async (unit) => {
    const id = await resolvePrintUploadedFileId(unit, fileId);
    return findActivePrintUploadedFileById(unit, id);
  });
  if (!file) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
  if (String(file.owner_id) !== a.sqlId && !isStaff(a)) {
    throw new SqlProblem(403, 'Không có quyền truy cập tệp ảnh này.');
  }
  return file;
}

/** Xóa mềm bản ghi tệp ảnh in và dọn tệp lưu trữ trên đĩa nếu chưa gắn đơn đang xử lý. */
export async function deletePrintUploadedFile(a: SqlActor, fileId: string) {
  const removed = await transaction(async (unit) => {
    const id = await resolvePrintUploadedFileId(unit, fileId);
    const file = await findActivePrintUploadedFileForUpdate(unit, id);
    if (!file) throw new SqlProblem(404, 'Không tìm thấy ảnh.');
    if (String(file.owner_id) !== a.sqlId && !isStaff(a)) {
      throw new SqlProblem(403, 'Không có quyền xóa tệp ảnh này.');
    }
    const activeOrder = await findActiveOrderItemByUploadFileId(unit, id);
    if (activeOrder) {
      throw new SqlProblem(409, 'Không thể xóa ảnh nguồn khi đơn in chưa hoàn thành.');
    }
    await updatePrintUploadedFile(unit, id, {
      deleted_at: new Date(),
      updated_at: new Date(),
    });
    return file;
  }, true);
  await removePrintFiles([removed.storage_id, removed.thumb_storage_id]);
}

/** Liệt kê các quyền lợi ảnh in tặng của khách hàng hiện tại hoặc khách hàng chỉ định. */
export async function listMyPrintGiftEntitlements(a: SqlActor, rawClientId: unknown) {
  return readSql(async (unit) => {
    const targetClient =
      isStaff(a) && rawClientId ? await resolveUserId(unit, entityId(rawClientId)) : a.sqlId;
    const list = await listPrintGiftEntitlementsByClient(unit, targetClient);
    return Promise.all(list.map((row) => printGiftEntitlementDto(unit, row)));
  });
}

/** Lấy danh sách ảnh final và quyền lợi ảnh in tặng từ album của đơn chụp. */
export async function getAlbumPrintContext(
  a: SqlActor,
  rawSourceType: string,
  sourceOrderId: string,
) {
  const sourceType =
    rawSourceType === 'concept'
      ? 'concept'
      : rawSourceType === 'yearbook'
        ? 'yearbook'
        : (() => {
            throw new SqlProblem(404, 'Loại album không hợp lệ.');
          })();
  return readSql((unit) => getSqlAlbumPrintContext(unit, sourceType, sourceOrderId, a, false));
}

/** Tính báo giá cho đơn in độc lập hoặc đơn in từ album đơn chụp. */
export async function quotePrintOrder(a: SqlActor, body: Record<string, any>) {
  const source = body.source === 'album' ? 'album' : 'standalone';
  const deliveryMethod = body.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) throw new SqlProblem(400, 'Chọn ít nhất 1 ảnh để tính giá in.');

  return readSql(async (unit) => {
    const catalog = await loadSqlPrintCatalogLookup(unit);
    if (source === 'album') {
      const sourceType = body.albumServiceType === 'concept' ? 'concept' : 'yearbook';
      const ctx = await getSqlAlbumPrintContext(
        unit,
        sourceType,
        String(body.sourceOrderId || ''),
        a,
        false,
      );
      if (!ctx.eligible) throw new SqlProblem(409, ctx.blockReason);
      const allowedMap = new Map(ctx.photos.map((p) => [p.id, p]));
      const items: QuoteItemInput[] = rawItems.map((row: any) => {
        const candidate = allowedMap.get(String(row?.sourcePhotoId || ''));
        if (!candidate) throw new SqlProblem(400, 'Chỉ được chọn ảnh final hợp lệ trong album.');
        return {
          sourceKind: candidate.sourceKind,
          sourcePhotoId: candidate.id,
          fileName: candidate.fileName,
          materialId: String(row?.materialId || ''),
          sizeId: String(row?.sizeId || ''),
          frameId: String(row?.frameId || ''),
          glassId: String(row?.glassId || ''),
          quantity: Number(row?.quantity || 0),
          note: typeof row?.note === 'string' ? row.note.trim().slice(0, 500) : '',
        };
      });
      return wrapQuoteError(() =>
        calculatePrintQuote({
          source: 'album',
          items,
          deliveryMethod,
          catalog,
          entitlement: ctx.entitlement,
          confirmExtra: true,
        }),
      );
    }
    const items: QuoteItemInput[] = rawItems.map((row: any) => ({
      sourceKind: 'upload',
      uploadFileId: String(row?.uploadFileId || ''),
      fileName: text(row?.fileName || 'anh-in.jpg', 255),
      materialId: String(row?.materialId || ''),
      sizeId: String(row?.sizeId || ''),
      frameId: String(row?.frameId || ''),
      glassId: String(row?.glassId || ''),
      quantity: Number(row?.quantity || 0),
      note: typeof row?.note === 'string' ? row.note.trim().slice(0, 500) : '',
    }));
    return wrapQuoteError(() =>
      calculatePrintQuote({
        source: 'standalone',
        items,
        deliveryMethod,
        catalog,
        confirmExtra: true,
      }),
    );
  });
}

/** Tạo đơn in ảnh theo Idempotency-Key, trừ lượt ảnh tặng (nếu có) và tạo yêu cầu thanh toán SePay. */
export async function createPrintOrder(
  a: SqlActor,
  body: Record<string, any>,
  rawIdempotencyKey: string | undefined,
) {
  await expireSqlPrintOrders();
  const key = text(rawIdempotencyKey || '', 128);
  const source = body.source === 'album' ? 'album' : 'standalone';
  const deliveryMethod = body.deliveryMethod === 'pickup' ? 'pickup' : 'delivery';
  const recipientName = text(body.shipping?.recipientName, 120);
  const phone = phoneText(body.shipping?.phone);
  const address =
    deliveryMethod === 'pickup'
      ? text(body.shipping?.address || 'Nhận trực tiếp tại Studio', 500)
      : text(body.shipping?.address, 500);
  const shippingNote = text(body.shipping?.note, 1000, false);
  const customerNote = text(body.customerNote, 1000, false);
  const confirmExtra = body.confirmExtra === true;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) throw new SqlProblem(400, 'Vui lòng chọn ít nhất 1 ảnh để đặt in.');

  const albumBuffers = new Map<string, { name: string; buffer: Buffer }>();
  if (source === 'album') {
    const sourceType = body.albumServiceType === 'concept' ? 'concept' : 'yearbook';
    await readSql(async (unit) => {
      const ctx = await getSqlAlbumPrintContext(
        unit,
        sourceType,
        String(body.sourceOrderId || ''),
        a,
        false,
      );
      if (!ctx.eligible) throw new SqlProblem(409, ctx.blockReason);
      const allowedMap = new Map(ctx.photos.map((p) => [p.id, p]));
      for (const row of rawItems) {
        const photoId = String(row?.sourcePhotoId || '');
        const candidate = allowedMap.get(photoId);
        if (!candidate) {
          throw new SqlProblem(400, 'Ảnh được chọn không phải ảnh final hợp lệ trong album.');
        }
        if (!albumBuffers.has(photoId)) {
          const buffer = await resolveSqlAlbumPhotoBuffer(unit, candidate.sourceKind, photoId);
          albumBuffers.set(photoId, { name: candidate.fileName, buffer });
        }
      }
    });
  }

  const storedAlbumFiles = new Map<
    string,
    { name: string; stored: Awaited<ReturnType<typeof storePrintImageBuffer>> }
  >();
  try {
    for (const [photoId, entry] of albumBuffers.entries()) {
      storedAlbumFiles.set(photoId, {
        name: entry.name,
        stored: await storePrintImageBuffer(entry.buffer),
      });
    }
  } catch (error) {
    await removePrintFiles(
      [...storedAlbumFiles.values()].flatMap((v) => [v.stored.storageId, v.stored.thumbStorageId]),
    );
    if (error instanceof WorkflowProblem) throw new SqlProblem(error.status, error.message);
    throw error;
  }

  return transaction(async (unit) => {
    let targetClientSqlId = a.sqlId;
    await lockActor(unit, a, [1, 6, 7]);
    if (isStaff(a) && body.clientId) {
      const cid = await resolveUserId(unit, entityId(body.clientId));
      const targetUser = await findActiveClientForUpdate(unit, cid);
      if (!targetUser) throw new SqlProblem(400, 'Không tìm thấy tài khoản khách hàng hợp lệ.');
      targetClientSqlId = String(targetUser.id);
    }

    let albumCtx: Awaited<ReturnType<typeof getSqlAlbumPrintContext>> | null = null;
    if (source === 'album') {
      const sourceType = body.albumServiceType === 'concept' ? 'concept' : 'yearbook';
      albumCtx = await getSqlAlbumPrintContext(
        unit,
        sourceType,
        String(body.sourceOrderId || ''),
        a,
        true,
      );
      if (!albumCtx.eligible) throw new SqlProblem(409, albumCtx.blockReason);
      targetClientSqlId = albumCtx.clientSqlId;
    }

    const fingerprint = digest({
      source,
      deliveryMethod,
      albumServiceType: body.albumServiceType,
      sourceOrderId: body.sourceOrderId,
      items: rawItems,
      shipping: { recipientName, phone, address, note: shippingNote },
      customerNote,
      clientId: targetClientSqlId,
    });

    const existing = await findPrintOrderByCheckoutKeyForUpdate(unit, targetClientSqlId, key);
    if (existing) {
      if (existing.fingerprint !== fingerprint) {
        throw new SqlProblem(409, 'Mã yêu cầu đặt in đã được sử dụng cho nội dung khác.');
      }
      return sqlPrintOrderDto(unit, existing, a);
    }

    const catalog = await loadSqlPrintCatalogLookup(unit);
    const now = new Date();
    const quoteItems: QuoteItemInput[] = [];
    const fileSqlIds = new Map<string, string>();

    if (source === 'album' && albumCtx) {
      for (const [photoId, entry] of storedAlbumFiles.entries()) {
        const fid = await insertPrintUploadedFile(unit, {
          owner_id: targetClientSqlId,
          original_name: entry.name.slice(0, 255),
          mime_type: entry.stored.mimeType,
          width: entry.stored.width,
          height: entry.stored.height,
          size_bytes: entry.stored.size,
          storage_id: entry.stored.storageId,
          thumb_storage_id: entry.stored.thumbStorageId,
          deleted_at: null,
          created_at: now,
          updated_at: now,
        });
        fileSqlIds.set(photoId, fid);
      }
      const allowedMap = new Map(albumCtx.photos.map((p) => [p.id, p]));
      for (const row of rawItems) {
        const photoId = String(row?.sourcePhotoId || '');
        const candidate = allowedMap.get(photoId);
        if (!candidate) throw new SqlProblem(400, 'Ảnh trong album không hợp lệ.');
        quoteItems.push({
          sourceKind: candidate.sourceKind,
          sourcePhotoId: photoId,
          uploadFileId: fileSqlIds.get(photoId),
          fileName: candidate.fileName,
          materialId: String(row?.materialId || ''),
          sizeId: String(row?.sizeId || ''),
          frameId: String(row?.frameId || ''),
          glassId: String(row?.glassId || ''),
          quantity: Number(row?.quantity || 0),
          note: typeof row?.note === 'string' ? row.note.trim().slice(0, 500) : '',
        });
      }
    } else {
      for (const row of rawItems) {
        const extFile = String(row?.uploadFileId || '');
        const sqlFileId = await resolvePrintUploadedFileId(unit, extFile);
        const fileRow = await findActivePrintUploadedFileById(unit, sqlFileId);
        if (!fileRow || (String(fileRow.owner_id) !== targetClientSqlId && !isStaff(a))) {
          throw new SqlProblem(404, 'Không tìm thấy ảnh đã tải lên hoặc bạn không có quyền.');
        }
        fileSqlIds.set(extFile, sqlFileId);
        quoteItems.push({
          sourceKind: 'upload',
          uploadFileId: sqlFileId,
          fileName: fileRow.original_name,
          materialId: String(row?.materialId || ''),
          sizeId: String(row?.sizeId || ''),
          frameId: String(row?.frameId || ''),
          glassId: String(row?.glassId || ''),
          quantity: Number(row?.quantity || 0),
          note: typeof row?.note === 'string' ? row.note.trim().slice(0, 500) : '',
        });
      }
    }

    const quote = wrapQuoteError(() =>
      calculatePrintQuote({
        source,
        items: quoteItems,
        deliveryMethod,
        catalog,
        entitlement: albumCtx?.entitlement || null,
        confirmExtra: source === 'standalone' ? true : confirmExtra,
      }),
    );

    if (albumCtx?.entitlement?.id && quote.freeImagesUsed > 0) {
      const ent = await findPrintGiftEntitlementQuotaForUpdate(unit, albumCtx.entitlement.id);
      if (!ent || Number(ent.used_quantity) + quote.freeImagesUsed > Number(ent.total_quantity)) {
        throw new SqlProblem(409, 'Lượt ảnh in tặng vừa thay đổi. Vui lòng tải lại trang.');
      }
      await incrementPrintGiftEntitlementUsed(
        unit,
        albumCtx.entitlement.id,
        quote.freeImagesUsed,
        now,
      );
    }

    const isFreeOrder = quote.totalToPay === 0;
    const expiresAt = isFreeOrder ? null : new Date(+now + PRINT_PAYMENT_HOLD_MS);
    const paymentReference = isFreeOrder
      ? null
      : 'PRIN' + randomBytes(8).toString('hex').toUpperCase();

    const orderId = await insertPrintOrder(unit, {
      order_code: createOrderCode(),
      client_id: targetClientSqlId,
      created_by: a.sqlId,
      assigned_to: null,
      source,
      album_service_type: albumCtx ? albumCtx.sourceType : null,
      source_order_id: albumCtx ? albumCtx.sqlOrderId : null,
      album_id: albumCtx ? albumCtx.albumSqlId : null,
      package_id: albumCtx ? albumCtx.packageSqlId : null,
      package_name: albumCtx ? albumCtx.packageName : '',
      entitlement_id: albumCtx?.entitlement?.id || null,
      status: isFreeOrder ? 'received' : 'awaiting_payment',
      payment_status: isFreeOrder ? 'free' : 'pending',
      pricing: json({
        printSubtotal: quote.printSubtotal,
        frameSubtotal: quote.frameSubtotal,
        glassSubtotal: quote.glassSubtotal,
        shippingFee: quote.shippingFee,
        giftDiscount: quote.giftDiscount,
        extraFee: quote.extraFee,
        totalAmount: quote.totalAmount,
        totalToPay: quote.totalToPay,
        freeImagesUsed: quote.freeImagesUsed,
        extraImagesCount: quote.extraImagesCount,
        totalCopies: quote.totalCopies,
        totalItems: quote.totalItems,
      }),
      payment_reference: paymentReference,
      studio_note: '',
      customer_note: customerNote,
      locked_at: now,
      confirmed_at: isFreeOrder ? now : null,
      expires_at: expiresAt,
      version: 0,
      checkout_key: key,
      fingerprint,
      created_at: now,
      updated_at: now,
    });

    if (!isFreeOrder && paymentReference && expiresAt) {
      const cfg = paymentProviderConfig();
      await insertPrintPayment(unit, {
        print_order_id: orderId,
        client_id: targetClientSqlId,
        kind: 'payment',
        amount: quote.totalToPay,
        received: 0,
        method: 'sepay',
        reference: paymentReference,
        provider: 'sepay',
        mode: cfg.mode,
        bank_code: cfg.bankCode,
        bank_gateway: cfg.bankGateway,
        bank_name: cfg.bankName,
        account_number: cfg.accountNumber,
        account_name: cfg.accountName,
        status: 'pending',
        expires_at: expiresAt,
        created_at: now,
        updated_at: now,
      });
    }

    for (const item of quote.items) {
      const uploadSqlId =
        source === 'album' ? fileSqlIds.get(item.sourcePhotoId || '') : item.uploadFileId;
      await insertPrintOrderItem(unit, {
        print_order_id: orderId,
        source_kind: item.sourceKind,
        upload_file_id: uploadSqlId || null,
        source_photo_id: item.sourcePhotoId || null,
        file_name: item.fileName,
        material_id: await resolvePrintOptionId(unit, 'print_materials', item.materialId),
        material_name: item.materialName,
        size_id: await resolvePrintOptionId(unit, 'print_sizes', item.sizeId),
        size_name: item.sizeName,
        frame_id: await resolvePrintOptionId(unit, 'print_frames', item.frameId),
        frame_name: item.frameName,
        glass_id: await resolvePrintOptionId(unit, 'print_glasses', item.glassId),
        glass_name: item.glassName,
        quantity: item.quantity,
        free_units: item.freeUnits,
        paid_units: item.paidUnits,
        unit_print_price: item.unitPrintPrice,
        unit_frame_price: item.unitFramePrice,
        unit_glass_price: item.unitGlassPrice,
        print_subtotal: item.printSubtotal,
        frame_subtotal: item.frameSubtotal,
        glass_subtotal: item.glassSubtotal,
        gift_discount: item.giftDiscount,
        line_total: item.lineTotal,
        note: item.note || '',
        created_at: now,
        updated_at: now,
      });
    }

    await insertPrintShippingInformation(unit, {
      print_order_id: orderId,
      client_id: targetClientSqlId,
      delivery_method: deliveryMethod,
      recipient_name: recipientName,
      phone,
      address,
      note: shippingNote,
      carrier: '',
      tracking_code: '',
      estimated_delivery_at: null,
      created_at: now,
      updated_at: now,
    });

    await insertPrintOrderStatusHistory(unit, {
      print_order_id: orderId,
      old_status: '',
      new_status: isFreeOrder ? 'received' : 'awaiting_payment',
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username || 'Khách hàng',
      note: isFreeOrder
        ? 'Đơn sử dụng 100% ảnh tặng từ gói chụp, tự động tiếp nhận.'
        : 'Khởi tạo đơn in ảnh, chờ xác nhận thanh toán SePay.',
      tracking_code: '',
      at: now,
    });

    const orderRow = await findPrintOrderById(unit, orderId);
    return sqlPrintOrderDto(unit, orderRow!, a);
  }, true);
}

/** Truy vấn danh sách đơn in ảnh theo quyền người dùng và các bộ lọc tìm kiếm. */
export async function listPrintOrders(a: SqlActor, query: Record<string, any>) {
  await runThrottledExpiry('print-orders', () => expireSqlPrintOrders());
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const { total, rows } = await readSql(async (unit) => {
    const where: string[] = [];
    const args: unknown[] = [];
    if (!isStaff(a)) {
      where.push('o.client_id=?');
      args.push(a.sqlId);
    } else {
      if (query.clientId) {
        where.push('o.client_id=?');
        args.push(await resolveUserId(unit, entityId(query.clientId)));
      }
      if (query.assignedTo) {
        where.push('o.assigned_to=?');
        args.push(await resolveUserId(unit, entityId(query.assignedTo)));
      }
    }
    if (query.status) {
      where.push('o.status=?');
      args.push(String(query.status));
    }
    if (query.source && ['standalone', 'album'].includes(String(query.source))) {
      where.push('o.source=?');
      args.push(String(query.source));
    }
    if (query.paymentStatus) {
      where.push('o.payment_status=?');
      args.push(String(query.paymentStatus));
    }
    if (query.from) {
      where.push('o.created_at >= ?');
      args.push(new Date(String(query.from)));
    }
    if (query.to) {
      const end = new Date(String(query.to));
      end.setHours(23, 59, 59, 999);
      where.push('o.created_at <= ?');
      args.push(end);
    }
    if (query.search && typeof query.search === 'string' && query.search.trim()) {
      const q = `%${query.search.trim()}%`;
      where.push(
        '(o.order_code LIKE ? OR o.payment_reference LIKE ? OR u.name LIKE ? OR u.username LIKE ?)',
      );
      args.push(q, q, q, q);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return queryPrintOrders(unit, clause, args, limit, (page - 1) * limit);
  });
  const items = await mapWithConcurrency(rows, 6, (row) =>
    readSql(async (unit) => {
      const full = await sqlPrintOrderDto(unit, row, a);
      const firstPayment = full.payments.find((p) => p.kind === 'payment');
      return {
        ...full,
        paymentMethod: firstPayment?.method || (row.payment_status === 'free' ? 'free' : null),
      };
    }),
  );
  return {
    items: query.paymentMethod
      ? items.filter((item) => item.paymentMethod === query.paymentMethod)
      : items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/** Dọn đơn quá hạn nếu đến chu kỳ và lấy chi tiết đơn in ảnh theo ID sau khi kiểm tra quyền. */
export async function getPrintOrderById(a: SqlActor, printOrderId: string) {
  await runThrottledExpiry('print-orders', () => expireSqlPrintOrders());
  return readSql(async (unit) => {
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderById(unit, id);
    if (!order || (String(order.client_id) !== a.sqlId && !isStaff(a))) {
      throw new SqlProblem(404, 'Không tìm thấy đơn in ảnh.');
    }
    return sqlPrintOrderDto(unit, order, a);
  });
}

/** Lấy thông tin mục hàng và bản ghi tệp ảnh tương ứng của đơn in. */
export async function getPrintOrderItemImage(
  a: SqlActor,
  printOrderId: string,
  printItemId: string,
) {
  return readSql(async (unit) => {
    const orderId = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderById(unit, orderId);
    if (!order || (String(order.client_id) !== a.sqlId && !isStaff(a))) {
      throw new SqlProblem(404, 'Không tìm thấy đơn in ảnh.');
    }
    const itemId = await resolvePrintOrderItemId(unit, printItemId);
    const item = await findPrintOrderItemByOrderAndId(unit, itemId, orderId);
    if (!item || !item.upload_file_id) throw new SqlProblem(404, 'Không tìm thấy ảnh của đơn in.');
    const file = await findPrintUploadedFileByIdAny(unit, item.upload_file_id);
    if (!file) throw new SqlProblem(404, 'Tệp ảnh không còn tồn tại.');
    return { item, file };
  });
}

/** Chuyển trạng thái đơn in (kiểm tra version và transition hợp lệ), cập nhật vận đơn và phân công nhân sự. */
export async function updatePrintOrderStatus(
  a: SqlActor,
  printOrderId: string,
  body: Record<string, any>,
) {
  const nextStatus = body.status as PrintOrderStatus;
  if (!(nextStatus in PRINT_STATUS_LABELS)) {
    throw new SqlProblem(400, 'Trạng thái đơn in không hợp lệ.');
  }
  return transaction(async (unit) => {
    await lockActor(unit, a, [1, 7]);
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderByIdForUpdate(unit, id);
    if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn in.');
    if (body.expectedVersion !== undefined && Number(body.expectedVersion) !== order.version) {
      throw new SqlProblem(409, 'Đơn in vừa thay đổi. Vui lòng tải lại.');
    }
    const oldStatus = order.status as PrintOrderStatus;
    if (oldStatus !== nextStatus) {
      const allowed = PRINT_STATUS_TRANSITIONS[oldStatus] || [];
      if (!allowed.includes(nextStatus)) {
        throw new SqlProblem(
          400,
          `Không thể chuyển trạng thái từ "${PRINT_STATUS_LABELS[oldStatus]}" sang "${PRINT_STATUS_LABELS[nextStatus]}".`,
        );
      }
    }
    const shipping = await findPrintShippingForUpdate(unit, id);
    const trackingCode = text(body.trackingCode, 120, false);
    const carrier = text(body.carrier, 120, false);
    const note = text(body.note, 1000, false);
    if (shipping) {
      const finalTracking = trackingCode || shipping.tracking_code;
      if (nextStatus === 'shipping' && shipping.delivery_method === 'delivery' && !finalTracking) {
        throw new SqlProblem(400, 'Vui lòng nhập mã vận đơn khi chuyển sang Đang vận chuyển.');
      }
      await updatePrintShippingInformation(unit, String(shipping.id), {
        tracking_code: finalTracking,
        carrier: carrier || shipping.carrier,
        estimated_delivery_at:
          body.estimatedDeliveryAt !== undefined
            ? body.estimatedDeliveryAt
              ? new Date(body.estimatedDeliveryAt)
              : null
            : shipping.estimated_delivery_at,
        updated_at: new Date(),
      });
    }
    const assignedSqlId =
      body.assignedTo !== undefined
        ? body.assignedTo
          ? await resolveUserId(unit, entityId(body.assignedTo))
          : null
        : order.assigned_to;
    const now = new Date();
    await updatePrintOrder(unit, id, {
      status: nextStatus,
      studio_note:
        body.studioNote !== undefined ? text(body.studioNote, 2000, false) : order.studio_note,
      assigned_to: assignedSqlId,
      version: Number(order.version) + 1,
      updated_at: now,
    });
    if (nextStatus === 'cancelled' && oldStatus !== 'cancelled') {
      await voidPendingPrintPayments(unit, id, now);
      await releaseUnusedPrintGift(unit, order, now);
    }
    await insertPrintOrderStatusHistory(unit, {
      print_order_id: id,
      old_status: oldStatus,
      new_status: nextStatus,
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username || 'Admin',
      note: note || (oldStatus === nextStatus ? 'Cập nhật thông tin xử lý đơn.' : ''),
      tracking_code: trackingCode || shipping?.tracking_code || '',
      at: now,
    });
    return sqlPrintOrderDto(unit, (await findPrintOrderById(unit, id))!, a);
  }, true);
}

/** Hủy đơn in ảnh theo quyền chủ đơn hoặc quản trị viên và hoàn lượt ảnh tặng nếu hợp lệ. */
export async function cancelPrintOrder(a: SqlActor, printOrderId: string, rawReason: unknown) {
  const note = text(rawReason || 'Khách hàng hủy đơn in.', 1000, false) || 'Hủy đơn in.';
  return transaction(async (unit) => {
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderByIdForUpdate(unit, id);
    if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn in.');
    const owner = String(order.client_id) === a.sqlId;
    if (!owner && !isAdmin(a)) throw new SqlProblem(403, 'Không có quyền hủy đơn in này.');
    const okOwner = ['awaiting_payment', 'paid', 'received'].includes(order.status);
    const okAdmin = ['awaiting_payment', 'paid', 'received', 'checking_file', 'issue'].includes(
      order.status,
    );
    if ((owner && !isAdmin(a) && !okOwner) || (isAdmin(a) && !okAdmin)) {
      throw new SqlProblem(409, 'Đơn đang trong quá trình in/gia công, không thể hủy.');
    }
    const now = new Date();
    await voidPendingPrintPayments(unit, id, now);
    await releaseUnusedPrintGift(unit, order, now);
    await updatePrintOrder(unit, id, {
      status: 'cancelled',
      version: Number(order.version) + 1,
      updated_at: now,
    });
    await insertPrintOrderStatusHistory(unit, {
      print_order_id: id,
      old_status: order.status,
      new_status: 'cancelled',
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username,
      note,
      tracking_code: '',
      at: now,
    });
    return sqlPrintOrderDto(unit, (await findPrintOrderById(unit, id))!, a);
  }, true);
}

/** Xác nhận thanh toán thủ công cho đơn in đang chờ thanh toán và ghi nhận giao dịch thu. */
export async function reconcilePrintOrder(
  a: SqlActor,
  printOrderId: string,
  body: Record<string, any>,
) {
  const note = text(body?.note, 1000);
  return transaction(async (unit) => {
    await lockActor(unit, a, [1]);
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderByIdForUpdate(unit, id);
    if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn in.');
    if (order.status !== 'awaiting_payment' || order.payment_status === 'paid') {
      throw new SqlProblem(409, 'Đơn không ở trạng thái chờ thanh toán.');
    }
    const payment = await findPendingPrintPaymentForUpdate(unit, id);
    if (!payment) throw new SqlProblem(404, 'Không tìm thấy yêu cầu thanh toán.');
    const now = new Date();
    const catId = await ensureFinanceCategory(unit, 'Thu tiền in ảnh', 'income');
    const txId = await insertFinanceTransaction(unit, {
      category_id: catId,
      type: 'income',
      amount: integer(payment.amount),
      description: `Thu đơn in ảnh ${order.order_code}`,
      transaction_at: now,
      created_by: a.sqlId,
      refund_processed: false,
      payment_source: 'manual',
      print_order_id: id,
      print_payment_id: payment.id,
      created_at: now,
      updated_at: now,
    });
    await updatePrintPayment(unit, String(payment.id), {
      method: ['bank_transfer', 'cash', 'manual', 'other'].includes(body?.method)
        ? body.method
        : 'manual',
      received: integer(payment.amount),
      status: 'paid',
      paid_at: now,
      actor_id: a.sqlId,
      note,
      transaction_id: txId,
      updated_at: now,
    });
    await updatePrintOrder(unit, id, {
      status: 'paid',
      payment_status: 'paid',
      confirmed_at: now,
      locked_at: order.locked_at || now,
      version: Number(order.version) + 1,
      updated_at: now,
    });
    await insertPrintOrderStatusHistory(unit, {
      print_order_id: id,
      old_status: order.status,
      new_status: 'paid',
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username || 'Admin',
      note: `Xác nhận thanh toán thủ công: ${note}`,
      tracking_code: '',
      at: now,
    });
    return sqlPrintOrderDto(unit, (await findPrintOrderById(unit, id))!, a);
  }, true);
}

/** Tạo giao dịch hoàn tiền và ghi nhận phiếu chi cho đơn in ảnh. */
export async function refundPrintOrder(
  a: SqlActor,
  printOrderId: string,
  body: Record<string, any>,
) {
  const note = text(body?.note, 1000);
  return transaction(async (unit) => {
    await lockActor(unit, a, [1]);
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderByIdForUpdate(unit, id);
    if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn in.');
    const paidRow = await sumPaidPrintPayments(unit, id);
    const refRow = await sumRefundPrintPayments(unit, id);
    const refundable = Math.max(0, integer(paidRow?.s || 0) - integer(refRow?.s || 0));
    const amount = integer(body?.amount ?? refundable, 'Số tiền hoàn', 1, Math.max(1, refundable));
    if (refundable < 1) throw new SqlProblem(400, 'Đơn không còn số dư để hoàn tiền.');
    const now = new Date();
    const catId = await ensureFinanceCategory(unit, 'Hoàn tiền in ảnh', 'expense');
    const payId = await insertPrintPayment(unit, {
      print_order_id: id,
      client_id: order.client_id,
      kind: 'refund',
      amount,
      received: amount,
      method: 'manual',
      reference: 'PRRF' + randomBytes(8).toString('hex').toUpperCase(),
      status: 'refunded',
      actor_id: a.sqlId,
      note,
      paid_at: now,
      created_at: now,
      updated_at: now,
    });
    const txId = await insertFinanceTransaction(unit, {
      category_id: catId,
      type: 'expense',
      amount,
      description: `Hoàn tiền đơn in ảnh ${order.order_code}: ${note}`,
      transaction_at: now,
      created_by: a.sqlId,
      refund_processed: true,
      payment_source: 'manual',
      print_order_id: id,
      print_payment_id: payId,
      created_at: now,
      updated_at: now,
    });
    await updatePrintPayment(unit, payId, { transaction_id: txId, updated_at: now });
    await updatePrintOrder(unit, id, {
      payment_status: amount === refundable ? 'refunded' : 'partial_refund',
      version: Number(order.version) + 1,
      updated_at: now,
    });
    await insertPrintOrderStatusHistory(unit, {
      print_order_id: id,
      old_status: order.status,
      new_status: order.status,
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username || 'Admin',
      note: `Hoàn tiền ${amount.toLocaleString('vi-VN')} đ: ${note}`,
      tracking_code: '',
      at: now,
    });
    return sqlPrintOrderDto(unit, (await findPrintOrderById(unit, id))!, a);
  }, true);
}

/** Cập nhật ghi chú hỗ trợ của studio trên đơn in và lưu lịch sử. */
export async function addPrintOrderNote(a: SqlActor, printOrderId: string, rawNote: unknown) {
  const note = text(rawNote, 1000);
  return transaction(async (unit) => {
    const id = await resolvePrintOrderId(unit, printOrderId);
    const order = await findPrintOrderByIdForUpdate(unit, id);
    if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn in.');
    const now = new Date();
    await updatePrintOrder(unit, id, {
      studio_note: note,
      version: Number(order.version) + 1,
      updated_at: now,
    });
    await insertPrintOrderStatusHistory(unit, {
      print_order_id: id,
      old_status: order.status,
      new_status: order.status,
      updated_by: a.sqlId,
      updated_by_name: a.name || a.username,
      note: `Ghi chú hỗ trợ: ${note}`,
      tracking_code: '',
      at: now,
    });
    return sqlPrintOrderDto(unit, (await findPrintOrderById(unit, id))!, a);
  }, true);
}
