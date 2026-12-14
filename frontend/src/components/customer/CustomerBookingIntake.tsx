import {
  bookingOrderStatusLabel,
  type BookingWorkflowDto,
} from '@/services/bookingWorkflowService';
import { CustomerOrderProfile } from './CustomerOrderProfile';
import { CustomerPrice } from './CustomerPrice';
import { BookingOrderProgress } from './BookingOrderProgress';
import { BookingCostumeDetails } from './BookingCostumeDetails';
import '../../styles/customer-booking-intake.css';

interface CustomerBookingIntakeProps {
  record: BookingWorkflowDto;
  title: string;
  assignedPhotographerName?: string;
  assignedSupportPhotographerNames?: string[];
  sentAt?: string;
  requestedTime: string;
  note?: string;
  reviewNote?: string;
  formatDateTime: (value?: string | Date) => string;
  backPath: string;
  error: string;
  busy: boolean;
  onReload: () => void;
}

export function CustomerBookingIntake({
  record,
  title,
  assignedPhotographerName,
  assignedSupportPhotographerNames,
  sentAt,
  requestedTime,
  note,
  reviewNote,
  formatDateTime,
  backPath,
  error,
  busy,
  onReload,
}: CustomerBookingIntakeProps) {
  const { booking } = record;
  return (
    <CustomerOrderProfile
      className="customer-booking-intake"
      title="Hồ sơ chụp kỉ yếu"
      status={bookingOrderStatusLabel(booking.status, 'intake')}
      subtitle={`${title} · ${booking.packageName} · ${booking.members} thành viên`}
      backTo={backPath}
      busy={busy}
      onReload={onReload}
      progress={<BookingOrderProgress record={record} />}
      facts={[
        { label: 'Thời gian mong muốn', value: requestedTime },
        { label: 'Thành viên', value: `${booking.members} người` },
      ]}
      sidebar={
        <>
          <p>Yêu cầu đang chờ studio xem xét. Thời gian đề xuất chưa giữ lịch.</p>
          {booking.packageAgreement && (
            <>
              <CustomerPrice amount={booking.packageAgreement.total} label="Tổng tiền gói:" />
              <CustomerPrice
                amount={booking.packageAgreement.depositRequired}
                label={`Tiền cọc ${booking.packageAgreement.depositPercent}%:`}
              />
              <p>
                Studio kiểm tra ekip và giữ lịch {booking.packageAgreement.holdHours} giờ sau khi
                duyệt. Bạn chưa cần thanh toán khi yêu cầu đang chờ duyệt.
              </p>
            </>
          )}
        </>
      }
    >
      {error && (
        <p role="alert" className="customer-order-error">
          {error}
        </p>
      )}

      <header className="customer-booking-intake__heading">
        <p className="customer-booking-intake__eyebrow">Hồ sơ chụp kỉ yếu</p>
        <div className="customer-booking-intake__title-row">
          <h2 id="customer-intake-title" className="customer-booking-intake__title">
            {booking.className?.trim() ? `Yêu cầu của lớp ${title}` : title}
          </h2>
        </div>
        <p className="customer-booking-intake__subtitle">
          {booking.packageName} · {booking.members} thành viên
        </p>
        <p className="mt-2 text-sm">
          Thợ phụ trách: {assignedPhotographerName || 'Studio đang phân công'}
        </p>
        {!!assignedSupportPhotographerNames?.length && (
          <p className="mt-2 text-sm">Thợ hỗ trợ: {assignedSupportPhotographerNames.join(', ')}</p>
        )}
      </header>

      <section
        className="customer-booking-intake__details"
        aria-labelledby="customer-intake-details-title"
      >
        <h2 id="customer-intake-details-title" className="customer-booking-intake__section-title">
          Thông tin yêu cầu
        </h2>
        <div className="customer-booking-intake__details-grid">
          <div className="customer-booking-intake__request-data">
            <dl className="customer-booking-intake__schedule">
              <div>
                <dt>Thời gian mong muốn</dt>
                <dd>
                  <time dateTime={booking.startAt}>{requestedTime}</time>
                </dd>
              </div>
              <div>
                <dt>Địa điểm mong muốn</dt>
                <dd>{booking.location || 'Chưa cập nhật'}</dd>
              </div>
            </dl>
            <div className="customer-booking-intake__fields">
              <dl>
                <div>
                  <dt>Lớp / nhóm</dt>
                  <dd>{booking.className?.trim() || 'Chưa cập nhật'}</dd>
                </div>
                {booking.school && (
                  <div>
                    <dt>Trường</dt>
                    <dd>{booking.school}</dd>
                  </div>
                )}
                <div>
                  <dt>Số thành viên</dt>
                  <dd>{booking.members}</dd>
                </div>
              </dl>
              <dl>
                <div>
                  <dt>Người liên hệ</dt>
                  <dd>{booking.contactName || 'Chưa cập nhật'}</dd>
                </div>
                <div>
                  <dt>Điện thoại</dt>
                  <dd>{booking.phone || 'Chưa cập nhật'}</dd>
                </div>
                <div>
                  <dt>Thời điểm gửi</dt>
                  <dd>
                    <time dateTime={sentAt}>{formatDateTime(sentAt)}</time>
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
        {note && (
          <div className="customer-booking-intake__note">
            <h3>Yêu cầu thêm của khách</h3>
            <p>{note}</p>
          </div>
        )}
        {reviewNote && (
          <div className="customer-booking-intake__note">
            <h3>Phản hồi từ studio</h3>
            <p>{reviewNote}</p>
          </div>
        )}
      </section>

      <BookingCostumeDetails booking={booking} />
    </CustomerOrderProfile>
  );
}
