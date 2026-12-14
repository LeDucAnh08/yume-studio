import { useEffect, useRef, type ReactNode } from 'react';
import { Link, type To } from 'react-router-dom';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { OrderButton } from './CustomerOrderControls';
import '../../styles/customer-order-profile.css';

/** Shared customer presentation; each service still owns its actions and workflow gates. */
export function CustomerOrderProfile({
  active = true,
  legacyClassName,
  className,
  title,
  status,
  subtitle,
  backTo,
  backState,
  onReload,
  busy,
  progress,
  facts,
  sidebar,
  children,
}: {
  active?: boolean;
  legacyClassName?: string;
  className?: string;
  title: string;
  status: string;
  subtitle: ReactNode;
  backTo: To;
  backState?: unknown;
  onReload?: () => void;
  busy?: boolean;
  progress: ReactNode;
  facts: Array<{ label: string; value: ReactNode }>;
  sidebar: ReactNode;
  children: ReactNode;
}) {
  const progressRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const centerCurrentStep = () => {
      const container = progressRef.current;
      const current = container?.querySelector<HTMLElement>('[aria-current="step"]');
      if (!container || !current || container.scrollWidth <= container.clientWidth) return;
      const bounds = container.getBoundingClientRect();
      const step = current.getBoundingClientRect();
      container.scrollLeft += step.left - bounds.left - (container.clientWidth - step.width) / 2;
    };
    centerCurrentStep();
    window.addEventListener('resize', centerCurrentStep);
    return () => window.removeEventListener('resize', centerCurrentStep);
  }, [active, status]);
  if (!active) return <div className={legacyClassName}>{children}</div>;
  return (
    <section className={`customer-orders customer-order-profile ${className || ''}`}>
      <div className="customer-order-profile__toolbar">
        <Link className="app-back-link" to={backTo} state={backState}>
          <ArrowLeft size={18} aria-hidden="true" /> Đơn của tôi
        </Link>
        {onReload && (
          <OrderButton variant="outline" disabled={busy} onClick={onReload}>
            <RefreshCw size={16} aria-hidden="true" /> Tải lại hồ sơ
          </OrderButton>
        )}
      </div>
      <header className="customer-order-profile__heading">
        <div>
          <h1>{title}</h1>
          <span className="customer-status">{status}</span>
        </div>
        <p>{subtitle}</p>
      </header>
      <div
        ref={progressRef}
        className="customer-order-profile__progress"
        tabIndex={0}
        aria-label="Cuộn tiến độ đơn"
      >
        {progress}
      </div>
      <div className="customer-order-profile__columns">
        <div className="customer-order-profile__main">
          <dl className="customer-order-profile__facts">
            {facts.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {children}
        </div>
        <aside className="customer-order-profile__aside" aria-label="Việc cần làm và thanh toán">
          <section>
            <h2>Việc cần làm</h2>
            {sidebar}
          </section>
        </aside>
      </div>
    </section>
  );
}
