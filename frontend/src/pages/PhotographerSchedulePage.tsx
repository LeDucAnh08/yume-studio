import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { scheduleService, type PersonalSchedule } from '../services/scheduleService';
import PhotographerCalendarView from '../components/PhotographerCalendarView';

export default function PhotographerSchedulePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const loadEvents = useCallback(
    (from: string, to: string, signal: AbortSignal) => scheduleService.myCalendar(from, to, signal),
    [],
  );
  const openOrder = useCallback(
    (event: PersonalSchedule) => {
      const state = { bookingOrdersReturnTo: '/schedules' };
      if (event.workflowBooking) {
        navigate(`/workflow-bookings/${event.workflowBooking}`, { state });
      } else if (event.conceptOrder) {
        navigate(`/concept-orders/${event.conceptOrder}`, { state });
      }
    },
    [navigate],
  );

  return (
    <PhotographerCalendarView
      title="Lịch chụp của tôi"
      subtitle="Theo dõi các buổi chụp bạn được phân công."
      photographerLabel={user?.name || user?.username}
      requestIdentity={user?._id ?? 'me'}
      loadEvents={loadEvents}
      onOpenOrder={openOrder}
    />
  );
}
