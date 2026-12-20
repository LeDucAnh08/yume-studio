import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Printer } from 'lucide-react';
import { CustomerButton } from './CustomerButton';
import { CustomerOrdersWorkspace } from './CustomerOrdersWorkspace';
import { CustomerPrice } from './CustomerPrice';
import { PrintOrderProgress } from './PrintOrderProgress';
import { vietnamDisplayDate as day } from '../../utils/vietnamCalendarDate';
import {
  PRINT_STATUS_LABELS,
  printApiError,
  printService,
  type PrintGiftEntitlementDto,
  type PrintOrderDto,
  type PrintOrderStatus,
} from '@/services/printService';

const sourceLabel = (order: PrintOrderDto) =>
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

function PrintPreview({ order }: { order: PrintOrderDto }) {
  const location = useLocation();
  const terminal = order.status === 'cancelled' || order.status === 'issue';
  const completed = order.status === 'completed';
  const awaitingPayment = order.status === 'awaiting_payment';
  const message = awaitingPayment
    ? 'Hoàn tất thanh toán trong hạn để xác nhận đơn in.'
    : order.status === 'cancelled'
      ? 'Đơn in đã được hủy. Mở hồ sơ để xem thông tin và các khoản liên quan.'
      : order.status === 'issue'
        ? 'Đơn in có vấn đề cần studio xử lý. Mở hồ sơ để theo dõi ghi chú.'
        : completed
          ? 'Đơn in đã hoàn tất. Bạn có thể mở hồ sơ để xem lại chi tiết.'
          : 'Studio đang xử lý đơn in. Mở hồ sơ để theo dõi tiến độ và thông tin giao nhận.';
  return (
    <section className="customer-orders-preview" aria-labelledby="selected-order-title">
      <header>
        <p className="customer-orders-workspace__muted">Đơn in ảnh · {sourceLabel(order)}</p>
        <div className="customer-orders-preview__title">
          <h2 id="selected-order-title">
            {order.items.length} ảnh · {order.pricing.totalCopies} bản in
          </h2>
          <span className={`customer-orders-state ${completed || terminal ? 'is-neutral' : ''}`}>
            {order.statusLabel}
          </span>
        </div>
        {order.shipping && (
          <p className="customer-orders-workspace__muted">
            {order.shipping.recipientName} ·{' '}
            {order.shipping.deliveryMethod === 'pickup' ? 'Nhận tại Studio' : 'Giao hàng tận nơi'}
          </p>
        )}
      </header>
      <dl className="customer-orders-preview__schedule">
        <div>
          <dt>Ngày đặt</dt>
          <dd>{day(order.createdAt)}</dd>
        </div>
        <div>
          <dt>Giao nhận</dt>
          <dd>
            {order.shipping?.deliveryMethod === 'pickup' ? 'Nhận tại Studio' : 'Giao hàng tận nơi'}
          </dd>
        </div>
      </dl>
      <p>
        <CustomerPrice amount={order.pricing.totalToPay} label="Tổng thanh toán:" />
      </p>
      <PrintOrderProgress order={order} />
      <footer className="customer-orders-preview__footer">
        <p>{message}</p>
        <CustomerButton asChild>
          <Link
            to={`/account/print/${order._id}`}
            state={{ ordersReturnTo: `${location.pathname}${location.search}` }}
          >
            {awaitingPayment ? 'Thanh toán đơn in' : 'Xem hồ sơ đầy đủ'}{' '}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </CustomerButton>
      </footer>
    </section>
  );
}

export function CustomerPrintOrders() {
  const [params, setParams] = useSearchParams();
  const requestedView = params.get('view') || '';
  const view = Object.prototype.hasOwnProperty.call(PRINT_STATUS_LABELS, requestedView)
    ? (requestedView as PrintOrderStatus)
    : '';
  const requestedPage = Number(params.get('page') || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000
      ? requestedPage
      : 1;
  const [orders, setOrders] = useState<PrintOrderDto[]>([]);
  const [total, setTotal] = useState(0);
  const [entitlements, setEntitlements] = useState<PrintGiftEntitlementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const selected = orders.find((order) => order._id === params.get('order')) || orders[0];

  const changeList = (nextView: string, nextPage = 1) =>
    setParams(
      (current) => {
        if (nextView) current.set('view', nextView);
        else current.delete('view');
        if (nextPage > 1) current.set('page', String(nextPage));
        else current.delete('page');
        current.delete('order');
        return current;
      },
      { replace: true },
    );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      printService.listOrders({ page, limit: 20, ...(view ? { status: view } : {}) }),
      printService.getMyEntitlements(),
    ])
      .then(([res, ents]) => {
        if (!active) return;
        setOrders(res.items);
        setTotal(res.total);
        setEntitlements(ents);
      })
      .catch((err) => {
        if (active) setError(printApiError(err, 'Không tải được danh sách đơn in ảnh.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, view, reload]);

  return (
    <>
      <div className="customer-orders__header mb-4">
        {entitlements.length > 0 ? (
          <section
            className="customer-order-notice flex-1"
            aria-label="Quyền lợi ảnh in được tặng từ các gói chụp"
          >
            <p className="font-semibold">Quyền lợi ảnh in được tặng từ các gói chụp:</p>
            <ul className="mt-1 space-y-1">
              {entitlements.map((ent, i) => (
                <li key={ent._id || i}>
                  {ent.packageName}: còn{' '}
                  <strong>{Math.max(0, ent.totalQuantity - ent.usedQuantity)}</strong> /{' '}
                  {ent.totalQuantity} ảnh
                  {ent.sizeName ? ` (${ent.sizeName})` : ''}
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <span />
        )}
        <CustomerButton asChild>
          <Link to="/account/print/new">
            <Printer size={16} aria-hidden="true" /> Tạo đơn in ảnh mới
          </Link>
        </CustomerButton>
      </div>
      <CustomerOrdersWorkspace
        kind="in ảnh"
        statusOptions={PRINT_STATUS_LABELS}
        loading={loading}
        error={error}
        total={total}
        page={page}
        view={view}
        emptyMessage="Bạn chưa có đơn in ảnh nào."
        onViewChange={(value) => changeList(value)}
        onPageChange={(value) => changeList(view, value)}
        onReload={() => setReload((value) => value + 1)}
        preview={selected ? <PrintPreview order={selected} /> : null}
      >
        {orders.map((order) => (
          <li key={order._id}>
            <button
              className="customer-orders-list__item--text"
              type="button"
              aria-pressed={selected?._id === order._id}
              aria-controls="selected-order-panel"
              onClick={() =>
                setParams(
                  (current) => {
                    current.set('order', order._id);
                    return current;
                  },
                  { replace: true },
                )
              }
            >
              <span className="customer-orders-list__item-heading">
                <span>{order.orderCode}</span>
                <span
                  className={`customer-orders-state ${['completed', 'cancelled', 'issue'].includes(order.status) ? 'is-neutral' : ''}`}
                >
                  {order.statusLabel}
                </span>
              </span>
              <span className="customer-orders-workspace__muted">
                {sourceLabel(order)} · {order.pricing.totalCopies} bản in
              </span>
              <span className="customer-orders-workspace__muted">{day(order.createdAt)}</span>
            </button>
          </li>
        ))}
      </CustomerOrdersWorkspace>
    </>
  );
}
