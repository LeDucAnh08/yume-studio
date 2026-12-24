import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getSalePreparation, stopSalePreparation } from '../services/saleProposalService';
import { Button } from './ui';
export default function SalePreparationBanner() {
  const location = useLocation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const context = getSalePreparation();
  const inPreparation =
    context?.serviceType === 'yearbook'
      ? location.pathname === '/sales/prepare/yearbook'
      : context?.serviceType === 'concept'
        ? location.pathname === '/concept-booking' ||
          location.pathname.startsWith('/concept-booking/')
        : context?.serviceType === 'rental' && location.pathname === '/sales/prepare/rental';
  useEffect(() => {
    if (context && !inPreparation) stopSalePreparation();
  }, [context, inPreparation]);
  useEffect(() => {
    let returnPath: string | undefined;
    const discard = () => {
      const preparation = getSalePreparation();
      if (!preparation) return;
      returnPath = preparation.serviceType === 'rental' ? '/rental-orders' : '/workflow-bookings';
      stopSalePreparation();
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted && returnPath) navigate(returnPath, { replace: true });
    };
    window.addEventListener('pagehide', discard);
    window.addEventListener('pageshow', restore);
    return () => {
      window.removeEventListener('pagehide', discard);
      window.removeEventListener('pageshow', restore);
    };
  }, [navigate]);
  if (
    !context ||
    !inPreparation ||
    !user?.roles.some((role) => [0, 1, 7].includes(role)) ||
    location.pathname === '/sales/prepare/yearbook' ||
    location.pathname === '/sales/prepare/rental'
  )
    return null;
  return (
    <aside
      className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3 border-b bg-background p-4"
      aria-label="Đang soạn yêu cầu đặt hộ"
    >
      <p>
        Đang soạn cho <strong>{context.clientName}</strong>. Thoát soạn sẽ bỏ thông tin chưa lưu.
      </p>
      <Button
        variant="outline"
        onClick={() => {
          stopSalePreparation();
          navigate(context.serviceType === 'rental' ? '/rental-orders' : '/workflow-bookings');
        }}
      >
        Thoát soạn yêu cầu
      </Button>
    </aside>
  );
}
