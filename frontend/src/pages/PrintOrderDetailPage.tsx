import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, PackageCheck, Truck } from 'lucide-react';
import { toast } from 'react-toastify';
import { CustomerOrderProfile } from '@/components/customer/CustomerOrderProfile';
import { PrintOrderProgress } from '@/components/customer/PrintOrderProgress';
import { PaymentCountdown } from '@/components/customer/PaymentCountdown';
import { usePaymentClock } from '@/components/customer/usePaymentClock';
import { OrderButton } from '@/components/customer/CustomerOrderControls';
import { printApiError, printService, type PrintOrderDto } from '@/services/printService';
import { paymentService } from '@/services/paymentService';

const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;
const paymentStateLabels = {
  pending: 'Chờ thanh toán',
  paid: 'Đã thanh toán',
  void: 'Đã hủy',
  refunded: 'Đã hoàn tiền',
  expired: 'Hết hạn',
  unavailable: 'Không khả dụng',
};

export default function PrintOrderDetailPage() {
  const { id = '' } = useParams();
  const [search] = useSearchParams();
  const location = useLocation();
  const returnTo = location.state?.ordersReturnTo;
  const backTo =
    typeof returnTo === 'string' &&
    (returnTo === '/account/orders' || returnTo.startsWith('/account/orders?'))
      ? returnTo
      : '/account/orders?tab=prints';
  const justCreated = search.get('created') === '1';
  const now = usePaymentClock();

  const [order, setOrder] = useState<PrintOrderDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const simKey = useRef<{ ref: string; key: string } | null>(null);

  const load = useCallback(async () => {
    const data = await printService.getOrder(id);
    setOrder(data);
  }, [id]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    printService
      .getOrder(id)
      .then((data) => {
        if (active) setOrder(data);
      })
      .catch((err) => {
        if (active) setError(printApiError(err, 'Không tải được chi tiết đơn in.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (!order || order.status !== 'awaiting_payment') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load().catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [order, load]);

  const handleCancel = async () => {
    if (!order || cancelling) return;
    setCancelling(true);
    try {
      const updated = await printService.cancelOrder(order._id, 'Khách hàng hủy đơn in.');
      setOrder(updated);
      toast.success('Đã hủy đơn in ảnh.');
    } catch (err) {
      toast.error(printApiError(err, 'Không thể hủy đơn.'));
    } finally {
      setCancelling(false);
    }
  };

  const handleSimulate = async () => {
    const ref = order?.activePayment?.reference;
    if (
      !ref ||
      simulating ||
      order?.activePayment?.status !== 'pending' ||
      Date.parse(order.activePayment.expiresAt || '') <= Date.now()
    )
      return;
    setSimulating(true);
    if (simKey.current?.ref !== ref) simKey.current = { ref, key: crypto.randomUUID() };
    try {
      await paymentService.simulateDeposit(ref, simKey.current.key);
      await load();
      toast.success('Đã ghi nhận thanh toán SePay.');
    } catch (err) {
      toast.error(printApiError(err, 'Chưa thể mô phỏng thanh toán.'));
    } finally {
      setSimulating(false);
    }
  };

  if (loading) {
    return (
      <div className="customer-order-surface rounded-xl border p-6">
        <p>Đang tải đơn in ảnh…</p>
      </div>
    );
  }
  if (error || !order) {
    return (
      <div className="customer-order-surface rounded-xl border p-6 space-y-3" role="alert">
        <p>{error || 'Không tìm thấy đơn in.'}</p>
        <Link
          to="/account/orders?tab=prints"
          className="app-back-link inline-flex items-center gap-2"
        >
          <ArrowLeft size={16} /> Quay lại danh sách đơn in
        </Link>
      </div>
    );
  }

  const settled = ['paid', 'free'].includes(order.paymentStatus);
  return (
    <CustomerOrderProfile
      title="Hồ sơ đơn in ảnh"
      status={order.statusLabel}
      subtitle={`${order.source === 'album' ? `Từ album · ${order.packageName || order.albumServiceType || ''}` : 'In độc lập'} · ${order.items.length} ảnh · ${order.pricing.totalCopies} bản in`}
      backTo={backTo}
      onReload={() => {
        setError('');
        void load().catch((err) => setError(printApiError(err, 'Không tải được đơn in.')));
      }}
      progress={<PrintOrderProgress order={order} />}
      facts={[
        {
          label: 'Ngày đặt',
          value: new Date(order.createdAt).toLocaleDateString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
          }),
        },
        { label: 'Số ảnh', value: `${order.items.length} ảnh` },
        { label: 'Tổng số bản', value: `${order.pricing.totalCopies} bản` },
      ]}
      sidebar={
        <>
          <p>
            {order.status === 'awaiting_payment'
              ? 'Thanh toán trong hạn để xác nhận đơn in.'
              : order.status === 'cancelled'
                ? 'Đơn in đã được hủy. Xem lịch sử và thông tin thanh toán trong hồ sơ.'
                : order.status === 'issue'
                  ? 'Đơn in có vấn đề cần studio xử lý. Theo dõi ghi chú bên dưới.'
                  : order.status === 'completed'
                    ? 'Đơn in đã hoàn tất.'
                    : 'Studio đang xử lý đơn in. Bạn chưa cần thao tác thêm.'}
          </p>
          {settled && <p className="font-medium">Đã thanh toán đủ</p>}
          <section className="customer-order-surface rounded-xl border p-5 space-y-3">
            <h2 className="flex items-center gap-2 font-semibold">
              <PackageCheck size={18} /> Chi tiết thanh toán
            </h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <dt>Tiền in ảnh</dt>
                <dd>{money(order.pricing.printSubtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Tiền viền / khung</dt>
                <dd>{money(order.pricing.frameSubtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Tiền kính ép</dt>
                <dd>{money(order.pricing.glassSubtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Phí vận chuyển</dt>
                <dd>{money(order.pricing.shippingFee)}</dd>
              </div>
              {order.pricing.extraFee > 0 && (
                <div className="flex justify-between">
                  <dt>Phụ phí</dt>
                  <dd>{money(order.pricing.extraFee)}</dd>
                </div>
              )}
              {order.pricing.giftDiscount > 0 && (
                <div className="flex justify-between">
                  <dt>Ảnh tặng từ gói ({order.pricing.freeImagesUsed} bản)</dt>
                  <dd>-{money(order.pricing.giftDiscount)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t pt-3 font-semibold">
                <dt>Tổng thanh toán</dt>
                <dd>{money(order.pricing.totalToPay)}</dd>
              </div>
            </dl>
          </section>
          {order.status === 'awaiting_payment' && order.activePayment && (
            <section className="customer-order-surface rounded-xl border p-5 space-y-4">
              <h2 className="text-lg font-semibold">Thanh toán SePay để xác nhận đơn in</h2>
              {order.activePayment.expiresAt && (
                <PaymentCountdown expiresAt={order.activePayment.expiresAt} now={now} />
              )}
              {order.activePayment.status === 'pending' &&
              Date.parse(order.activePayment.expiresAt || '') > now ? (
                <div className="customer-order-profile__payment-details">
                  {order.activePayment.qrUrl &&
                    Date.parse(order.activePayment.expiresAt || '') > now && (
                      <img
                        src={order.activePayment.qrUrl}
                        alt="Mã QR thanh toán"
                        width={200}
                        height={200}
                        className="rounded-lg bg-white p-2"
                      />
                    )}
                  <dl className="space-y-1.5 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Số tiền</dt>
                      <dd className="text-lg font-bold">{money(order.activePayment.amount)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Ngân hàng / Số tài khoản</dt>
                      <dd>
                        {order.activePayment.bankName} · {order.activePayment.accountNumber} (
                        {order.activePayment.accountName})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Nội dung chuyển khoản</dt>
                      <dd className="font-semibold">{order.activePayment.reference}</dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <p>Phiên thanh toán không còn hiệu lực. Vui lòng tải lại hồ sơ để cập nhật.</p>
              )}
              {order.activePayment.demoSimulation &&
                Date.parse(order.activePayment.expiresAt || '') > now && (
                  <OrderButton
                    type="button"
                    disabled={simulating}
                    onClick={() => void handleSimulate()}
                  >
                    {simulating ? 'Đang xử lý…' : 'Giả lập thanh toán'}
                  </OrderButton>
                )}
            </section>
          )}

          {order.canCancel && (
            <OrderButton
              variant="outline"
              disabled={cancelling}
              onClick={() => void handleCancel()}
            >
              {cancelling ? 'Đang hủy…' : 'Hủy đơn in'}
            </OrderButton>
          )}
          <details>
            <summary>Lịch sử thanh toán</summary>
            {(order.payments ?? []).map((entry) => (
              <p key={entry.id}>
                {entry.kind === 'refund' ? 'Hoàn tiền' : 'Thanh toán'} ·{' '}
                {money(entry.kind === 'refund' ? entry.amount : entry.received)} ·{' '}
                {paymentStateLabels[entry.status]}
              </p>
            ))}
            {!order.payments?.length && <p>Chưa có giao dịch.</p>}
          </details>
        </>
      }
    >
      {justCreated && order.status !== 'awaiting_payment' && (
        <p role="status" className="customer-order-notice">
          <CheckCircle2 size={18} /> Đơn in ảnh đã được xác nhận thành công.
        </p>
      )}
      <section className="customer-order-surface">
        <h2>Danh sách ảnh in ({order.items.length} mục)</h2>
        <div className="overflow-x-auto">
          <table className="customer-order-profile__table">
            <caption className="sr-only">Chi tiết ảnh in</caption>
            <thead>
              <tr>
                <th scope="col">Ảnh</th>
                <th scope="col">Quy cách</th>
                <th scope="col">Số lượng</th>
                <th scope="col">Thành tiền</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item._id}>
                  <td>{item.fileName}</td>
                  <td>
                    {item.materialName} · {item.sizeName}
                    <br />
                    {item.frameName} · {item.glassName}
                  </td>
                  <td>
                    {item.quantity} bản{item.freeUnits > 0 && ` (${item.freeUnits} bản miễn phí)`}
                  </td>
                  <td>{money(item.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="customer-order-surface rounded-xl border p-5 space-y-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Truck size={18} /> Thông tin giao nhận & Studio
        </h2>
        {order.shipping && (
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Hình thức</dt>
              <dd>
                {order.shipping.deliveryMethod === 'pickup'
                  ? 'Nhận tại Studio'
                  : 'Giao hàng tận nơi'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Người nhận</dt>
              <dd>
                {order.shipping.recipientName} · {order.shipping.phone}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Địa chỉ</dt>
              <dd className="text-right">{order.shipping.address}</dd>
            </div>
            {order.shipping.carrier && (
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Đơn vị vận chuyển</dt>
                <dd>{order.shipping.carrier}</dd>
              </div>
            )}
            {order.shipping.trackingCode && (
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Mã vận đơn</dt>
                <dd className="font-semibold">{order.shipping.trackingCode}</dd>
              </div>
            )}
            {order.shipping.estimatedDeliveryAt && (
              <div className="flex justify-between gap-2">
                <dt className="text-muted-foreground">Ngày dự kiến giao</dt>
                <dd>{new Date(order.shipping.estimatedDeliveryAt).toLocaleDateString('vi-VN')}</dd>
              </div>
            )}
            {order.studioNote && (
              <div className="pt-2 border-t">
                <dt className="text-muted-foreground">Ghi chú của Studio</dt>
                <dd>{order.studioNote}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {order.customerNote && (
        <section className="customer-order-surface">
          <h2>Ghi chú của bạn</h2>
          <p className="whitespace-pre-wrap">{order.customerNote}</p>
        </section>
      )}
      <details>
        <summary>Lịch sử xử lý đơn in</summary>
        <section className="customer-order-surface rounded-xl border p-5 space-y-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <Clock size={18} /> Timeline xử lý đơn
          </h2>
          <ol className="space-y-3 text-sm">
            {order.statusHistory.map((step) => (
              <li key={step._id} className="border-l-2 border-primary/40 pl-3">
                <p className="font-medium">
                  {step.newStatusLabel}
                  {step.trackingCode ? ` · Mã vận đơn: ${step.trackingCode}` : ''}
                </p>
                <p className="text-xs text-muted-foreground">
                  {new Date(step.at).toLocaleString('vi-VN')}
                  {step.updatedByName ? ` · ${step.updatedByName}` : ''}
                </p>
                {step.note && <p className="text-xs mt-0.5">{step.note}</p>}
              </li>
            ))}
          </ol>
        </section>
      </details>
    </CustomerOrderProfile>
  );
}
