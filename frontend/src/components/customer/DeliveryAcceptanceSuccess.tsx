import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Images, Printer } from 'lucide-react';
import { OrderButton as Button } from './CustomerOrderControls';

export interface DeliveryAcceptanceSuccessProps {
  title: string;
  version: number;
  acceptedAt?: string | null;
  completed: boolean;
  highlight?: boolean;
  backTo: string;
  backState?: unknown;
  printTo?: string | null;
  printLabel?: string;
  onViewAlbum?: () => void;
}

function formatAcceptedAt(value?: string | null) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function DeliveryAcceptanceSuccess({
  title,
  version,
  acceptedAt,
  completed,
  highlight = false,
  backTo,
  backState,
  printTo,
  printLabel = 'Chọn ảnh để in',
  onViewAlbum,
}: DeliveryAcceptanceSuccessProps) {
  const formattedTime = formatAcceptedAt(acceptedAt);
  return (
    <section
      role="status"
      aria-live="polite"
      className={`mb-6 rounded-2xl border p-5 sm:p-6 ${
        highlight
          ? 'border-emerald-500/40 bg-emerald-500/10 shadow-sm'
          : 'border-emerald-500/25 bg-emerald-500/5'
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
            <CheckCircle2 size={22} aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold text-emerald-950 dark:text-emerald-100">
                Nghiệm thu bộ ảnh thành công
              </h2>
              <span className="inline-flex items-center rounded-full bg-emerald-600/15 px-2.5 py-0.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {completed ? 'Đã hoàn thành' : 'Đã nghiệm thu'}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Hệ thống đã tự động ghi nhận nghiệm thu cho <strong>{title}</strong> (bản bàn giao{' '}
              <strong>v{version}</strong>).
              {completed
                ? ' Đơn hàng của bạn đã được chuyển sang trạng thái hoàn thành.'
                : ' Hồ sơ sẽ tự động hoàn tất ngay khi hoàn thành khoản thanh toán còn lại.'}
            </p>
            <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
              <div>
                <dt className="inline font-medium text-foreground">Phiên bản nghiệm thu: </dt>
                <dd className="inline">Bản {version}</dd>
              </div>
              {formattedTime && (
                <div>
                  <dt className="inline font-medium text-foreground">Thời điểm nghiệm thu: </dt>
                  <dd className="inline">{formattedTime}</dd>
                </div>
              )}
              <div>
                <dt className="inline font-medium text-foreground">Trạng thái hệ thống: </dt>
                <dd className="inline">
                  {completed ? 'Đã nghiệm thu & hoàn thành' : 'Đã nghiệm thu (chờ thanh toán nốt)'}
                </dd>
              </div>
            </dl>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {printTo && (
            <Button asChild>
              <Link to={printTo}>
                <Printer size={16} aria-hidden="true" /> {printLabel}
              </Link>
            </Button>
          )}
          {onViewAlbum && highlight && (
            <Button type="button" variant="outline" onClick={onViewAlbum}>
              <Images size={16} aria-hidden="true" /> Xem lại album
            </Button>
          )}
          <Button asChild variant="outline">
            <Link to={backTo} state={backState}>
              <ArrowLeft size={16} aria-hidden="true" /> Quay lại hồ sơ đơn
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
