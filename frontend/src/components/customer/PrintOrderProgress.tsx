import {
  PRINT_STATUS_LABELS,
  type PrintOrderDto,
  type PrintOrderStatus,
} from '../../services/printService';
import { CustomerOrderProgress } from './CustomerOrdersWorkspace';

export function PrintOrderProgress({ order }: { order: PrintOrderDto }) {
  const history = order.statusHistory ?? [];
  const visited = new Set(history.map((entry) => entry.newStatus));
  const paid = ['paid', 'free'].includes(order.paymentStatus);
  const stages: PrintOrderStatus[] = [
    'awaiting_payment',
    'paid',
    'received',
    'checking_file',
    'printing',
    ...(order.pricing.frameSubtotal > 0 ||
    order.pricing.glassSubtotal > 0 ||
    visited.has('framing') ||
    order.status === 'framing'
      ? ['framing' as const]
      : []),
    'packing',
    ...(order.shipping?.deliveryMethod === 'delivery' ||
    visited.has('shipping') ||
    order.status === 'shipping'
      ? ['shipping' as const]
      : []),
    'delivered',
    'completed',
  ];
  const terminal = order.status === 'cancelled' || order.status === 'issue';
  if (terminal) stages.push(order.status);
  return (
    <CustomerOrderProgress
      currentStep={stages.indexOf(order.status)}
      terminal={terminal}
      stages={stages.map((status) => ({
        label: PRINT_STATUS_LABELS[status],
        done:
          status === 'awaiting_payment'
            ? paid || visited.has('paid')
            : status === 'paid'
              ? paid || visited.has('paid')
              : (terminal && status === order.status) ||
                (visited.has(status) && status !== order.status) ||
                (status === 'completed' && order.status === 'completed'),
        at: history.find((entry) => entry.newStatus === status)?.at,
      }))}
    />
  );
}
