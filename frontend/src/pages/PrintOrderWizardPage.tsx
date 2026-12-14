import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, ImagePlus, ShoppingCart, Trash2, Upload } from 'lucide-react';
import { toast } from 'react-toastify';
import { useAuth } from '@/context/AuthContext';
import { PrintProtectedImage } from '@/components/PrintProtectedImage';
import { PaymentCountdown } from '@/components/customer/PaymentCountdown';
import { usePaymentClock } from '@/components/customer/usePaymentClock';
import { OrderButton } from '@/components/customer/CustomerOrderControls';
import {
  printApiError,
  printService,
  type AlbumPrintContext,
  type AlbumPrintPhotoCandidate,
  type PrintCatalogData,
  type PrintOrderDto,
  type PrintQuoteResult,
  type PrintUploadFileDto,
} from '@/services/printService';
import { paymentService } from '@/services/paymentService';
import '@/styles/customer-orders.css';

interface CartRow {
  uid: string;
  sourceKind: 'upload' | 'album_local' | 'album_drive';
  uploadFileId?: string;
  sourcePhotoId?: string;
  fileName: string;
  thumbnailUrl: string;
  materialId: string;
  sizeId: string;
  frameId: string;
  glassId: string;
  quantity: number;
  note: string;
}

const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

export default function PrintOrderWizardPage() {
  const { sourceType, sourceOrderId } = useParams<{
    sourceType?: 'yearbook' | 'concept';
    sourceOrderId?: string;
  }>();
  const isAlbumMode = Boolean(sourceType && sourceOrderId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const now = usePaymentClock();

  const [catalog, setCatalog] = useState<PrintCatalogData | null>(null);
  const [albumCtx, setAlbumCtx] = useState<AlbumPrintContext | null>(null);
  const [uploads, setUploads] = useState<PrintUploadFileDto[]>([]);
  const [cart, setCart] = useState<CartRow[]>([]);
  const [quote, setQuote] = useState<PrintQuoteResult | null>(null);
  const [quoteError, setQuoteError] = useState('');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [step, setStep] = useState<'select' | 'configure' | 'checkout' | 'payment'>('select');

  const [deliveryMethod, setDeliveryMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [recipientName, setRecipientName] = useState(user?.name || '');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [shippingNote, setShippingNote] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [confirmExtra, setConfirmExtra] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  const [submitting, setSubmitting] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<PrintOrderDto | null>(null);
  const [simulating, setSimulating] = useState(false);
  const checkoutKey = useRef<{ sig: string; key: string } | null>(null);
  const simKey = useRef<{ ref: string; key: string } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    Promise.all([
      printService.getCatalog(false),
      isAlbumMode && sourceType && sourceOrderId
        ? printService.getAlbumContext(sourceType, sourceOrderId)
        : Promise.resolve(null),
    ])
      .then(([cat, ctx]) => {
        if (!active) return;
        setCatalog(cat);
        setAlbumCtx(ctx);
      })
      .catch((err) => {
        if (active) setLoadError(printApiError(err, 'Không tải được cấu hình in ảnh.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAlbumMode, sourceType, sourceOrderId]);

  const defaults = useMemo(() => {
    if (!catalog) return null;
    const ent = albumCtx?.entitlement;
    const mat =
      (ent?.materialId && catalog.materials.find((m) => m._id === ent.materialId)) ||
      catalog.materials[0];
    const size =
      (ent?.sizeId && catalog.sizes.find((s) => s._id === ent.sizeId)) || catalog.sizes[0];
    const frame = catalog.frames[0];
    const glass = catalog.glasses[0];
    return {
      materialId: mat?._id || '',
      sizeId: size?._id || '',
      frameId: frame?._id || '',
      glassId: glass?._id || '',
    };
  }, [catalog, albumCtx]);

  useEffect(() => {
    if (!cart.length || !catalog) {
      setQuote(null);
      setQuoteError('');
      return;
    }
    const timer = window.setTimeout(() => {
      printService
        .quote({
          source: isAlbumMode ? 'album' : 'standalone',
          albumServiceType: sourceType,
          sourceOrderId,
          deliveryMethod,
          confirmExtra: isAlbumMode ? confirmExtra : true,
          items: cart.map((row) => ({
            sourceKind: row.sourceKind,
            uploadFileId: row.uploadFileId,
            sourcePhotoId: row.sourcePhotoId,
            fileName: row.fileName,
            materialId: row.materialId,
            sizeId: row.sizeId,
            frameId: row.frameId,
            glassId: row.glassId,
            quantity: row.quantity,
            note: row.note,
          })),
        })
        .then((res) => {
          setQuote(res);
          setQuoteError('');
        })
        .catch((err) => {
          setQuoteError(printApiError(err, 'Chưa thể tính giá đơn in.'));
        });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [cart, catalog, deliveryMethod, confirmExtra, isAlbumMode, sourceType, sourceOrderId]);

  useEffect(() => {
    if (step !== 'payment' || !createdOrder || createdOrder.status !== 'awaiting_payment') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      printService
        .getOrder(createdOrder._id)
        .then((fresh) => {
          setCreatedOrder(fresh);
          if (fresh.status === 'paid' || fresh.status === 'received') {
            toast.success('Thanh toán thành công! Đơn in ảnh đã được xác nhận.');
            navigate(`/account/print/${fresh._id}?created=1`, { replace: true });
          }
        })
        .catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [step, createdOrder, navigate]);

  const handleUploadFiles = async (fileList: FileList | null) => {
    if (!fileList?.length || !defaults) return;
    setUploading(true);
    try {
      const files = Array.from(fileList);
      const uploaded = await printService.uploadFiles(files);
      setUploads((prev) => [...prev, ...uploaded]);
      setCart((prev) => [
        ...prev,
        ...uploaded.map((file) => ({
          uid: `up-${file._id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sourceKind: 'upload' as const,
          uploadFileId: file._id,
          fileName: file.originalName,
          thumbnailUrl: file.thumbnailUrl,
          materialId: defaults.materialId,
          sizeId: defaults.sizeId,
          frameId: defaults.frameId,
          glassId: defaults.glassId,
          quantity: 1,
          note: '',
        })),
      ]);
      toast.success(`Đã tải lên ${uploaded.length} ảnh.`);
    } catch (err) {
      toast.error(printApiError(err, 'Không tải được ảnh lên.'));
    } finally {
      setUploading(false);
    }
  };

  const toggleAlbumPhoto = (photo: AlbumPrintPhotoCandidate) => {
    if (!defaults) return;
    const exists = cart.some((item) => item.sourcePhotoId === photo.id);
    if (exists) {
      setCart((prev) => prev.filter((item) => item.sourcePhotoId !== photo.id));
    } else {
      setCart((prev) => [
        ...prev,
        {
          uid: `alb-${photo.id}-${Date.now()}`,
          sourceKind: photo.sourceKind,
          sourcePhotoId: photo.id,
          fileName: photo.fileName,
          thumbnailUrl: photo.thumbnailUrl,
          materialId: defaults.materialId,
          sizeId: defaults.sizeId,
          frameId: defaults.frameId,
          glassId: defaults.glassId,
          quantity: 1,
          note: '',
        },
      ]);
    }
  };

  const duplicateCartRow = (row: CartRow) => {
    setCart((prev) => [
      ...prev,
      { ...row, uid: `${row.uid}-copy-${Date.now()}-${Math.random().toString(36).slice(2, 5)}` },
    ]);
  };

  const updateCartRow = (uid: string, patch: Partial<CartRow>) => {
    setCart((prev) => prev.map((row) => (row.uid === uid ? { ...row, ...patch } : row)));
  };

  const removeCartRow = async (row: CartRow) => {
    setCart((prev) => prev.filter((item) => item.uid !== row.uid));
    if (
      row.sourceKind === 'upload' &&
      row.uploadFileId &&
      cart.filter((i) => i.uploadFileId === row.uploadFileId).length === 1
    ) {
      await printService.deleteFile(row.uploadFileId).catch(() => {});
      setUploads((prev) => prev.filter((u) => u._id !== row.uploadFileId));
    }
  };

  const validateShipping = () => {
    const next: Record<string, string> = {};
    if (!recipientName.trim()) next.recipientName = 'Vui lòng nhập họ tên người nhận.';
    const cleanPhone = phone.trim().replace(/\s+/g, '');
    if (!/^(?:\+?84|0)\d{8,11}$/.test(cleanPhone)) {
      next.phone = 'Số điện thoại Việt Nam không hợp lệ (ví dụ: 0901234567).';
    }
    if (deliveryMethod === 'delivery' && !address.trim()) {
      next.address = 'Vui lòng nhập địa chỉ nhận hàng.';
    }
    if (isAlbumMode && quote && quote.totalToPay > 0 && !confirmExtra) {
      next.confirmExtra =
        'Vui lòng xác nhận đồng ý phần chi phí phát sinh vượt quyền lợi ảnh tặng.';
    }
    setFormErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleCheckout = async () => {
    if (!cart.length) {
      toast.error('Giỏ in đang trống.');
      return;
    }
    if (!validateShipping()) return;
    setSubmitting(true);
    const payload = {
      source: isAlbumMode ? 'album' : 'standalone',
      albumServiceType: sourceType,
      sourceOrderId,
      deliveryMethod,
      confirmExtra: isAlbumMode ? confirmExtra : true,
      customerNote: customerNote.trim(),
      shipping: {
        recipientName: recipientName.trim(),
        phone: phone.trim(),
        address:
          deliveryMethod === 'pickup' ? 'Nhận trực tiếp tại Studio' : address.trim(),
        note: shippingNote.trim(),
      },
      items: cart.map((row) => ({
        sourceKind: row.sourceKind,
        uploadFileId: row.uploadFileId,
        sourcePhotoId: row.sourcePhotoId,
        fileName: row.fileName,
        materialId: row.materialId,
        sizeId: row.sizeId,
        frameId: row.frameId,
        glassId: row.glassId,
        quantity: row.quantity,
        note: row.note,
      })),
    };
    const sig = JSON.stringify(payload);
    if (checkoutKey.current?.sig !== sig) {
      checkoutKey.current = { sig, key: crypto.randomUUID() };
    }
    try {
      const order = await printService.createOrder(payload, checkoutKey.current.key);
      setCreatedOrder(order);
      if (order.paymentStatus === 'free' || order.status === 'received' || !order.activePayment) {
        toast.success('Đặt in thành công!');
        navigate(`/account/print/${order._id}?created=1`, { replace: true });
      } else {
        setStep('payment');
      }
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tạo đơn in ảnh.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSimulatePayment = async () => {
    const ref = createdOrder?.activePayment?.reference;
    if (!ref || simulating) return;
    setSimulating(true);
    if (simKey.current?.ref !== ref) simKey.current = { ref, key: crypto.randomUUID() };
    try {
      await paymentService.simulateDeposit(ref, simKey.current.key);
      const fresh = await printService.getOrder(createdOrder!._id);
      setCreatedOrder(fresh);
      if (fresh.status === 'paid' || fresh.status === 'received') {
        toast.success('Đã xác nhận thanh toán đơn in!');
        navigate(`/account/print/${fresh._id}?created=1`, { replace: true });
      }
    } catch (err) {
      toast.error(printApiError(err, 'Không thể mô phỏng thanh toán.'));
    } finally {
      setSimulating(false);
    }
  };

  if (loading) {
    return (
      <div className="customer-order-surface rounded-xl border p-6">
        <p>Đang tải cấu hình dịch vụ in ảnh…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="customer-order-surface rounded-xl border p-6 space-y-3" role="alert">
        <p>{loadError}</p>
        <Link to="/account/orders" className="app-back-link inline-flex items-center gap-2">
          <ArrowLeft size={16} /> Quay lại đơn của tôi
        </Link>
      </div>
    );
  }

  if (isAlbumMode && albumCtx && !albumCtx.eligible) {
    return (
      <div className="customer-order-surface rounded-xl border p-6 space-y-4">
        <Link
          to={
            sourceType === 'concept'
              ? `/account/concept-orders/${sourceOrderId}/delivery`
              : `/account/bookings/${sourceOrderId}/delivery`
          }
          className="app-back-link inline-flex items-center gap-2 text-sm"
        >
          <ArrowLeft size={16} /> Quay lại album ảnh
        </Link>
        <h1 className="customer-page-title">Chọn ảnh để in</h1>
        <p role="alert" className="text-destructive font-medium">
          {albumCtx.blockReason}
        </p>
      </div>
    );
  }

  const backTarget = isAlbumMode
    ? sourceType === 'concept'
      ? `/account/concept-orders/${sourceOrderId}/delivery`
      : `/account/bookings/${sourceOrderId}/delivery`
    : '/account/orders?tab=prints';

  const entitlement = albumCtx?.entitlement;
  const remainingGift = entitlement
    ? Math.max(0, entitlement.totalQuantity - entitlement.usedQuantity)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link to={backTarget} className="app-back-link inline-flex items-center gap-2 text-sm">
            <ArrowLeft size={16} /> {isAlbumMode ? 'Quay lại album ảnh' : 'Quay lại đơn của tôi'}
          </Link>
          <h1 className="customer-page-title mt-2">
            {isAlbumMode ? `Chọn ảnh để in · ${albumCtx?.packageName}` : 'In ảnh theo yêu cầu'}
          </h1>
          <p className="customer-copy">
            {isAlbumMode
              ? 'Chọn từ các ảnh final đã nghiệm thu, tự động áp dụng quyền lợi ảnh tặng của gói.'
              : 'Tải lên một hoặc nhiều ảnh, chọn chất liệu, kích thước, viền/khung, kính ép và đặt giao hàng.'}
          </p>
        </div>
        <Link to="/account/orders?tab=prints" className="customer-link text-sm font-medium">
          Xem các đơn in của tôi →
        </Link>
      </div>

      {isAlbumMode && entitlement && (
        <section className="customer-order-surface rounded-xl border p-4 space-y-1">
          <h2 className="font-semibold">Quyền lợi ảnh in được tặng từ gói {entitlement.packageName}</h2>
          <p className="text-sm">
            Còn lại: <strong>{remainingGift}</strong> / {entitlement.totalQuantity} ảnh miễn phí
            {entitlement.sizeName ? ` · Kích thước chuẩn: ${entitlement.sizeName}` : ''}
            {entitlement.materialName ? ` · Chất liệu: ${entitlement.materialName}` : ''}
            {entitlement.includeFrame ? ' · Có kèm khung' : ' · Chưa kèm khung'}
            {entitlement.includeGlass ? ' · Có kèm kính ép' : ' · Chưa kèm kính'}
            {entitlement.extraPrintPrice > 0
              ? ` · Phí ảnh vượt quota: ${money(entitlement.extraPrintPrice)}/ảnh`
              : ''}
            {entitlement.expiresAt
              ? ` · Hạn dùng: ${new Date(entitlement.expiresAt).toLocaleDateString('vi-VN')}`
              : ''}
          </p>
          {!entitlement.allowCustomConfig && (
            <p className="text-xs text-muted-foreground">
              Gói áp dụng cấu hình chuẩn cho lượt ảnh miễn phí; nếu đổi cấu hình khác sẽ cần xác
              nhận chi phí phát sinh.
            </p>
          )}
        </section>
      )}

      {step !== 'payment' && (
        <div className="flex flex-wrap gap-2 text-sm">
          {([
            ['select', isAlbumMode ? '1. Chọn ảnh final' : '1. Tải ảnh lên'],
            ['configure', `2. Cấu hình & Giỏ hàng (${cart.length})`],
            ['checkout', '3. Giao nhận & Xác nhận'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (key === 'select' || cart.length > 0) setStep(key);
              }}
              className={`rounded-lg border px-3 py-1.5 font-medium ${
                step === key ? 'bg-primary text-primary-foreground border-primary' : 'bg-card'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {step === 'select' && (
        <section className="customer-order-surface rounded-xl border p-5 space-y-4">
          {!isAlbumMode ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">Tải lên ảnh muốn in</h2>
                  <p className="text-sm text-muted-foreground">
                    Hỗ trợ JPEG, PNG, WebP (tối đa 25MB/tệp, nhiều ảnh cùng lúc).
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
                  <Upload size={16} />
                  {uploading ? 'Đang tải ảnh…' : 'Chọn ảnh tải lên'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    disabled={uploading}
                    className="sr-only"
                    onChange={(e) => {
                      void handleUploadFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {uploads.length === 0 && cart.length === 0 ? (
                <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                  <ImagePlus className="mx-auto mb-2 h-8 w-8 opacity-60" />
                  Chưa có ảnh nào được tải lên. Chọn ảnh để bắt đầu cấu hình in.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                  {cart.map((row) => (
                    <div key={row.uid} className="rounded-lg border bg-card p-2 space-y-2">
                      <PrintProtectedImage
                        src={row.thumbnailUrl}
                        alt={row.fileName}
                        className="h-36 w-full rounded object-cover"
                      />
                      <p className="truncate text-xs font-medium">{row.fileName}</p>
                      <button
                        type="button"
                        onClick={() => void removeCartRow(row)}
                        className="inline-flex items-center gap-1 text-xs text-destructive"
                      >
                        <Trash2 size={12} /> Xoá khỏi giỏ
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">
                  Chọn ảnh final từ album ({cart.length} ảnh đã chọn)
                </h2>
                <span className="text-sm text-muted-foreground">
                  Tổng ảnh final có sẵn: {albumCtx?.photos.length || 0}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
                {(albumCtx?.photos || []).map((photo) => {
                  const selected = cart.some((item) => item.sourcePhotoId === photo.id);
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => toggleAlbumPhoto(photo)}
                      className={`rounded-lg border p-2 text-left transition ${
                        selected ? 'border-primary ring-2 ring-primary/30' : 'bg-card'
                      }`}
                    >
                      <div className="relative">
                        <PrintProtectedImage
                          src={photo.thumbnailUrl}
                          alt={photo.fileName}
                          className="h-36 w-full rounded object-cover"
                        />
                        {selected && (
                          <span className="absolute right-2 top-2 rounded-full bg-primary p-1 text-primary-foreground">
                            <Check size={14} />
                          </span>
                        )}
                      </div>
                      <p className="mt-2 truncate text-xs font-medium">{photo.fileName}</p>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="flex justify-end pt-2">
            <OrderButton
              type="button"
              disabled={cart.length === 0}
              onClick={() => setStep('configure')}
            >
              Tiếp tục chọn chất liệu & kích thước ({cart.length})
            </OrderButton>
          </div>
        </section>
      )}

      {step === 'configure' && catalog && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <section className="space-y-4">
            {cart.map((row, idx) => {
              const priced = quote?.items[idx];
              return (
                <div key={row.uid} className="customer-order-surface rounded-xl border p-4 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <PrintProtectedImage
                        src={row.thumbnailUrl}
                        alt={row.fileName}
                        className="h-20 w-20 rounded-lg object-cover shrink-0"
                      />
                      <div>
                        <p className="font-semibold">{row.fileName}</p>
                        {priced && (
                          <p className="text-xs text-muted-foreground">
                            {priced.freeUnits > 0 ? (
                              <span className="font-medium text-emerald-600">
                                Miễn phí {priced.freeUnits} bản
                                {priced.paidUnits > 0 ? ` · Tính phí ${priced.paidUnits} bản` : ''}
                              </span>
                            ) : (
                              `Tính phí ${row.quantity} bản`
                            )}
                          </p>
                        )}
                        {priced && (
                          <p className="text-sm font-semibold mt-1">
                            Thành tiền ảnh này: {money(priced.lineTotal)}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => duplicateCartRow(row)}
                        className="rounded border px-2.5 py-1 text-xs hover:bg-muted"
                      >
                        + Thêm cấu hình khác cho ảnh này
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeCartRow(row)}
                        className="rounded border border-destructive/30 px-2.5 py-1 text-xs text-destructive"
                      >
                        Xoá
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-5">
                    <label className="text-xs space-y-1">
                      <span className="font-medium">Chất liệu in</span>
                      <select
                        className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
                        value={row.materialId}
                        onChange={(e) => updateCartRow(row.uid, { materialId: e.target.value })}
                      >
                        {catalog.materials.map((m) => (
                          <option key={m._id} value={m._id}>
                            {m.name} (+{money(m.extraPrice)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="font-medium">Kích thước</span>
                      <select
                        className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
                        value={row.sizeId}
                        onChange={(e) => updateCartRow(row.uid, { sizeId: e.target.value })}
                      >
                        {catalog.sizes.map((s) => (
                          <option key={s._id} value={s._id}>
                            {s.name} (+{money(s.extraPrice)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="font-medium">Viền / khung</span>
                      <select
                        className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
                        value={row.frameId}
                        onChange={(e) => updateCartRow(row.uid, { frameId: e.target.value })}
                      >
                        {catalog.frames.map((f) => (
                          <option key={f._id} value={f._id}>
                            {f.name} (+{money(f.extraPrice)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="font-medium">Lớp kính ép</span>
                      <select
                        className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
                        value={row.glassId}
                        onChange={(e) => updateCartRow(row.uid, { glassId: e.target.value })}
                      >
                        {catalog.glasses.map((g) => (
                          <option key={g._id} value={g._id}>
                            {g.name} (+{money(g.extraPrice)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="font-medium">Số lượng</span>
                      <input
                        type="number"
                        min={1}
                        max={500}
                        className="w-full rounded-md border bg-background px-2.5 py-2 text-sm"
                        value={row.quantity}
                        onChange={(e) =>
                          updateCartRow(row.uid, {
                            quantity: Math.max(1, Math.min(500, Number(e.target.value) || 1)),
                          })
                        }
                      />
                    </label>
                  </div>
                </div>
              );
            })}
          </section>

          <aside className="customer-order-surface rounded-xl border p-5 space-y-4 h-fit">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <ShoppingCart size={18} /> Chi tiết giá tạm tính
            </h2>
            {quoteError && (
              <p role="alert" className="text-sm text-destructive">
                {quoteError}
              </p>
            )}
            {quote && (
              <dl className="space-y-2 text-sm">
                {isAlbumMode && (
                  <>
                    <div className="flex justify-between">
                      <dt>Ảnh tặng còn lại ban đầu</dt>
                      <dd>{quote.remainingGiftBefore} ảnh</dd>
                    </div>
                    <div className="flex justify-between text-emerald-600">
                      <dt>Ảnh miễn phí được trừ</dt>
                      <dd>{quote.freeImagesUsed} ảnh</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Ảnh phát sinh tính phí</dt>
                      <dd>{quote.extraImagesCount} ảnh</dd>
                    </div>
                  </>
                )}
                <div className="flex justify-between">
                  <dt>Tiền in ảnh</dt>
                  <dd>{money(quote.printSubtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Tiền viền / khung</dt>
                  <dd>{money(quote.frameSubtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Tiền kính ép</dt>
                  <dd>{money(quote.glassSubtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Phí vận chuyển</dt>
                  <dd>{money(quote.shippingFee)}</dd>
                </div>
                {quote.giftDiscount > 0 && (
                  <div className="flex justify-between text-emerald-600">
                    <dt>Giảm giá / ảnh tặng</dt>
                    <dd>-{money(quote.giftDiscount)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t pt-2 text-base font-bold">
                  <dt>Tổng cần thanh toán</dt>
                  <dd>{money(quote.totalToPay)}</dd>
                </div>
              </dl>
            )}
            <OrderButton
              type="button"
              className="w-full"
              disabled={cart.length === 0}
              onClick={() => setStep('checkout')}
            >
              Xác nhận giỏ hàng & Địa chỉ
            </OrderButton>
          </aside>
        </div>
      )}

      {step === 'checkout' && (
        <section className="customer-order-surface rounded-xl border p-6 space-y-5 max-w-3xl">
          <h2 className="text-lg font-semibold">Thông tin nhận hàng</h2>
          <div className="flex gap-4 text-sm">
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                checked={deliveryMethod === 'delivery'}
                onChange={() => setDeliveryMethod('delivery')}
              />
              Giao hàng tận nơi
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                checked={deliveryMethod === 'pickup'}
                onChange={() => setDeliveryMethod('pickup')}
              />
              Nhận trực tiếp tại Studio (Miễn phí vận chuyển)
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-sm space-y-1">
              <span className="font-medium">Họ tên người nhận *</span>
              <input
                className="w-full rounded-md border bg-background px-3 py-2"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
              {formErrors.recipientName && (
                <p className="text-xs text-destructive">{formErrors.recipientName}</p>
              )}
            </label>
            <label className="text-sm space-y-1">
              <span className="font-medium">Số điện thoại *</span>
              <input
                className="w-full rounded-md border bg-background px-3 py-2"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0901234567"
              />
              {formErrors.phone && <p className="text-xs text-destructive">{formErrors.phone}</p>}
            </label>
            {deliveryMethod === 'delivery' && (
              <label className="text-sm space-y-1 sm:col-span-2">
                <span className="font-medium">Địa chỉ nhận hàng *</span>
                <input
                  className="w-full rounded-md border bg-background px-3 py-2"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành..."
                />
                {formErrors.address && (
                  <p className="text-xs text-destructive">{formErrors.address}</p>
                )}
              </label>
            )}
            <label className="text-sm space-y-1 sm:col-span-2">
              <span className="font-medium">Ghi chú giao nhận</span>
              <input
                className="w-full rounded-md border bg-background px-3 py-2"
                value={shippingNote}
                onChange={(e) => setShippingNote(e.target.value)}
              />
            </label>
            <label className="text-sm space-y-1 sm:col-span-2">
              <span className="font-medium">Ghi chú thêm cho Studio</span>
              <textarea
                rows={2}
                className="w-full rounded-md border bg-background px-3 py-2"
                value={customerNote}
                onChange={(e) => setCustomerNote(e.target.value)}
              />
            </label>
          </div>

          {quote && (
            <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span>Tiền in ảnh + khung + kính + ship:</span>
                <strong className="text-base">{money(quote.totalToPay)}</strong>
              </div>
              {quote.totalToPay === 0 && isAlbumMode && (
                <p className="flex items-center gap-2 text-emerald-600 font-medium">
                  <CheckCircle2 size={16} /> Toàn bộ ảnh nằm trong quyền lợi được tặng — không yêu cầu
                  thanh toán.
                </p>
              )}
              {isAlbumMode && quote.totalToPay > 0 && (
                <label className="flex items-start gap-2 pt-2">
                  <input
                    type="checkbox"
                    checked={confirmExtra}
                    onChange={(e) => setConfirmExtra(e.target.checked)}
                  />
                  <span>
                    Tôi xác nhận phần chi phí phát sinh ({money(quote.totalToPay)}) vượt quyền lợi ảnh
                    tặng hoặc phụ kiện khung/kính đi kèm.
                  </span>
                </label>
              )}
              {formErrors.confirmExtra && (
                <p className="text-xs text-destructive">{formErrors.confirmExtra}</p>
              )}
            </div>
          )}

          <div className="flex flex-wrap justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep('configure')}
              className="rounded-lg border px-4 py-2 text-sm"
            >
              Quay lại giỏ hàng
            </button>
            <OrderButton type="button" disabled={submitting} onClick={() => void handleCheckout()}>
              {submitting
                ? 'Đang xử lý…'
                : quote?.totalToPay === 0 && isAlbumMode
                  ? 'Xác nhận đặt in miễn phí'
                  : 'Tiếp tục thanh toán SePay'}
            </OrderButton>
          </div>
        </section>
      )}

      {step === 'payment' && createdOrder?.activePayment && (
        <section className="customer-order-surface rounded-xl border p-6 space-y-4 max-w-2xl">
          <h2 className="text-lg font-semibold">
            Thanh toán đơn in ảnh · {createdOrder.orderCode}
          </h2>
          {createdOrder.activePayment.expiresAt && (
            <PaymentCountdown expiresAt={createdOrder.activePayment.expiresAt} now={now} />
          )}
          <div className="grid gap-5 sm:grid-cols-[220px_minmax(0,1fr)]">
            <div>
              {createdOrder.activePayment.qrUrl &&
              Date.parse(createdOrder.activePayment.expiresAt || '') > now ? (
                <img
                  src={createdOrder.activePayment.qrUrl}
                  alt="Mã QR thanh toán đơn in ảnh"
                  width={220}
                  height={220}
                  className="rounded-lg bg-white p-2"
                />
              ) : (
                <p className="text-sm text-destructive">Mã QR không còn hiệu lực.</p>
              )}
            </div>
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Số tiền cần thanh toán</dt>
                <dd className="text-xl font-bold">{money(createdOrder.activePayment.amount)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Ngân hàng</dt>
                <dd>{createdOrder.activePayment.bankName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Chủ tài khoản</dt>
                <dd>{createdOrder.activePayment.accountName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Số tài khoản</dt>
                <dd>{createdOrder.activePayment.accountNumber}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Nội dung chuyển khoản</dt>
                <dd className="font-semibold">{createdOrder.activePayment.reference}</dd>
              </div>
            </dl>
          </div>
          {createdOrder.activePayment.demoSimulation && (
            <div>
              <OrderButton
                type="button"
                disabled={simulating}
                onClick={() => void handleSimulatePayment()}
              >
                {simulating ? 'Đang xác nhận…' : 'Giả lập thanh toán'}
              </OrderButton>
            </div>
          )}
          <div className="pt-2">
            <Link to={`/account/print/${createdOrder._id}`} className="customer-link text-sm">
              Xem chi tiết đơn in →
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
