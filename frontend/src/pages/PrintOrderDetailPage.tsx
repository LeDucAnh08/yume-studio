import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { CustomerOrderProfile } from '@/components/customer/CustomerOrderProfile';
import { CustomerPrice } from '@/components/customer/CustomerPrice';
import { CustomerPriceBreakdown } from '@/components/customer/CustomerPriceBreakdown';
import { PrintOrderProgress } from '@/components/customer/PrintOrderProgress';
import { PaymentCountdown } from '@/components/customer/PaymentCountdown';
import { usePaymentClock } from '@/components/customer/usePaymentClock';
import { OrderButton } from '@/components/customer/CustomerOrderControls';
import { printApiError, printService, type PrintOrderDto } from '@/services/printService';
import { paymentService } from '@/services/paymentService';
import { vietnamDisplayDate } from '@/utils/vietnamCalendarDate';
import { OrderDeadlineBanner } from '@/components/OrderDeadlineBanner';
import { getPrintDeadline } from '@/utils/orderDeadline';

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
      <section className="customer-orders customer-orders--detail">
        <p role="status" className="customer-order-surface">
          Đang tải đơn in ảnh…
        </p>
      </section>
    );
  }
  if (error || !order) {
    return (
      <section className="customer-orders customer-orders--detail">
        <div className="customer-order-error space-y-3" role="alert">
          <p>{error || 'Không tìm thấy đơn in.'}</p>
          <Link to={backTo} className="app-back-link inline-flex items-center gap-2">
            <ArrowLeft size={18} aria-hidden="true" /> Đơn của tôi
          </Link>
        </div>
      </section>
    );
  }

  const settled = ['paid', 'free'].includes(order.paymentStatus);
  const sourceLabel =
    order.source === 'album'
      ? [
          'Từ album',
          order.packageName ||
            (order.albumServiceType === 'yearbook'
              ? 'Kỉ yếu'
              : order.albumServiceType === 'concept'
                ? 'Concept'
                : ''),
        ]
          .filter(Boolean)
          .join(' · ')
      : 'In độc lập';
  const activePaymentOpen =
    order.activePayment?.status === 'pending' &&
    Date.parse(order.activePayment.expiresAt || '') > now;
  const deadline = getPrintDeadline(
    order.status,
    order.shipping?.estimatedDeliveryAt,
    order.confirmedAt,
    order.createdAt,
    now,
  );
  return (
    <CustomerOrderProfile
      title="Hồ sơ đơn in ảnh"
      status={deadline ? `${order.statusLabel} · ${deadline.badge}` : order.statusLabel}
      subtitle={`${sourceLabel} · ${order.items.length} ảnh · ${order.pricing.totalCopies} bản in`}
      backTo={backTo}
      busy={cancelling || simulating}
      onReload={() => {
        setError('');
        void load().catch((err) => setError(printApiError(err, 'Không tải được đơn in.')));
      }}
      progress={
        <>
          <OrderDeadlineBanner deadline={deadline} />
          <PrintOrderProgress order={order} />
        </>
      }
      facts={[
        {
          label: 'Ngày đặt',
          value: vietnamDisplayDate(order.createdAt),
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
          <CustomerPrice
            amount={order.pricing.totalToPay}
            label="Tổng tiền đơn in:"
            emphasis="total"
          />
          {settled && <p className="font-medium">Đã thanh toán đủ</p>}
          <section className="customer-order-surface">
            <h2 className="customer-section-title">Chi tiết thanh toán</h2>
            <CustomerPriceBreakdown
              items={[
                {
                  label: 'Tiền in ảnh',
                  value: <CustomerPrice amount={order.pricing.printSubtotal} />,
                },
                {
                  label: 'Tiền viền / khung',
                  value: <CustomerPrice amount={order.pricing.frameSubtotal} />,
                },
                {
                  label: 'Tiền kính ép',
                  value: <CustomerPrice amount={order.pricing.glassSubtotal} />,
                },
                {
                  label: 'Phí vận chuyển',
                  value: <CustomerPrice amount={order.pricing.shippingFee} />,
                },
                ...(order.pricing.extraFee > 0
                  ? [
                      {
                        label: 'Phụ phí',
                        value: <CustomerPrice amount={order.pricing.extraFee} />,
                      },
                    ]
                  : []),
                ...(order.pricing.giftDiscount > 0
                  ? [
                      {
                        label: `Ảnh tặng từ gói (${order.pricing.freeImagesUsed} bản)`,
                        value: (
                          <span className="customer-price">
                            <span className="customer-price__amount">
                              -{order.pricing.giftDiscount.toLocaleString('vi-VN')} ₫
                            </span>
                          </span>
                        ),
                      },
                    ]
                  : []),
                {
                  label: 'Tổng thanh toán',
                  value: (
                    <CustomerPrice
                      amount={order.pricing.totalToPay}
                      emphasis="total"
                      className={
                        order.status === 'awaiting_payment'
                          ? 'customer-order-profile__due'
                          : undefined
                      }
                    />
                  ),
                },
              ]}
            />
          </section>
          {order.status === 'awaiting_payment' && order.activePayment && (
            <section className="customer-order-surface customer-order-stack">
              <h2 className="customer-section-title">Thanh toán SePay để xác nhận đơn in</h2>
              {order.activePayment.expiresAt && (
                <PaymentCountdown expiresAt={order.activePayment.expiresAt} now={now} />
              )}
              {activePaymentOpen ? (
                <div className="customer-order-profile__payment-details">
                  {order.activePayment.qrUrl && (
                    <img
                      src={order.activePayment.qrUrl}
                      alt="Mã QR thanh toán"
                      width={200}
                      height={200}
                      className="rounded-lg bg-white p-2"
                    />
                  )}
                  <CustomerPriceBreakdown
                    items={[
                      {
                        label: 'Số tiền',
                        value: (
                          <CustomerPrice
                            amount={order.activePayment.amount}
                            emphasis="total"
                            className="customer-order-profile__due"
                          />
                        ),
                      },
                      {
                        label: 'Ngân hàng / Số tài khoản',
                        value: `${order.activePayment.bankName} · ${order.activePayment.accountNumber} (${order.activePayment.accountName})`,
                      },
                      {
                        label: 'Nội dung chuyển khoản',
                        value: (
                          <span className="font-semibold">{order.activePayment.reference}</span>
                        ),
                      },
                    ]}
                  />
                </div>
              ) : (
                <p className="customer-order-inset">
                  Phiên thanh toán không còn hiệu lực. Vui lòng tải lại hồ sơ để cập nhật.
                </p>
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
            <div className="customer-order-stack">
              {(order.payments ?? []).map((entry) => (
                <p key={entry.id} className="customer-order-inset">
                  {entry.kind === 'refund' ? 'Hoàn tiền' : 'Thanh toán'} ·{' '}
                  {money(entry.kind === 'refund' ? entry.amount : entry.received)} ·{' '}
                  {paymentStateLabels[entry.status]}
                </p>
              ))}
              {!order.payments?.length && <p className="customer-order-meta">Chưa có giao dịch.</p>}
            </div>
          </details>
        </>
      }
    >
      {justCreated && order.status !== 'awaiting_payment' && (
        <p role="status" className="customer-order-notice flex items-center gap-2">
          <CheckCircle2 size={18} aria-hidden="true" /> Đơn in ảnh đã được xác nhận thành công.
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
                    <div>
                      {item.materialName} · {item.sizeName}
                    </div>
                    <div className="customer-caption">
                      {item.frameName} · {item.glassName}
                    </div>
                  </td>
                  <td>
                    {item.quantity} bản{item.freeUnits > 0 && ` (${item.freeUnits} bản miễn phí)`}
                  </td>
                  <td>
                    <CustomerPrice amount={item.lineTotal} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="customer-order-surface">
        <h2>Thông tin giao nhận & Studio</h2>
        {order.shipping && (
          <CustomerPriceBreakdown
            items={[
              {
                label: 'Hình thức',
                value:
                  order.shipping.deliveryMethod === 'pickup'
                    ? 'Nhận tại Studio'
                    : 'Giao hàng tận nơi',
              },
              {
                label: 'Người nhận',
                value: `${order.shipping.recipientName} · ${order.shipping.phone}`,
              },
              {
                label: 'Địa chỉ',
                value: order.shipping.address,
              },
              ...(order.shipping.carrier
                ? [{ label: 'Đơn vị vận chuyển', value: order.shipping.carrier }]
                : []),
              ...(order.shipping.trackingCode
                ? [
                    {
                      label: 'Mã vận đơn',
                      value: <span className="font-semibold">{order.shipping.trackingCode}</span>,
                    },
                  ]
                : []),
              ...(order.shipping.estimatedDeliveryAt
                ? [
                    {
                      label: 'Ngày dự kiến giao',
                      value: vietnamDisplayDate(order.shipping.estimatedDeliveryAt),
                    },
                  ]
                : []),
            ]}
          />
        )}
        {order.studioNote && (
          <div className="customer-order-inset">
            <p className="customer-caption">Ghi chú của Studio</p>
            <p className="mt-1 whitespace-pre-wrap">{order.studioNote}</p>
          </div>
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
        {order.statusHistory.length ? (
          <ol className="mt-4 space-y-3">
            {order.statusHistory.map((step) => (
              <li key={step._id} className="customer-order-timeline-item">
                <p className="font-medium">
                  {step.newStatusLabel}
                  {step.trackingCode ? ` · Mã vận đơn: ${step.trackingCode}` : ''}
                </p>
                <p className="customer-caption">
                  {new Date(step.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  {step.updatedByName ? ` · ${step.updatedByName}` : ''}
                </p>
                {step.note && <p className="mt-1 whitespace-pre-wrap">{step.note}</p>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="customer-order-inset mt-4">Chưa có cập nhật xử lý đơn in.</p>
        )}
      </details>
    </CustomerOrderProfile>
  );
}
