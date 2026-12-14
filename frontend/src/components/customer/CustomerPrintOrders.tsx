import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import {
  PRINT_STATUS_LABELS,
  printApiError,
  printService,
  type PrintGiftEntitlementDto,
  type PrintOrderDto,
} from '@/services/printService';

const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

export function CustomerPrintOrders() {
  const [orders, setOrders] = useState<PrintOrderDto[]>([]);
  const [entitlements, setEntitlements] = useState<PrintGiftEntitlementDto[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      printService.listOrders({ page: 1, limit: 20, ...(status ? { status } : {}) }),
      printService.getMyEntitlements(),
    ])
      .then(([res, ents]) => {
        if (!active) return;
        setOrders(res.items);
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
  }, [status]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium" htmlFor="print-order-status-filter">
            Trạng thái
          </label>
          <select
            id="print-order-status-filter"
            className="rounded-md border bg-background px-3 py-1.5 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">Tất cả</option>
            {Object.entries(PRINT_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <Link
          to="/account/print/new"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          <Printer size={16} /> Tạo đơn in ảnh mới
        </Link>
      </div>

      {entitlements.length > 0 && (
        <div className="rounded-xl border bg-card p-4 space-y-1 text-sm">
          <p className="font-semibold">Quyền lợi ảnh in được tặng từ các gói chụp:</p>
          <ul className="space-y-1">
            {entitlements.map((ent, i) => (
              <li key={ent._id || i}>
                {ent.packageName}: còn{' '}
                <strong>{Math.max(0, ent.totalQuantity - ent.usedQuantity)}</strong> /{' '}
                {ent.totalQuantity} ảnh
                {ent.sizeName ? ` (${ent.sizeName})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Đang tải đơn in ảnh…</p>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border p-6 text-center text-sm text-muted-foreground">
          Bạn chưa có đơn in ảnh nào.
        </div>
      ) : (
        <div className="space-y-3">
          {orders.map((order) => (
            <div
              key={order._id}
              className="customer-order-surface flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-base">{order.orderCode}</strong>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                    {order.statusLabel}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {order.source === 'album' ? 'Từ album' : 'In độc lập'}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {order.pricing.totalCopies} bản in · {money(order.pricing.totalToPay)} · Tạo lúc{' '}
                  {new Date(order.createdAt).toLocaleString('vi-VN')}
                </p>
              </div>
              <Link to={`/account/print/${order._id}`} className="customer-link text-sm font-medium">
                Xem chi tiết →
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
