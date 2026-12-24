import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BookingWorkflowListPage, { OrdersListRedirect } from './BookingWorkflowListPage';
import { rentalService, type RentalOrder } from '../services/rentalService';
import RentalListPage from './RentalListPage';
import { saleProposalService } from '../services/saleProposalService';
import { shootOrdersService, type ShootOrderSummary } from '../services/shootOrdersService';
import ConceptOrdersPage from './ConceptOrdersPage';
import { photographerOrdersService } from '../services/photographerOrdersService';

const { auth } = vi.hoisted(() => ({ auth: { user: { _id: 'admin', roles: [0] } } }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../services/photographerOrdersService', () => ({
  photographerOrdersService: { list: vi.fn() },
}));
vi.mock('../services/shootOrdersService', () => ({ shootOrdersService: { list: vi.fn() } }));
vi.mock('./BookingsPage', () => ({
  BookingNotifications: ({ base }: { base: string }) => (
    <a href={`${base}/notice`}>Thông báo yêu cầu</a>
  ),
}));
const booking: ShootOrderSummary = {
  service: 'yearbook',
  bookingId: 'booking',
  version: 0,
  lifecycle: 'intake',
  packageName: 'Gói lớp',
  className: '12A1',
  shootDate: '2027-02-01',
  updatedAt: '2026-10-29',
  bookingStatus: 'pending',
};
const response = (data: ShootOrderSummary[], total = data.length) => ({
  success: true,
  message: 'OK',
  data,
  pagination: { total, page: 1, limit: 20 },
});
function Probe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search + JSON.stringify(location.state)}
    </output>
  );
}
function open(path = '/workflow-bookings') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
      <Routes>
        <Route path="/workflow-bookings" element={<BookingWorkflowListPage />} />
        <Route path="/workflow-bookings/:id" element={<p>Chi tiết đơn</p>} />
        <Route path="/concept-orders/:id" element={<p>Chi tiết concept</p>} />
        <Route path="/concept-orders" element={<ConceptOrdersPage />} />
        <Route path="/rental-orders" element={<RentalListPage />} />
        <Route path="/rental-orders/:id" element={<p>Chi tiết thuê</p>} />
        <Route path="/sales/order-proposals" element={<OrdersListRedirect />} />
        <Route path="/sales/order-proposals/:id" element={<p>Chi tiết yêu cầu</p>} />
        <Route path="/sales/prepare/rental" element={<p>Soạn đơn thuê</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('unified photography workspace', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.user = { _id: 'admin', roles: [0] };
    vi.mocked(shootOrdersService.list).mockResolvedValue(response([booking]));
    vi.mocked(photographerOrdersService.list).mockResolvedValue({
      ...response([]),
      data: [
        {
          _id: 'booking',
          service: 'yearbook',
          title: '12A1',
          packageName: 'Gói lớp',
          stage: 'confirmed',
          role: 'lead',
          shootDate: '2027-02-01',
          updatedAt: '2026-10-29',
        },
      ],
    });
  });
  it('shows new requests and progress without the admin notification section', async () => {
    vi.mocked(shootOrdersService.list).mockResolvedValue(
      response([
        booking,
        {
          ...booking,
          bookingId: 'confirmed',
          className: '12A2',
          lifecycle: 'confirmed',
          bookingStatus: 'approved',
        },
      ]),
    );
    open();
    expect(screen.getByRole('heading', { name: 'Đơn chụp ảnh' })).toBeInTheDocument();
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.getAllByText('Chờ duyệt')).toHaveLength(2);
    expect(screen.getAllByText('Đã chốt lịch')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Thông báo yêu cầu' })).not.toBeInTheDocument();
    expect(screen.queryByText('Quản lý lịch bận của thợ')).not.toBeInTheDocument();
  });
  it('combines both services and preserves service/status context when opening concept records', async () => {
    const concept = {
      ...booking,
      service: 'concept' as const,
      bookingId: 'concept-1',
      className: 'Khách concept',
      conceptName: 'Chân dung',
      packageName: 'Gói concept',
      bookingStatus: 'approved' as const,
      lifecycle: 'editing' as const,
      orderStage: 'editing' as const,
    };
    vi.mocked(shootOrdersService.list).mockResolvedValue(response([booking, concept]));
    open('/workflow-bookings?view=editing&page=2');
    await screen.findByRole('link', { name: 'Khách concept' });
    expect(screen.getByRole('link', { name: '12A1' })).toHaveAttribute(
      'href',
      '/workflow-bookings/booking',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Loại đơn chụp' }), {
      target: { value: 'concept' },
    });
    await waitFor(() =>
      expect(shootOrdersService.list).toHaveBeenLastCalledWith(1, 20, 'editing', 'concept'),
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Khách concept' }));
    expect(screen.getByText('Chi tiết concept')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/workflow-bookings?view=editing&service=concept',
    );
    expect(screen.getByTestId('location')).not.toHaveTextContent('page=2');
  });
  it('redirects the old concept list to the combined service filter', async () => {
    open('/concept-orders?page=2');
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.getByRole('combobox', { name: 'Loại đơn chụp' })).toHaveValue('concept');
    expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, '', 'concept');
  });
  it('keeps both service filters available to administrators', async () => {
    auth.user = { _id: 'finance-admin', roles: [1] };
    open();
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.getByRole('option', { name: 'Kỉ yếu' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Concept' })).toBeInTheDocument();
  });
  it('restores filters and pagination from the URL and retains them when opening a record', async () => {
    vi.mocked(shootOrdersService.list).mockResolvedValue(
      response([{ ...booking, lifecycle: 'completed', bookingStatus: 'approved' }], 45),
    );
    open('/workflow-bookings?view=completed&page=2');
    await waitFor(() =>
      expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, 'completed', ''),
    );
    expect(screen.getByRole('combobox', { name: 'Trạng thái đơn' })).toHaveValue('completed');
    fireEvent.click(await screen.findByRole('link', { name: /12A1/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      'bookingOrdersReturnTo":"/workflow-bookings?view=completed&page=2',
    );
  });
  it('filters new requests separately from accepted work without client-side pagination filtering', async () => {
    open('/workflow-bookings?view=pending&page=2');
    await waitFor(() =>
      expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, 'pending', ''),
    );
    expect(screen.getByRole('combobox', { name: 'Trạng thái đơn' })).toHaveValue('pending');
    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái đơn' }), {
      target: { value: 'active' },
    });
    await waitFor(() =>
      expect(shootOrdersService.list).toHaveBeenLastCalledWith(1, 20, 'active', ''),
    );
  });
  it('resets the page on a filter change and ignores stale list responses', async () => {
    let resolveOld!: (value: ReturnType<typeof response>) => void;
    vi.mocked(shootOrdersService.list)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockResolvedValueOnce(
        response([{ ...booking, className: 'Đơn từ chối', bookingStatus: 'rejected' }]),
      );
    open('/workflow-bookings?page=3');
    fireEvent.change(screen.getByRole('combobox', { name: 'Trạng thái đơn' }), {
      target: { value: 'rejected' },
    });
    expect(await screen.findByRole('link', { name: 'Đơn từ chối' })).toBeInTheDocument();
    await waitFor(() =>
      expect(shootOrdersService.list).toHaveBeenLastCalledWith(1, 20, 'rejected', ''),
    );
    resolveOld(response([booking]));
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: '12A1' })).not.toBeInTheDocument(),
    );
    expect(screen.getAllByText('Đã từ chối')).toHaveLength(2);
    expect(screen.getByTestId('location')).not.toHaveTextContent('page=3');
  });
  it('preserves staff-specific controls and financial visibility', async () => {
    auth.user = { _id: 'photographer', roles: [3] };
    open();
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.queryByText('Lịch bận của tôi')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Thông báo yêu cầu' })).not.toBeInTheDocument();
    expect(screen.queryByText('Quản lý lịch bận của thợ')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo đơn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Danh sách đơn' })).not.toBeInTheDocument();
  });
  it('labels automatically cancelled intake as cancelled rather than waiting for review', async () => {
    vi.mocked(shootOrdersService.list).mockResolvedValue(
      response([{ ...booking, bookingStatus: 'cancelled', className: 'Đơn quá hạn' }]),
    );
    open('/workflow-bookings?view=cancelled');
    const link = await screen.findByRole('link', { name: /Đơn quá hạn/ });
    expect(link.closest('tr')).toHaveTextContent('Đã hủy');
  });
  it('uses the same stage names for filters and order badges', async () => {
    vi.mocked(shootOrdersService.list).mockResolvedValue(
      response([
        {
          ...booking,
          bookingId: 'editing',
          className: 'Hậu kỳ',
          lifecycle: 'revision_requested',
          bookingStatus: 'approved',
          orderStage: 'editing',
        },
        {
          ...booking,
          bookingId: 'deposit',
          className: 'Chờ cọc',
          lifecycle: 'awaiting_deposit',
          bookingStatus: 'approved',
          orderStage: 'awaiting_confirmation',
        },
      ]),
    );
    open('/workflow-bookings?view=awaiting_confirmation');
    const deposit = await screen.findByRole('link', { name: 'Chờ cọc' });
    expect(deposit.closest('tr')).toHaveTextContent('Chờ chốt lịch');
    expect(screen.getByRole('link', { name: 'Hậu kỳ' }).closest('tr')).toHaveTextContent(
      'Đang hậu kỳ',
    );
    expect(screen.getByRole('combobox', { name: 'Trạng thái đơn' })).toHaveValue(
      'awaiting_confirmation',
    );
    expect(screen.getAllByRole('option')).toHaveLength(13);
    expect(screen.queryByRole('option', { name: 'Đang xử lý' })).not.toBeInTheDocument();
    expect(shootOrdersService.list).toHaveBeenLastCalledWith(1, 20, 'awaiting_confirmation', '');
  });
  it('redirects the former rental tab to its separate list and preserves the filtered return path', async () => {
    vi.spyOn(rentalService, 'list').mockResolvedValue({
      data: [
        {
          _id: 'rental-1',
          contactName: 'Khách thuê',
          status: 'confirmed',
          requestedLines: [],
          requestedReceiveDate: '2027-01-01',
          requestedReturnDate: '2027-01-02',
          updatedAt: '2026-12-08',
          quote: null,
        } as unknown as RentalOrder,
      ],
      pagination: { total: 60 },
    });
    open('/workflow-bookings?service=rental&view=ready_for_pickup&page=2#list');
    await screen.findByRole('link', { name: 'Khách thuê' });
    expect(rentalService.list).toHaveBeenCalledWith(2, 'ready_for_pickup');
    expect(shootOrdersService.list).not.toHaveBeenCalled();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    fireEvent.click(screen.getByRole('link', { name: 'Khách thuê' }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      'rentalOrdersReturnTo":"/rental-orders?view=ready_for_pickup&page=2',
    );
  });
  it.each([0, 1, 7])('removes assisted booking controls for operator role %s', async (role) => {
    auth.user = { _id: 'operator', roles: [role] };
    const proposals = vi.spyOn(saleProposalService, 'list');
    open('/workflow-bookings?tab=proposals&service=concept&view=editing&page=2#create');
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.queryByRole('link', { name: 'Yêu cầu đặt hộ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo đơn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Danh sách đơn' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải lại' })).toBeInTheDocument();
    expect(proposals).not.toHaveBeenCalled();
    expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, 'editing', 'concept');
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/workflow-bookings?service=concept&view=editing&page=2',
    );
    expect(screen.getByTestId('location')).not.toHaveTextContent('tab=proposals');
    fireEvent.click(screen.getByRole('link', { name: '12A1' }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      'bookingOrdersReturnTo":"/workflow-bookings?service=concept&view=editing&page=2',
    );
  });
  it('redirects the old proposal list to photography orders while retaining page and status', async () => {
    const proposals = vi.spyOn(saleProposalService, 'list');
    open('/sales/order-proposals?page=2&view=editing');
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/workflow-bookings?page=2&view=editing',
    );
    expect(proposals).not.toHaveBeenCalled();
    expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, 'editing', '');
  });
  it('uses the rental list create button to select a customer and prepare a rental request', async () => {
    vi.spyOn(rentalService, 'list').mockResolvedValue({ data: [], pagination: { total: 0 } });
    vi.spyOn(saleProposalService, 'customers').mockResolvedValue([
      { _id: 'client-1', name: 'Khách mới', username: 'khachmoi' },
    ]);
    const create = vi.spyOn(saleProposalService, 'create');
    open('/rental-orders');
    fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn' }));
    await screen.findByRole('option', { name: 'Khách mới · khachmoi' });
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Vui lòng chọn tài khoản khách hàng',
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Khách hàng' }), {
      target: { value: 'client-1' },
    });
    expect(screen.queryByRole('combobox', { name: 'Dịch vụ' })).not.toBeInTheDocument();
    expect(screen.getByText('Dịch vụ · Thuê trang phục')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục' }));
    expect(await screen.findByText('Soạn đơn thuê')).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem('yume.sale-preparation.v1') || '{}')).toMatchObject({
      actorId: 'admin',
      clientId: 'client-1',
      serviceType: 'rental',
    });
    expect(create).not.toHaveBeenCalled();
  });
  it('ignores the old create query without opening preparation or fetching customers', async () => {
    const customers = vi.spyOn(saleProposalService, 'customers');
    open('/workflow-bookings?create=1&service=yearbook&page=2');
    await screen.findByRole('link', { name: '12A1' });
    expect(screen.queryByRole('button', { name: 'Tạo đơn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(customers).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).not.toHaveTextContent('create=1');
    expect(shootOrdersService.list).toHaveBeenLastCalledWith(2, 20, '', 'yearbook');
  });
});
