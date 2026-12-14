import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { CustomerButton } from './CustomerButton';
import { CustomerPrice } from './CustomerPrice';
import { CustomerOrdersWorkspace } from './CustomerOrdersWorkspace';
import { RentalOrderProgress } from './RentalOrderProgress';
import { vietnamDisplayDate as day } from '../../utils/vietnamCalendarDate';
import {
  rentalService,
  rentalLabels,
  rentalStageLabels,
  normalizeRentalView,
  rentalError,
  type RentalOrder,
} from '../../services/rentalService';

const linesFor = (order: RentalOrder) => order.quote?.lines ?? order.requestedLines;
const titleFor = (order: RentalOrder) => {
  const lines = linesFor(order);
  return `${new Set(lines.map((line) => line.costumeId)).size} mẫu trang phục · ${lines.reduce((sum, line) => sum + line.quantity, 0)} món`;
};

function RentalPreview({ order }: { order: RentalOrder }) {
  const awaitingDeposit = order.autoCheckout && order.status === 'awaiting_deposit';
  const location = useLocation();
  const terminal = ['cancelled', 'rejected', 'expired'].includes(order.status);
  const completed = order.status === 'completed';
  const accepted = !!order.quote?.acceptedAt;
  const message =
    order.reservationIssue ||
    (terminal
      ? 'Yêu cầu đã kết thúc. Mở hồ sơ để xem phản hồi và các khoản tiền liên quan.'
      : completed
        ? 'Đơn thuê đã hoàn tất. Bạn có thể mở hồ sơ để xem lại thông tin giao nhận và thanh toán.'
        : order.change && ['requested', 'proposed'].includes(order.change.status)
          ? 'Đơn có yêu cầu thay đổi. Mở hồ sơ để xem phản hồi và xác nhận với studio.'
          : order.autoCheckout && order.status === 'awaiting_deposit'
            ? 'Thanh toán cọc để xác nhận giữ trang phục trong kỳ thuê đã chọn.'
            : order.quote && !accepted
              ? 'Báo giá đã sẵn sàng. Mở hồ sơ để xem và xác nhận với studio.'
              : 'Mở hồ sơ để xem thông tin giữ hàng, giao nhận và các bước tiếp theo với studio.');
  return (
    <section className="customer-orders-preview" aria-labelledby="selected-order-title">
      <header>
        <p className="customer-orders-workspace__muted">Đơn thuê trang phục</p>
        <div className="customer-orders-preview__title">
          <h2 id="selected-order-title">{titleFor(order)}</h2>
          <span className={`customer-orders-state ${completed || terminal ? 'is-neutral' : ''}`}>
            {rentalLabels[order.status] || order.status}
          </span>
        </div>
        <p className="customer-orders-workspace__muted">{order.contactName}</p>
      </header>
      <dl className="customer-orders-preview__schedule">
        <div>
          <dt>Ngày nhận{order.quote ? '' : ' dự kiến'}</dt>
          <dd>{day(order.quote?.receiveDate || order.requestedReceiveDate)}</dd>
        </div>
        <div>
          <dt>Ngày trả{order.quote ? '' : ' dự kiến'}</dt>
          <dd>{day(order.quote?.returnDate || order.requestedReturnDate)}</dd>
        </div>
      </dl>
      {order.quote?.fee !== undefined && (
        <p>
          <CustomerPrice amount={order.quote.fee} label="Tiền thuê:" />
        </p>
      )}
      {order.payment && (
        <p>
          <CustomerPrice
            amount={order.payment.refundDue || order.payment.due}
            label={order.payment.refundDue ? 'Cần hoàn:' : 'Còn thanh toán:'}
          />
        </p>
      )}
      <RentalOrderProgress order={order} />
      <footer className="customer-orders-preview__footer">
        <p>{message}</p>
        <CustomerButton asChild>
          <Link
            to={`/account/rentals/${order._id}${awaitingDeposit ? '?payment=deposit' : ''}`}
            state={{ ordersReturnTo: `${location.pathname}${location.search}` }}
          >
            {awaitingDeposit ? 'Thanh toán cọc' : 'Xem hồ sơ đầy đủ'}{' '}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </CustomerButton>
      </footer>
    </section>
  );
}

export function CustomerRentalOrders() {
  const [params, setParams] = useSearchParams();
  const requestedView = params.get('view') || '';
  const view = normalizeRentalView(requestedView);
  const requestedPage = Number(params.get('page') || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100000
      ? requestedPage
      : 1;
  const [items, setItems] = useState<RentalOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const selected = items.find((item) => item._id === params.get('order')) || items[0];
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
    rentalService
      .list(page, view)
      .then((result) => {
        if (active) {
          setItems(result.data);
          setTotal(result.pagination.total);
        }
      })
      .catch((failure: unknown) => {
        if (active) setError(rentalError(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, view, reload]);
  return (
    <CustomerOrdersWorkspace
      statusOptions={rentalStageLabels}
      kind="thuê trang phục"
      loading={loading}
      error={error}
      total={total}
      page={page}
      view={view}
      emptyMessage="Chưa có đơn thuê"
      onViewChange={(value) => changeList(value)}
      onPageChange={(value) => changeList(view, value)}
      onReload={() => setReload((value) => value + 1)}
      preview={selected ? <RentalPreview order={selected} /> : null}
    >
      {items.map((item) => (
        <li key={item._id}>
          <button
            className="customer-orders-list__item--text"
            type="button"
            aria-pressed={selected?._id === item._id}
            aria-controls="selected-order-panel"
            onClick={() =>
              setParams(
                (current) => {
                  current.set('order', item._id);
                  return current;
                },
                { replace: true },
              )
            }
          >
            <span className="customer-orders-list__item-heading">
              <span>{titleFor(item)}</span>
              <span
                className={`customer-orders-state ${['completed', 'cancelled', 'rejected', 'expired'].includes(item.status) ? 'is-neutral' : ''}`}
              >
                {rentalLabels[item.status] || item.status}
              </span>
            </span>
            <span className="customer-orders-workspace__muted">{item.contactName}</span>
            <span className="customer-orders-workspace__muted">
              {day(item.quote?.receiveDate || item.requestedReceiveDate)} –{' '}
              {day(item.quote?.returnDate || item.requestedReturnDate)}
            </span>
          </button>
        </li>
      ))}
    </CustomerOrdersWorkspace>
  );
}
