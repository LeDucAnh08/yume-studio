import { useCallback, useEffect, useState } from 'react';
import { Download, Eye, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import { toast } from 'react-toastify';
import {
  Badge,
  Button,
  FormField,
  Input,
  Modal,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui';
import { PrintProtectedImage } from '@/components/PrintProtectedImage';
import { OrderDeadlineBadge, OrderDeadlineBanner } from '@/components/OrderDeadlineBanner';
import { getPrintDeadline } from '@/utils/orderDeadline';
import {
  PRINT_STATUS_LABELS,
  printApiError,
  printService,
  type PrintOrderDto,
  type PrintOrderStatus,
} from '@/services/printService';
import { userService } from '@/services/userService';
import type { User } from '@/types';

const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;
const vnDate = (value?: string | null) =>
  value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Chưa thanh toán',
  pending: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  free: 'Miễn phí (tặng)',
  refunded: 'Đã hoàn tiền',
  partial_refund: 'Hoàn một phần',
};

const ALL_VALUE = '__all__';

export default function AdminPrintOrdersPage() {
  const [orders, setOrders] = useState<PrintOrderDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [coordinators, setCoordinators] = useState<User[]>([]);

  const [statusFilter, setStatusFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [paymentMethodFilter, setPaymentMethodFilter] = useState('');
  const [assignedToFilter, setAssignedToFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');

  const [detail, setDetail] = useState<PrintOrderDto | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const [nextStatus, setNextStatus] = useState<PrintOrderStatus>('received');
  const [trackingCode, setTrackingCode] = useState('');
  const [carrier, setCarrier] = useState('');
  const [estimatedDeliveryAt, setEstimatedDeliveryAt] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [studioNote, setStudioNote] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [supportNote, setSupportNote] = useState('');
  const [reconcileNote, setReconcileNote] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [previewOriginal, setPreviewOriginal] = useState<{ url: string; name: string } | null>(
    null,
  );

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const data = await printService.listOrders({
        page,
        limit: 20,
        status: statusFilter || undefined,
        source: sourceFilter || undefined,
        paymentMethod: paymentMethodFilter || undefined,
        assignedTo: assignedToFilter || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        search: search.trim() || undefined,
      });
      setOrders(data.items || []);
      setTotal(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tải danh sách đơn in ảnh.'));
    } finally {
      setLoading(false);
    }
  }, [
    page,
    statusFilter,
    sourceFilter,
    paymentMethodFilter,
    assignedToFilter,
    fromDate,
    toDate,
    search,
  ]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    userService
      .getCoordinators()
      .then((users) => setCoordinators(users || []))
      .catch(() => setCoordinators([]));
  }, []);

  const syncDetailForm = (order: PrintOrderDto) => {
    setDetail(order);
    setNextStatus(order.allowedTransitions[0] || order.status);
    setTrackingCode(order.shipping?.trackingCode || '');
    setCarrier(order.shipping?.carrier || '');
    setEstimatedDeliveryAt(
      order.shipping?.estimatedDeliveryAt
        ? new Date(order.shipping.estimatedDeliveryAt).toISOString().slice(0, 10)
        : '',
    );
    setAssignedTo(order.assignedTo?._id || '');
    setStudioNote(order.studioNote || '');
    setStatusNote('');
    setSupportNote('');
    setReconcileNote('');
    setRefundAmount('');
    setRefundNote('');
    setCancelReason('');
  };

  const openDetail = async (id: string) => {
    setBusy(true);
    try {
      const full = await printService.getOrder(id);
      syncDetailForm(full);
      setDetailOpen(true);
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tải chi tiết đơn in.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadOriginal = async (url: string, name: string) => {
    try {
      const sep = url.includes('?') ? '&' : '?';
      const blob = await printService.fetchProtectedBlob(`${url}${sep}download=true`);
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = name || 'anh-in-goc.jpg';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tải tệp ảnh gốc.'));
    }
  };

  const handleUpdateStatus = async (event: React.FormEvent) => {
    if (!detail) return;
    event.preventDefault();
    setBusy(true);
    try {
      const updated = await printService.updateStatus(detail._id, {
        expectedVersion: detail.version,
        status: nextStatus,
        trackingCode: trackingCode.trim() || undefined,
        carrier: carrier.trim() || undefined,
        estimatedDeliveryAt: estimatedDeliveryAt || null,
        assignedTo: assignedTo || null,
        studioNote,
        note: statusNote.trim() || undefined,
      });
      syncDetailForm(updated);
      toast.success('Đã cập nhật trạng thái đơn in.');
      void loadOrders();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể cập nhật trạng thái đơn in.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSupportNote = async () => {
    if (!detail || !supportNote.trim()) return;
    setBusy(true);
    try {
      const updated = await printService.addNote(detail._id, supportNote.trim());
      syncDetailForm(updated);
      toast.success('Đã lưu ghi chú.');
      void loadOrders();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể lưu ghi chú.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await printService.reconcileOrder(detail._id, {
        method: 'manual',
        note: reconcileNote.trim() || 'Admin xác nhận thu tiền thủ công',
      });
      syncDetailForm(updated);
      toast.success('Đã xác nhận thanh toán thủ công.');
      void loadOrders();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể xác nhận thanh toán.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async () => {
    if (!detail || !refundNote.trim()) {
      toast.error('Vui lòng nhập lý do hoàn tiền.');
      return;
    }
    setBusy(true);
    try {
      const updated = await printService.refundOrder(detail._id, {
        amount: refundAmount ? Number(refundAmount) : undefined,
        note: refundNote.trim(),
      });
      syncDetailForm(updated);
      toast.success('Đã ghi nhận hoàn tiền.');
      void loadOrders();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể hoàn tiền đơn in.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await printService.cancelOrder(detail._id, cancelReason.trim() || undefined);
      syncDetailForm(updated);
      toast.success('Đã hủy đơn in.');
      void loadOrders();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể hủy đơn in.'));
    } finally {
      setBusy(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Don in anh');
      sheet.columns = [
        { header: 'Mã đơn', key: 'orderCode', width: 20 },
        { header: 'Khách hàng', key: 'client', width: 24 },
        { header: 'Nguồn đơn', key: 'source', width: 16 },
        { header: 'Gói / Đơn chụp', key: 'packageName', width: 24 },
        { header: 'Số bản in', key: 'copies', width: 12 },
        { header: 'Tổng thanh toán', key: 'totalToPay', width: 16 },
        { header: 'Thanh toán', key: 'paymentStatus', width: 18 },
        { header: 'Trạng thái', key: 'statusLabel', width: 24 },
        { header: 'Mã vận đơn', key: 'trackingCode', width: 18 },
        { header: 'Người phụ trách', key: 'assignedTo', width: 20 },
        { header: 'Ngày tạo', key: 'createdAt', width: 22 },
      ];
      for (const order of orders) {
        sheet.addRow({
          orderCode: order.orderCode,
          client: order.client?.name || order.client?.username || '—',
          source:
            order.source === 'album' ? `Album (${order.albumServiceType || ''})` : 'In độc lập',
          packageName: order.packageName || '—',
          copies: order.pricing.totalCopies,
          totalToPay: order.pricing.totalToPay,
          paymentStatus: PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus,
          statusLabel: order.statusLabel,
          trackingCode: order.shipping?.trackingCode || '',
          assignedTo: order.assignedTo?.name || order.assignedTo?.username || '',
          createdAt: vnDate(order.createdAt),
        });
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `don-in-anh-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(printApiError(err, 'Không thể xuất file Excel.'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <PageHeader
          as="h1"
          title="Quản lý đơn in ảnh"
          description={`Tổng ${total} đơn in ảnh từ khách hàng (in độc lập & từ album)`}
          action={
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void loadOrders()}>
                <RefreshCw size={15} /> Làm mới
              </Button>
              <Button variant="outline" onClick={() => void handleExportExcel()}>
                <FileSpreadsheet size={15} /> Xuất Excel
              </Button>
            </div>
          }
        />

        <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            aria-label="Tìm theo mã đơn hoặc khách hàng"
            placeholder="Tìm mã đơn, tên khách..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
          <Select
            value={statusFilter || ALL_VALUE}
            onValueChange={(v) => {
              setPage(1);
              setStatusFilter(v === ALL_VALUE ? '' : v);
            }}
          >
            <SelectTrigger aria-label="Lọc trạng thái">
              <SelectValue placeholder="Tất cả trạng thái" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>Tất cả trạng thái</SelectItem>
              {(Object.keys(PRINT_STATUS_LABELS) as PrintOrderStatus[]).map((st) => (
                <SelectItem key={st} value={st}>
                  {PRINT_STATUS_LABELS[st]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={sourceFilter || ALL_VALUE}
            onValueChange={(v) => {
              setPage(1);
              setSourceFilter(v === ALL_VALUE ? '' : v);
            }}
          >
            <SelectTrigger aria-label="Lọc nguồn đơn">
              <SelectValue placeholder="Tất cả nguồn đơn" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>Tất cả nguồn đơn</SelectItem>
              <SelectItem value="standalone">In ảnh độc lập</SelectItem>
              <SelectItem value="album">Từ album đơn chụp</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={paymentMethodFilter || ALL_VALUE}
            onValueChange={(v) => {
              setPage(1);
              setPaymentMethodFilter(v === ALL_VALUE ? '' : v);
            }}
          >
            <SelectTrigger aria-label="Lọc phương thức thanh toán">
              <SelectValue placeholder="Tất cả thanh toán" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>Tất cả phương thức</SelectItem>
              <SelectItem value="sepay">SePay QR</SelectItem>
              <SelectItem value="manual">Thu thủ công</SelectItem>
              <SelectItem value="free">Miễn phí (ảnh tặng)</SelectItem>
            </SelectContent>
          </Select>

          <Input
            type="date"
            aria-label="Từ ngày"
            value={fromDate}
            onChange={(e) => {
              setPage(1);
              setFromDate(e.target.value);
            }}
          />
          <Input
            type="date"
            aria-label="Đến ngày"
            value={toDate}
            onChange={(e) => {
              setPage(1);
              setToDate(e.target.value);
            }}
          />
          <Select
            value={assignedToFilter || ALL_VALUE}
            onValueChange={(v) => {
              setPage(1);
              setAssignedToFilter(v === ALL_VALUE ? '' : v);
            }}
          >
            <SelectTrigger aria-label="Lọc người phụ trách">
              <SelectValue placeholder="Tất cả người phụ trách" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_VALUE}>Tất cả người phụ trách</SelectItem>
              {coordinators.map((c) => (
                <SelectItem key={c._id} value={c._id}>
                  {c.name || c.username}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            onClick={() => {
              setStatusFilter('');
              setSourceFilter('');
              setPaymentMethodFilter('');
              setAssignedToFilter('');
              setFromDate('');
              setToDate('');
              setSearch('');
              setPage(1);
            }}
          >
            Xóa bộ lọc
          </Button>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border bg-card">
          {loading ? (
            <p className="p-6 text-sm text-muted-foreground">Đang tải đơn in ảnh…</p>
          ) : orders.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Không tìm thấy đơn in nào phù hợp.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-3">Mã đơn</th>
                  <th className="px-3 py-3">Khách hàng</th>
                  <th className="px-3 py-3">Nguồn & Đơn chụp</th>
                  <th className="px-3 py-3">SL ảnh</th>
                  <th className="px-3 py-3">Tổng tiền</th>
                  <th className="px-3 py-3">Thanh toán</th>
                  <th className="px-3 py-3">Trạng thái xử lý</th>
                  <th className="px-3 py-3">Phụ trách</th>
                  <th className="px-3 py-3">Ngày tạo</th>
                  <th className="px-3 py-3 text-right">Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {orders.map((order) => (
                  <tr key={order._id} className="hover:bg-muted/20">
                    <td className="px-3 py-3 font-semibold">{order.orderCode}</td>
                    <td className="px-3 py-3">
                      {order.client?.name || order.client?.username || '—'}
                    </td>
                    <td className="px-3 py-3">
                      {order.source === 'album' ? (
                        <span>
                          Album {order.albumServiceType === 'yearbook' ? 'kỷ yếu' : 'concept'}
                          {order.packageName ? ` · ${order.packageName}` : ''}
                        </span>
                      ) : (
                        'In ảnh độc lập'
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {order.pricing.totalItems} file ({order.pricing.totalCopies} bản)
                    </td>
                    <td className="px-3 py-3 font-medium">{money(order.pricing.totalToPay)}</td>
                    <td className="px-3 py-3">
                      <Badge variant="outline">
                        {PAYMENT_STATUS_LABELS[order.paymentStatus] || order.paymentStatus}
                      </Badge>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <Badge>{order.statusLabel}</Badge>
                        <OrderDeadlineBadge
                          deadline={getPrintDeadline(
                            order.status,
                            order.shipping?.estimatedDeliveryAt,
                            order.confirmedAt,
                            order.createdAt,
                          )}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-muted-foreground">
                      {order.assignedTo?.name || order.assignedTo?.username || 'Chưa phân công'}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {vnDate(order.createdAt)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void openDetail(order._id)}
                      >
                        <Eye size={14} /> Xem & Xử lý
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Trang trước
            </Button>
            <span className="text-sm text-muted-foreground">
              Trang {page} / {totalPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Trang sau
            </Button>
          </div>
        )}
      </div>

      <Modal
        open={detailOpen && !!detail}
        onOpenChange={setDetailOpen}
        title={detail ? `Đơn in ${detail.orderCode} · ${detail.statusLabel}` : 'Chi tiết đơn in'}
        size="lg"
      >
        {detail && (
          <div className="max-h-[78vh] space-y-5 overflow-y-auto pr-1 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 print:hidden">
              <div className="space-x-2">
                <Badge>{detail.statusLabel}</Badge>
                <Badge variant="outline">
                  {PAYMENT_STATUS_LABELS[detail.paymentStatus] || detail.paymentStatus}
                </Badge>
                {detail.paymentReference && (
                  <span className="text-xs text-muted-foreground">
                    Mã TT: <strong>{detail.paymentReference}</strong>
                  </span>
                )}
              </div>
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                <Printer size={14} /> In phiếu sản xuất
              </Button>
            </div>

            <OrderDeadlineBanner
              deadline={getPrintDeadline(
                detail.status,
                detail.shipping?.estimatedDeliveryAt,
                detail.confirmedAt,
                detail.createdAt,
              )}
            />

            <div className="grid grid-cols-1 gap-4 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
              <div>
                <p>
                  <strong>Khách hàng:</strong>{' '}
                  {detail.client?.name || detail.client?.username || '—'}
                </p>
                <p>
                  <strong>Nguồn đơn:</strong>{' '}
                  {detail.source === 'album'
                    ? `Từ album ${detail.albumServiceType} (${detail.sourceOrderId})`
                    : 'In ảnh độc lập'}
                </p>
                {detail.packageName && (
                  <p>
                    <strong>Gói chụp:</strong> {detail.packageName}
                  </p>
                )}
              </div>
              <div>
                <p>
                  <strong>Người nhận:</strong> {detail.shipping?.recipientName || '—'} ·{' '}
                  {detail.shipping?.phone || '—'}
                </p>
                <p>
                  <strong>Hình thức:</strong>{' '}
                  {detail.shipping?.deliveryMethod === 'pickup'
                    ? 'Nhận tại studio'
                    : detail.shipping?.address || '—'}
                </p>
                {detail.shipping?.trackingCode && (
                  <p>
                    <strong>Vận đơn:</strong> {detail.shipping.carrier || ''} ·{' '}
                    {detail.shipping.trackingCode}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold">Danh sách ảnh cần in ({detail.items.length} file)</h3>
              <div className="space-y-2">
                {detail.items.map((item) => (
                  <div
                    key={item._id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-16 w-16 shrink-0 overflow-hidden rounded border bg-muted">
                        {item.thumbnailUrl && (
                          <PrintProtectedImage
                            src={item.thumbnailUrl}
                            alt={item.fileName}
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div>
                        <p className="font-medium">{item.fileName}</p>
                        <p className="text-xs text-muted-foreground">
                          {item.materialName} · {item.sizeName} · {item.frameName} ·{' '}
                          {item.glassName}
                        </p>
                        <p className="text-xs">
                          SL: <strong>{item.quantity}</strong>
                          {item.freeUnits > 0 ? ` (${item.freeUnits} ảnh tặng)` : ''} · Thành tiền:{' '}
                          <strong>{money(item.lineTotal)}</strong>
                        </p>
                        {item.note && <p className="text-xs italic">Ghi chú: {item.note}</p>}
                      </div>
                    </div>
                    {item.originalUrl && (
                      <div className="flex gap-1.5 print:hidden">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPreviewOriginal({ url: item.originalUrl, name: item.fileName })
                          }
                        >
                          <Eye size={14} /> Ảnh gốc
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void handleDownloadOriginal(item.originalUrl, item.fileName)
                          }
                        >
                          <Download size={14} /> Tải về
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border p-3 text-xs sm:text-sm">
              <div className="flex justify-between">
                <span>Tiền in ảnh + phát sinh</span>
                <span>{money(detail.pricing.printSubtotal + detail.pricing.extraFee)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tiền viền / khung</span>
                <span>{money(detail.pricing.frameSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tiền kính ép</span>
                <span>{money(detail.pricing.glassSubtotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Phí vận chuyển</span>
                <span>{money(detail.pricing.shippingFee)}</span>
              </div>
              {detail.pricing.giftDiscount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Ưu đãi ảnh tặng ({detail.pricing.freeImagesUsed} ảnh)</span>
                  <span>-{money(detail.pricing.giftDiscount)}</span>
                </div>
              )}
              <div className="mt-1 flex justify-between border-t pt-1 font-bold">
                <span>Tổng cần thanh toán</span>
                <span>{money(detail.pricing.totalToPay)}</span>
              </div>
            </div>

            {(detail.canUpdateStatus ?? detail.canManage) && (
              <form
                onSubmit={(e) => void handleUpdateStatus(e)}
                className="space-y-3 rounded-lg border p-3 print:hidden"
              >
                <h3 className="font-semibold">Cập nhật trạng thái & điều phối</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField label="Trạng thái mới" htmlFor="adm-print-status">
                    <Select
                      value={nextStatus}
                      onValueChange={(v) => setNextStatus(v as PrintOrderStatus)}
                    >
                      <SelectTrigger id="adm-print-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={detail.status}>
                          {PRINT_STATUS_LABELS[detail.status]} (giữ nguyên)
                        </SelectItem>
                        {detail.allowedTransitions.map((st) => (
                          <SelectItem key={st} value={st}>
                            {PRINT_STATUS_LABELS[st]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField label="Người phụ trách" htmlFor="adm-print-assignee">
                    <Select
                      value={assignedTo || ALL_VALUE}
                      onValueChange={(v) => setAssignedTo(v === ALL_VALUE ? '' : v)}
                    >
                      <SelectTrigger id="adm-print-assignee">
                        <SelectValue placeholder="Chưa phân công" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={ALL_VALUE}>Chưa phân công</SelectItem>
                        {coordinators.map((c) => (
                          <SelectItem key={c._id} value={c._id}>
                            {c.name || c.username}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>

                  <FormField label="Đơn vị vận chuyển" htmlFor="adm-print-carrier">
                    <Input
                      id="adm-print-carrier"
                      value={carrier}
                      onChange={(e) => setCarrier(e.target.value)}
                      placeholder="VD: GHTK, Viettel Post..."
                    />
                  </FormField>

                  <FormField label="Mã vận đơn" htmlFor="adm-print-tracking">
                    <Input
                      id="adm-print-tracking"
                      value={trackingCode}
                      onChange={(e) => setTrackingCode(e.target.value)}
                      placeholder="Bắt buộc khi chuyển Đang vận chuyển"
                    />
                  </FormField>

                  <FormField label="Ngày dự kiến giao" htmlFor="adm-print-eta">
                    <Input
                      id="adm-print-eta"
                      type="date"
                      value={estimatedDeliveryAt}
                      onChange={(e) => setEstimatedDeliveryAt(e.target.value)}
                    />
                  </FormField>

                  <FormField label="Ghi chú thay đổi" htmlFor="adm-print-log-note">
                    <Input
                      id="adm-print-log-note"
                      value={statusNote}
                      onChange={(e) => setStatusNote(e.target.value)}
                      placeholder="Lưu vào timeline xử lý"
                    />
                  </FormField>
                </div>

                <FormField label="Ghi chú Studio gửi khách hàng" htmlFor="adm-print-studio-note">
                  <Textarea
                    id="adm-print-studio-note"
                    rows={2}
                    value={studioNote}
                    onChange={(e) => setStudioNote(e.target.value)}
                  />
                </FormField>

                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy}>
                    Lưu cập nhật trạng thái
                  </Button>
                </div>
              </form>
            )}

            {detail.canManage && (
              <div className="grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-2 print:hidden">
                {detail.paymentStatus === 'pending' || detail.paymentStatus === 'unpaid' ? (
                  <div className="space-y-2">
                    <h4 className="font-semibold">Xác nhận thanh toán thủ công</h4>
                    <Input
                      placeholder="Ghi chú đối soát (VD: Đã nhận CK ngoài)"
                      value={reconcileNote}
                      onChange={(e) => setReconcileNote(e.target.value)}
                    />
                    <Button size="sm" disabled={busy} onClick={() => void handleReconcile()}>
                      Đánh dấu đã thanh toán
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <h4 className="font-semibold">Hoàn tiền đơn in</h4>
                    <Input
                      type="number"
                      placeholder="Số tiền hoàn (để trống = toàn bộ)"
                      value={refundAmount}
                      onChange={(e) => setRefundAmount(e.target.value)}
                    />
                    <Input
                      placeholder="Lý do hoàn tiền *"
                      value={refundNote}
                      onChange={(e) => setRefundNote(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleRefund()}
                    >
                      Ghi nhận hoàn tiền
                    </Button>
                  </div>
                )}

                {detail.canCancel && (
                  <div className="space-y-2">
                    <h4 className="font-semibold">Hủy đơn in</h4>
                    <Input
                      placeholder="Lý do hủy đơn"
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void handleCancelOrder()}
                    >
                      Hủy đơn in
                    </Button>
                  </div>
                )}
              </div>
            )}

            {detail.canSupport && (
              <div className="space-y-2 rounded-lg border p-3 print:hidden">
                <h4 className="font-semibold">Thêm ghi chú hỗ trợ / CSKH</h4>
                <div className="flex gap-2">
                  <Input
                    value={supportNote}
                    onChange={(e) => setSupportNote(e.target.value)}
                    placeholder="Ghi chú cho khách hoặc nội bộ..."
                  />
                  <Button
                    size="sm"
                    disabled={busy || !supportNote.trim()}
                    onClick={() => void handleSupportNote()}
                  >
                    Lưu ghi chú
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <h4 className="font-semibold">Lịch sử xử lý đơn in</h4>
              <ul className="space-y-1.5 text-xs">
                {detail.statusHistory.map((h) => (
                  <li key={h._id} className="rounded border px-2.5 py-2">
                    <div className="flex justify-between">
                      <strong>
                        {h.oldStatusLabel ? `${h.oldStatusLabel} → ` : ''}
                        {h.newStatusLabel}
                      </strong>
                      <span className="text-muted-foreground">{vnDate(h.at)}</span>
                    </div>
                    {h.updatedByName && (
                      <p className="text-muted-foreground">Cập nhật bởi: {h.updatedByName}</p>
                    )}
                    {h.trackingCode && <p>Mã vận đơn: {h.trackingCode}</p>}
                    {h.note && <p>{h.note}</p>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!previewOriginal}
        onOpenChange={(o) => !o && setPreviewOriginal(null)}
        title={previewOriginal?.name || 'Ảnh gốc chất lượng cao'}
        size="lg"
      >
        {previewOriginal && (
          <div className="flex max-h-[75vh] justify-center overflow-auto bg-black/5 p-2">
            <PrintProtectedImage
              src={previewOriginal.url}
              alt={previewOriginal.name}
              className="max-h-[70vh] w-auto object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
