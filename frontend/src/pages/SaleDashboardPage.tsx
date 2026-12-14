import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { saleError } from '../services/saleProposalService';
export default function SaleDashboardPage() {
  const [counts, setCounts] = useState<Record<string, number>>({}),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api
      .get<{ data: Record<string, number> }>('/sales/order-proposals/dashboard')
      .then((r) => {
        if (active) setCounts(r.data.data);
      })
      .catch((e) => {
        if (active) setError(saleError(e));
      });
    return () => {
      active = false;
    };
  }, []);
  const cards = [
    ['pending', 'Đơn cần duyệt', '/workflow-bookings?stage=pending'],
    ['awaitingDeposit', 'Đơn chờ cọc', '/workflow-bookings'],
    ['upcoming', 'Lịch chụp trong 7 ngày', '/schedules'],
    ['missingStudents', 'Hồ sơ thiếu học sinh', '/workflow-bookings?service=yearbook'],
    ['rentalsDue', 'Giao / nhận trả trong 7 ngày', '/rental-orders'],
  ];
  return (
    <section className="space-y-6 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">Công việc Sale</h1>
      <p>Theo dõi toàn bộ đơn và các việc cần phối hợp với khách hàng.</p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map(([key, label, to]) => (
          <Link key={key} to={to} className="rounded-xl border bg-card p-5">
            <h2>{label}</h2>
            <p className="mt-3 text-3xl font-semibold">{counts[key] ?? '—'}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
