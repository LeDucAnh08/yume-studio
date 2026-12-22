import { AlertTriangle, Clock } from 'lucide-react';
import type { OrderDeadlineStatus } from '@/utils/orderDeadline';

export function OrderDeadlineBanner({ deadline }: { deadline: OrderDeadlineStatus | null }) {
  if (!deadline) return null;
  const isOverdue = deadline.state === 'overdue';
  return (
    <div
      role="alert"
      className={
        isOverdue
          ? 'mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-950'
          : 'mb-4 flex flex-wrap items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950'
      }
    >
      {isOverdue ? (
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
      ) : (
        <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={
              isOverdue
                ? 'rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white'
                : 'rounded-full bg-amber-600 px-2.5 py-0.5 text-xs font-semibold text-white'
            }
          >
            {deadline.badge}
          </span>
          <strong className="font-semibold">{deadline.title}</strong>
        </div>
        <p className={isOverdue ? 'text-xs text-red-900' : 'text-xs text-amber-900'}>
          {deadline.detail}
        </p>
      </div>
    </div>
  );
}

export function OrderDeadlineBadge({ deadline }: { deadline: OrderDeadlineStatus | null }) {
  if (!deadline) return null;
  const isOverdue = deadline.state === 'overdue';
  return (
    <span
      title={deadline.detail}
      className={
        isOverdue
          ? 'inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700'
          : 'inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800'
      }
    >
      {isOverdue ? (
        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      {isOverdue
        ? deadline.daysOverdue > 0
          ? `Quá hạn ${deadline.daysOverdue} ngày`
          : 'Quá hạn'
        : 'Đã đến hạn'}
    </span>
  );
}
