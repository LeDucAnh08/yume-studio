import type { ReactNode } from 'react';
import {
  ArrowRight,
  CalendarDays,
  ClipboardList,
  History,
  Phone,
  UserRound,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui';
import { conceptStatus, money, vnTime, type ConceptOrder } from '../services/conceptService';
import { AdminOrderSteps, AdminOrderTabs } from './AdminOrderLayout';

const labels = {
  overview: 'Tổng quan',
  schedule: 'Lịch & điều phối',
  payments: 'Thanh toán',
  delivery: 'Bàn giao',
  history: 'Lịch sử',
};
type Tab = keyof typeof labels;

const milestones = ['Chờ cọc', 'Đã xác nhận', 'Đã chụp', 'Hoàn thành'];
const milestoneIndex: Record<string, number> = {
  awaiting_deposit: 0,
  confirmed: 1,
  shot: 2,
  completed: 3,
};

interface Props {
  order: ConceptOrder;
  title: string;
  statusLabel: string;
  tab: string;
  onTabChange: (tab: string) => void;
  panels: Record<Exclude<Tab, 'overview'>, ReactNode>;
  remainingBalance: number;
}

export function AdminConceptOrder({
  order,
  title,
  statusLabel,
  tab,
  onTabChange,
  panels,
  remainingBalance,
}: Props) {
  const current = milestoneIndex[order.status] ?? -1;
  const closed = ['cancelled', 'expired'].includes(order.status);
  const task = getNextTask(order);
  const recent = [...order.events].reverse().slice(0, 2);
  const tone = closed ? 'danger' : order.status === 'awaiting_deposit' ? 'warning' : 'success';
  return (
    <div className="admin-order admin-concept">
      <header className="admin-order__header">
        <p className="admin-order__kicker">Hồ sơ chụp concept</p>
        <h1>{title}</h1>
        <div className="admin-order__meta">
          <span>
            {[order.snapshot.conceptName, '#' + order._id.slice(-6).toUpperCase()].join(' · ')}
          </span>
          <span className={`admin-order__status staff-status--${tone}`}>{statusLabel}</span>
        </div>
      </header>
      <AdminOrderSteps
        milestones={milestones}
        current={current}
        completed={order.status === 'completed'}
      />
      <AdminOrderTabs
        labels={labels}
        value={tab}
        onChange={onTabChange}
        panels={panels}
        overview={(openTab) => (
          <div className="admin-order__overview">
            <section className="admin-order__card">
              <div className="admin-order__heading">
                <h2>Lịch chụp & ekip</h2>
                <button
                  type="button"
                  className="admin-order__text-button"
                  onClick={() => openTab('schedule')}
                >
                  Xem chi tiết <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="admin-order__schedule">
                <div>
                  <CalendarDays aria-hidden="true" />
                  <span>
                    <strong>{vnTime(order.startAt)}</strong>
                    <small>Kết thúc {vnTime(order.endAt)}</small>
                    <small>
                      {closed
                        ? 'Lịch đã hủy'
                        : order.status === 'awaiting_deposit'
                          ? 'Lịch dự kiến'
                          : 'Lịch đã xác nhận'}
                    </small>
                  </span>
                </div>
                <div>
                  <Users aria-hidden="true" />
                  <span>
                    <strong>{order.snapshot.durationMinutes} phút</strong>
                    <small>{order.people} người</small>
                  </span>
                </div>
              </div>
              <dl className="admin-order__facts">
                <div>
                  <dt>
                    <UserRound size={17} aria-hidden="true" /> Nhiếp ảnh
                  </dt>
                  <dd>{order.photographerName || 'Chưa phân công'}</dd>
                </div>
                <div>
                  <dt>
                    <UserRound size={17} aria-hidden="true" /> Hậu kỳ
                  </dt>
                  <dd>{order.editorName || 'Chưa phân công'}</dd>
                </div>
              </dl>
              <div className="admin-order__class">
                <h2>Thông tin khách & gói chụp</h2>
                <dl className="admin-order__facts">
                  <div>
                    <dt>
                      <UserRound size={17} aria-hidden="true" /> Người liên hệ
                    </dt>
                    <dd>{order.contactName || '—'}</dd>
                  </div>
                  <div>
                    <dt>
                      <Phone size={17} aria-hidden="true" /> Điện thoại
                    </dt>
                    <dd>{order.phone ? <a href={`tel:${order.phone}`}>{order.phone}</a> : '—'}</dd>
                  </div>
                  <div>
                    <dt>Concept</dt>
                    <dd>{order.snapshot.conceptName}</dd>
                  </div>
                  <div>
                    <dt>Gói chụp</dt>
                    <dd>{order.snapshot.name}</dd>
                  </div>
                </dl>
                {order.brief && <p className="admin-order__note">{order.brief}</p>}
              </div>
            </section>
            <aside className="admin-order__card admin-order__side">
              <section className="admin-order__task">
                <h2>
                  <ClipboardList size={21} aria-hidden="true" /> {task.title}
                </h2>
                <p>{task.text}</p>
                <Button type="button" onClick={() => openTab(task.tab)}>
                  {task.label}
                  <ArrowRight size={17} aria-hidden="true" />
                </Button>
              </section>
              <dl className="admin-order__amounts">
                <div>
                  <dt>Giá gói chụp</dt>
                  <dd>{money(order.snapshot.price)}</dd>
                </div>
                <div>
                  <dt>Đã thu</dt>
                  <dd>{money(order.netReceived)}</dd>
                </div>
                <div>
                  <dt>{order.refundDue > 0 ? 'Cần hoàn' : 'Còn phải thu'}</dt>
                  <dd>{money(order.refundDue > 0 ? order.refundDue : remainingBalance)}</dd>
                </div>
              </dl>
              <section className="admin-order__recent">
                <h2>
                  <History size={19} aria-hidden="true" /> Hoạt động gần đây
                </h2>
                {recent.length ? (
                  <ol>
                    {recent.map((event, index) => (
                      <li key={`${event.action}-${event.at}-${index}`}>
                        <time dateTime={event.at}>{vnTime(event.at)}</time>
                        <p>{event.message}</p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p>Chưa có cập nhật.</p>
                )}
              </section>
            </aside>
          </div>
        )}
      />
    </div>
  );
}

function getNextTask(order: ConceptOrder): {
  title: string;
  text: string;
  label: string;
  tab: Tab;
} {
  if (['cancelled', 'expired'].includes(order.status)) {
    return {
      title: 'Hồ sơ đã đóng',
      text: `${conceptStatus[order.status] ?? 'Đơn đã kết thúc'}. Xem các cập nhật trong lịch sử xử lý.`,
      label: 'Xem lịch sử',
      tab: 'history',
    };
  }
  if (order.status === 'awaiting_deposit') {
    return {
      title: 'Theo dõi tiền cọc',
      text: 'Khách cần đặt cọc trong hạn để xác nhận lịch chụp.',
      label: 'Xem thanh toán',
      tab: 'payments',
    };
  }
  if (order.status === 'confirmed') {
    return order.canManage && !order.editor
      ? {
          title: 'Phân công hậu kỳ',
          text: 'Chọn nhân sự hậu kỳ và chuẩn bị trang phục cho buổi chụp.',
          label: 'Điều phối',
          tab: 'schedule',
        }
      : {
          title: 'Chuẩn bị trước buổi chụp',
          text: 'Kiểm tra lịch, nhân sự và trang phục trước buổi chụp.',
          label: 'Xem lịch & điều phối',
          tab: 'schedule',
        };
  }
  return {
    title: order.status === 'completed' ? 'Đơn đã hoàn tất' : 'Theo dõi bàn giao',
    text:
      order.status === 'completed'
        ? 'Xem lại ảnh bàn giao và các cập nhật của đơn.'
        : 'Theo dõi album, thanh toán phần còn lại và phản hồi của khách.',
    label: 'Xem bàn giao',
    tab: 'delivery',
  };
}
