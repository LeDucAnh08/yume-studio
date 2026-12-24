import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'react-toastify';
import { CustomerAppearanceContext } from '@/components/customer/CustomerAppearance';
import type { BookingWorkflowDto } from '../services/bookingWorkflowService';
import type { RentalOrder } from '../services/rentalService';
import { RENTAL_DRAFT_KEY } from '../services/rentalDraft';
import { readBookingDraft } from '../services/bookingDraft';
import BookingsPage from './BookingsPage';
import BookingWorkflowDetailPage from './BookingWorkflowDetailPage';
import RentalDetailPage from './RentalDetailPage';
import NewRentalPage from './NewRentalPage';

const mocks = vi.hoisted(() => ({
  workflowGet: vi.fn(),
  workflowAct: vi.fn(),
  workflowUpdateMembers: vi.fn(),
  legacyGet: vi.fn(),
  bookingList: vi.fn(),
  bookingNotifications: vi.fn(),
  bookingReview: vi.fn(),
  photographers: vi.fn(),
  rentalGet: vi.fn(),
  rentalAct: vi.fn(),
  rentalCreate: vi.fn(),
  rentalPolicy: vi.fn(),
  catalog: vi.fn(),
  requestId: vi.fn(),
  auth: { user: null as { _id: string; name: string; roles: number[] } | null },
}));

vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('../config/features', () => ({
  clientPortalEnabled: true,
}));
vi.mock('../services/bookingWorkflowService', async () => ({
  ...(await vi.importActual('../services/bookingWorkflowService')),
  bookingWorkflowService: {
    get: mocks.workflowGet,
    act: mocks.workflowAct,
    updateMembers: mocks.workflowUpdateMembers,
  },
  createWorkflowRequestId: mocks.requestId,
}));
vi.mock('../services/bookingService', async () => ({
  ...(await vi.importActual('../services/bookingService')),
  bookingService: {
    get: mocks.legacyGet,
    list: mocks.bookingList,
    notifications: mocks.bookingNotifications,
    review: mocks.bookingReview,
  },
}));
vi.mock('../services/userService', () => ({
  userService: { getPhotographers: mocks.photographers },
}));
vi.mock('../services/costumeService', () => ({
  costumeService: { getPublicCatalog: mocks.catalog },
}));
vi.mock('../services/rentalService', async () => ({
  ...(await vi.importActual('../services/rentalService')),
  rentalService: {
    get: mocks.rentalGet,
    act: mocks.rentalAct,
    create: mocks.rentalCreate,
    policy: mocks.rentalPolicy,
  },
}));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const futureDate = () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

function bookingFixture(accepted = true): BookingWorkflowDto {
  const day = futureDate();
  return {
    booking: {
      _id: 'booking-1',
      status: 'approved',
      packageName: 'Gói kỷ yếu',
      members: 2,
      className: 'Lớp 12A',
      startAt: day + 'T08:00:00+07:00',
      endAt: day + 'T10:00:00+07:00',
      location: 'Studio',
    },
    workflow: {
      bookingId: 'booking-1',
      version: 7,
      lifecycle: accepted ? 'confirmed' : 'quoting',
      quote: {
        version: 2,
        currency: 'VND',
        lines: [{ label: 'Gói kỷ yếu', quantity: 2, unitPrice: 750000 }],
        total: 1500000,
        depositRequired: 500000,
        proposedSchedule: {
          shootDate: day + 'T00:00:00+07:00',
          startTime: '08:00',
          endTime: '10:00',
          location: 'Studio',
        },
        delivery: { targetDays: 14 },
        editingTerms: ['Chỉnh màu'],
        terms: ['Điều khoản thử'],
        paymentInstructions: {
          bankName: 'Ngân hàng thử',
          accountName: 'Studio',
          accountNumber: '123',
          transferTemplate: 'BOOKING-1',
        },
        ...(accepted ? { acceptedAt: '2026-10-01T08:00:00.000Z' } : {}),
      },
      payments: {
        requiredDeposit: 500000,
        totalReceived: 500000,
        totalRefunded: 0,
        netReceived: 500000,
        totalDue: 1000000,
        refundDue: 0,
        entries: [],
      },
      resources: accepted
        ? { scheduleId: 'schedule-1', photographers: ['photo-1'], costumes: [] }
        : null,
      allowedCostumes: [],
      members: [],
      progress: null,
      changeRequest: null,
      feedback: null,
      quoteHistory: [],
      deliveryHistory: [],
      paymentInstructions: null,
      paymentReady: true,
      events: [],
      memberEntry: null,
    },
  };
}

function intakeFixture(): BookingWorkflowDto {
  const record = bookingFixture(false);
  record.booking.status = 'pending';
  record.booking.className = '12A1';
  record.booking.startAt = '2026-10-17T01:00:00.000Z';
  record.booking.endAt = '2026-10-17T09:00:00.000Z';
  record.workflow.lifecycle = 'intake';
  record.workflow.quote = null;
  record.workflow.payments = null;
  record.workflow.paymentInstructions = null;
  record.workflow.paymentReady = false;
  return record;
}

function rentalFixture(status = 'confirmed'): RentalOrder {
  return {
    _id: 'rental-1',
    version: 6,
    status,
    contactName: 'Khách thuê thử',
    phone: '0901234567',
    note: 'Ghi chú thuê',
    requestedLines: [{ costumeId: 'costume-1', name: 'Áo dài', size: 'M', quantity: 2 }],
    requestedReceiveDate: futureDate(),
    requestedReturnDate: futureDate(),
    quote: {
      version: 2,
      lines: [
        { costumeId: 'costume-1', name: 'Áo dài', size: 'M', quantity: 2, unitPrice: 100000 },
      ],
      receiveDate: futureDate(),
      returnDate: futureDate(),
      fee: 200000,
      deposit: 500000,
      terms: ['Giá áp dụng cả kỳ thuê'],
      ...(status === 'quoting' ? {} : { acceptedAt: '2026-10-01T08:00:00.000Z' }),
    },
    quoteHistory: [],
    payment: { netReceived: 700000, payable: 700000, due: 0, refundDue: 0 },
    payments: [],
    readyForHandover: true,
    returns: [],
    change: null,
    events: [],
    createdAt: '2026-10-01T08:00:00.000Z',
    updatedAt: '2026-10-01T08:00:00.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function Location() {
  const location = useLocation();
  return (
    <>
      <p data-testid="destination">{location.pathname + location.search}</p>
      <output data-testid="destination-state">{JSON.stringify(location.state)}</output>
    </>
  );
}

function renderPage(
  page: ReactNode,
  path: string,
  route: string,
  customer = true,
  state?: Record<string, unknown>,
) {
  return render(
    <CustomerAppearanceContext.Provider value={customer}>
      <div className={customer ? 'customer-ui customer-tokens' : undefined}>
        <MemoryRouter initialEntries={state ? [{ pathname: path, state }] : [path]}>
          <Routes>
            <Route path={route} element={page} />
            <Route path="/login" element={<Location />} />
            <Route path="/booking/start" element={<Location />} />
            <Route path="/account/bookings/new" element={<Location />} />
            <Route path="/account/orders" element={<Location />} />
            <Route path="/account/bookings" element={<Location />} />
            <Route path="/account/rentals/:id" element={<Location />} />
            <Route path="/customers/:id" element={<Location />} />
          </Routes>
        </MemoryRouter>
      </div>
    </CustomerAppearanceContext.Provider>,
  );
}
const renderBooking = (customer = true, search = '') =>
  renderPage(
    <BookingWorkflowDetailPage />,
    '/account/bookings/booking-1' + search,
    '/account/bookings/:id',
    customer,
  );
const renderRental = (customer = true) =>
  renderPage(<RentalDetailPage />, '/rentals/rental-1', '/rentals/:id', customer);
const apiFailure = (message: string) => ({ response: { status: 409, data: { message } } });

describe('Customer order presentation preserves workflow contracts', () => {
  it('returns from a staff order to its class detail with the original class-list context', async () => {
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    mocks.workflowGet.mockResolvedValue(bookingFixture());
    renderPage(
      <BookingWorkflowDetailPage />,
      '/workflow-bookings/booking-1',
      '/workflow-bookings/:id',
      false,
      {
        bookingOrdersReturnTo: '/customers/class-1',
        classListReturnTo: '/customers?search=12A&page=2',
      },
    );
    const back = await screen.findByRole('link', { name: '← Chi tiết lớp' });
    expect(back).toHaveAttribute('href', '/customers/class-1');
    expect(back).toHaveClass('app-back-link');
    fireEvent.click(back);
    expect(screen.getByTestId('destination')).toHaveTextContent('/customers/class-1');
    expect(screen.getByTestId('destination-state')).toHaveTextContent(
      '"classListReturnTo":"/customers?search=12A&page=2"',
    );
  });
  it('restores a cancelled yearbook order and its students from the deposit screen', async () => {
    const record = bookingFixture();
    record.booking.status = 'cancelled';
    record.booking.packageId = 'package-1';
    record.booking.contactName = 'Đại diện lớp';
    record.booking.phone = '0901234567';
    record.booking.note = 'Chụp cả lớp';
    record.workflow.lifecycle = 'cancelled';
    record.workflow.resources = null;
    record.workflow.members = [
      {
        _id: 'member-1',
        studentId: null,
        name: 'Nguyễn An',
        contact: '0912345678',
        height: 165,
        weight: 50,
        pantsSize: '28',
        shirtSize: 'M',
        notes: 'Lưu ý',
        costumeSizes: [],
      },
    ];
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking(true, '?payment=deposit');
    fireEvent.click(await screen.findByRole('button', { name: 'Đặt lại dịch vụ' }));
    expect(screen.getByTestId('destination')).toHaveTextContent('/account/bookings/new');
    expect(readBookingDraft()).toMatchObject({
      ownerId: 'client-1',
      step: 4,
      packageId: 'package-1',
      className: 'Lớp 12A',
      contactName: 'Đại diện lớp',
      phone: '0901234567',
      note: 'Chụp cả lớp',
      students: [
        {
          name: 'Nguyễn An',
          phone: '0912345678',
          height: '165',
          weight: '50',
          pantsSize: '28',
          shirtSize: 'M',
          notes: 'Lưu ý',
        },
      ],
    });
    expect(readBookingDraft()?.packageConsentKey).toBeUndefined();
  });
  const openAdminTab = async (name: string) => {
    const tab = await screen.findByRole('tab', { name });
    fireEvent.keyDown(tab, { key: 'Enter' });
    expect(tab).toHaveAttribute('aria-selected', 'true');
  };

  const packageAgreement = () => ({
    total: 1500000,
    depositRequired: 450000,
    depositPercent: 30,
    holdHours: 24,
    acceptedAt: '2026-10-30T08:00:00Z',
    terms: ['Điều kiện gói'],
  });

  it('lets admin approve a package hold without presenting a manual quote form', async () => {
    const record = intakeFixture();
    record.booking.packageAgreement = packageAgreement();
    mocks.workflowGet.mockResolvedValue(record);
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    renderBooking(false);
    await openAdminTab('Lịch & ekip');
    expect(
      await screen.findByRole('heading', { name: 'Thông tin gói khách đã xác nhận' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duyệt và giữ lịch tạm' })).toBeEnabled();
    expect(
      screen.queryByRole('heading', { name: 'Lập báo giá và đề xuất lịch' }),
    ).not.toBeInTheDocument();
  });

  it('notifies the exact approval failure beside the button and permits retry after assignment', async () => {
    const record = intakeFixture();
    record.booking.packageAgreement = packageAgreement();
    const reason =
      'Cần phân công ít nhất 3 thợ chụp trước khi duyệt giữ lịch. Hiện có 2 thợ; cần thêm 1 thợ.';
    mocks.workflowGet.mockResolvedValue(record);
    mocks.bookingReview
      .mockRejectedValueOnce(apiFailure(reason))
      .mockResolvedValueOnce({ _id: 'booking-1' });
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    renderBooking(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Xử lý yêu cầu' }));
    const approve = await screen.findByRole('button', { name: 'Duyệt và giữ lịch tạm' });
    fireEvent.click(approve);
    const notification = await screen.findByRole('alert');
    expect(notification).toHaveTextContent(reason);
    expect(notification.closest('section')).toContainElement(approve);
    expect(approve).toHaveAccessibleDescription(reason);
    expect(toast.error).toHaveBeenCalledWith(reason);
    expect(approve).toBeEnabled();
    expect(toast.success).not.toHaveBeenCalled();
    const updated = structuredClone(record);
    updated.booking.status = 'approved';
    updated.workflow.lifecycle = 'awaiting_deposit';
    mocks.workflowGet.mockResolvedValue(updated);
    fireEvent.click(approve);
    await waitFor(() => expect(mocks.bookingReview).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Duyệt và giữ lịch tạm' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith('Đã gửi phản hồi cho khách.');
  });

  it('shows the deposit deadline for a package and does not ask the client to accept another quote', async () => {
    const record = bookingFixture();
    record.booking.packageAgreement = packageAgreement();
    record.workflow.lifecycle = 'awaiting_deposit';
    record.workflow.resources = null;
    record.workflow.packageReservation = {
      status: 'held',
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      photographers: ['photo-1'],
    };
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    expect(
      await screen.findByRole('heading', { name: 'Đang giữ lịch tạm, chờ đặt cọc' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Tôi đồng ý báo giá/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Thông tin thành viên lớp' }),
    ).not.toBeInTheDocument();
  });

  it('polls a pending QR every five seconds and stops when the deposit confirms the schedule', async () => {
    const record = bookingFixture();
    record.booking.packageAgreement = packageAgreement();
    record.workflow.lifecycle = 'awaiting_deposit';
    record.workflow.resources = null;
    record.workflow.depositPayment = {
      provider: 'sepay',
      mode: 'sandbox',
      reference: 'YUME0123456789ABCDEF',
      bankName: 'MBBank',
      accountName: 'STUDIO SANDBOX',
      accountNumber: 'SBSTUDIO001',
      amount: 450000,
      depositRequired: 450000,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      status: 'pending',
      qrUrl: 'https://vietqr.app/img?amount=450000',
      downloadUrl: 'https://vietqr.app/img?download=true',
    };
    mocks.workflowGet.mockResolvedValueOnce(record);
    const paid = structuredClone(record);
    paid.workflow.version += 1;
    paid.workflow.lifecycle = 'confirmed';
    paid.workflow.resources = { scheduleId: 'paid-schedule', photographers: [], costumes: [] };
    paid.workflow.depositPayment = {
      ...record.workflow.depositPayment,
      status: 'paid',
      amount: 0,
      qrUrl: null,
      downloadUrl: null,
    };
    mocks.workflowGet.mockResolvedValue(paid);
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const page = renderBooking(true, '?payment=deposit');
    await act(async () => {});
    expect(screen.getByRole('img', { name: 'Mã QR thanh toán tiền cọc' })).toBeInTheDocument();
    try {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5001);
      });
      expect(mocks.workflowGet).toHaveBeenCalledTimes(2);
      expect(
        screen.queryByRole('img', { name: 'Mã QR thanh toán tiền cọc' }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Đã nhận tiền cọc' })).toBeInTheDocument();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15000);
      });
      expect(mocks.workflowGet).toHaveBeenCalledTimes(2);
    } finally {
      page.unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  it('lets the client complete the member roster after the package schedule is confirmed', async () => {
    const record = bookingFixture();
    record.booking.members = 25;
    record.workflow.members = Array.from({ length: 25 }, (_, index) => ({
      _id: `member-${index}`,
      studentId: `student-${index}`,
      name: `Học sinh ${index + 1}`,
      contact: '0901234567',
      height: 165,
      weight: 50,
      pantsSize: '28',
      shirtSize: 'M',
      costumeSizes: [],
    }));
    record.booking.packageAgreement = packageAgreement();
    record.workflow.packageReservation = {
      status: 'confirmed',
      expiresAt: new Date().toISOString(),
      photographers: ['photo-1'],
    };
    mocks.workflowGet.mockResolvedValue(record);
    mocks.workflowUpdateMembers.mockResolvedValue(record);
    renderBooking();
    expect(
      await screen.findByRole('heading', { name: 'Thông tin thành viên lớp' }),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: /Danh sách thành viên lớp/ });
    expect(screen.getAllByRole('table', { name: /Danh sách thành viên lớp/ })).toHaveLength(1);
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(screen.getByRole('button', { name: 'Thêm thành viên' })).toBeEnabled();
    fireEvent.change(within(table).getByLabelText('Họ tên học sinh 25'), {
      target: { value: 'Tên đã sửa' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu danh sách thành viên' }));
    await waitFor(() =>
      expect(mocks.workflowUpdateMembers).toHaveBeenCalledWith(
        'booking-1',
        7,
        expect.arrayContaining([
          expect.objectContaining({
            _id: 'member-24',
            name: 'Tên đã sửa',
            pantsSize: '28',
            shirtSize: 'M',
          }),
        ]),
        expect.any(String),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xóa học sinh 25' }));
    expect(within(table).getAllByRole('row')).toHaveLength(25);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thành viên' }));
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(within(table).getByLabelText('Họ tên học sinh 25')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm thành viên' }));
    expect(within(table).getAllByRole('row')).toHaveLength(27);
    expect(
      screen.getByText(/Danh sách vượt 1 học sinh so với dự kiến ban đầu/),
    ).toBeInTheDocument();
  });
  it('shows crew shortage alert when student roster exceeds photographer ratio', async () => {
    mocks.auth.user = { _id: 'sale-1', name: 'Sale', roles: [7] };
    const record = bookingFixture();
    record.booking.members = 25;
    record.booking.studentsPerCrew = 25;
    record.workflow.requiredPhotographers = 2;
    record.workflow.assignedPhotographer = { _id: 'photo-1', name: 'Thợ A' };
    record.booking.packageAgreement = packageAgreement();
    record.workflow.packageReservation = {
      status: 'confirmed',
      expiresAt: new Date().toISOString(),
      photographers: ['photo-1'],
    };
    record.workflow.members = Array.from({ length: 26 }, (_, index) => ({
      _id: `member-${index}`,
      studentId: `student-${index}`,
      name: `Học sinh ${index + 1}`,
      contact: '0901234567',
      costumeSizes: [],
    }));
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    expect(
      (await screen.findAllByText(/Cần bổ sung thợ chụp \(1\/2 thợ\)/)).length,
    ).toBeGreaterThan(0);
  });
  it('keeps a single read-only roster table while member entry is open', async () => {
    const record = bookingFixture();
    record.booking.packageAgreement = packageAgreement();
    record.workflow.memberEntry = { opened: true };
    record.workflow.members = [
      {
        _id: 'member-1',
        studentId: null,
        name: 'Nguyễn An',
        gender: 'female',
        contact: '0901234567',
        height: 165,
        weight: 50,
        pantsSize: '28',
        shirtSize: 'M',
        costumeSizes: [],
      },
    ];
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    const table = await screen.findByRole('table', { name: 'Danh sách thành viên lớp đã lưu' });
    expect(within(table).getAllByRole('row')).toHaveLength(2);
    for (const value of ['Nguyễn An', 'Nữ', '0901234567', '165', '50', '28', 'M']) {
      expect(within(table).getByRole('cell', { name: value })).toBeInTheDocument();
    }
    expect(
      screen.queryByRole('button', { name: 'Lưu danh sách thành viên' }),
    ).not.toBeInTheDocument();
  });
  it('lets admin prepare package costumes after automatic confirmation without confirming the schedule again', async () => {
    const record = bookingFixture();
    record.booking.packageAgreement = packageAgreement();
    record.workflow.assignedPhotographer = { _id: 'photo-1', name: 'Thợ chụp' };
    record.workflow.packageReservation = {
      status: 'confirmed',
      expiresAt: new Date().toISOString(),
      photographers: ['photo-1'],
    };
    record.workflow.progress = { status: 'not_started', deliveryVersion: 0, revisionRequests: [] };
    record.workflow.allowedCostumes = [{ costumeId: 'costume-1', name: 'Áo dài', sizes: ['M'] }];
    mocks.workflowGet.mockResolvedValue(record);
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    renderBooking(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Hoàn thiện danh sách' }));
    expect(screen.getByRole('tab', { name: 'Học sinh' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Lưu danh sách thành viên' })).toBeVisible();
    await openAdminTab('Lịch & ekip');
    expect(
      await screen.findByRole('heading', { name: 'Chuẩn bị trang phục cho buổi chụp' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kiểm tra tồn kho và lưu phân bổ' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Kiểm tra và giữ lịch' })).not.toBeInTheDocument();
    await openAdminTab('Bàn giao');
    expect(screen.getByRole('button', { name: 'Bắt đầu buổi chụp' })).toBeDisabled();
  });
  it.each(['delivered', 'accepted'] as const)(
    'keeps the album link and hides service changes for %s orders',
    async (lifecycle) => {
      const record = bookingFixture();
      record.workflow.lifecycle = lifecycle;
      record.workflow.progress = {
        status: 'delivered',
        deliveryVersion: 2,
        photos: [{ id: 'photo-1', name: 'edited.jpg', width: 1200, height: 800 }],
        revisionRequests: [],
      };
      mocks.workflowGet.mockResolvedValue(record);
      renderBooking();
      const link = await screen.findByRole('link', { name: 'Xem ảnh bàn giao' });
      expect(link).toHaveAttribute('href', '/account/bookings/booking-1/delivery');
      expect(screen.queryByLabelText('Nội dung cần chỉnh sửa')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Xác nhận ảnh đã đạt yêu cầu' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Yêu cầu thay đổi hoặc hủy dịch vụ' }),
      ).not.toBeInTheDocument();
    },
  );
  it('removes polling and visibility refresh after expiry even if the last status request fails', async () => {
    const record = bookingFixture();
    record.booking.packageAgreement = packageAgreement();
    record.workflow.lifecycle = 'awaiting_deposit';
    record.workflow.resources = null;
    record.workflow.depositPayment = {
      provider: 'sepay',
      mode: 'sandbox',
      reference: 'YUME0123456789ABCDEF',
      bankName: 'MBBank',
      accountName: 'Sandbox',
      accountNumber: 'SBSTUDIO001',
      amount: 450000,
      depositRequired: 450000,
      expiresAt: new Date(Date.now() + 1000).toISOString(),
      status: 'pending',
      qrUrl: 'https://vietqr.app/img',
      downloadUrl: 'https://vietqr.app/img?download=true',
    };
    mocks.workflowGet.mockResolvedValueOnce(record).mockRejectedValue(new Error('offline'));
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const page = renderBooking(true, '?payment=deposit');
    try {
      await act(async () => {});
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5001);
      });
      expect(mocks.workflowGet).toHaveBeenCalledTimes(2);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.advanceTimersByTimeAsync(15000);
      });
      expect(mocks.workflowGet).toHaveBeenCalledTimes(2);
      expect(
        screen.queryByRole('img', { name: 'Mã QR thanh toán tiền cọc' }),
      ).not.toBeInTheDocument();
    } finally {
      page.unmount();
      visibility.mockRestore();
      vi.useRealTimers();
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.auth.user = { _id: 'client-1', name: 'Khách thử', roles: [6] };
    let sequence = 0;
    mocks.requestId.mockImplementation(() => 'action-' + ++sequence);
    mocks.workflowGet.mockResolvedValue(bookingFixture());
    mocks.legacyGet.mockResolvedValue(null);
    mocks.bookingList.mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 20, total: 0 },
    });
    mocks.bookingNotifications.mockResolvedValue([]);
    mocks.photographers.mockResolvedValue([]);
    mocks.rentalGet.mockResolvedValue(rentalFixture());
    mocks.rentalPolicy.mockResolvedValue({
      version: 'rental-auto-v1',
      holdMinutes: 15,
      depositPercent: 30,
      maxPending: 2,
      leadHours: 24,
      turnaroundDays: 1,
      openHour: 9,
      closeHour: 17,
      closedWeekdays: [],
      terms: ['Sau khi ghi nhận cọc không được hủy/đổi đơn.'],
    });
    mocks.catalog.mockResolvedValue([
      {
        _id: 'costume-1',
        name: 'Áo dài',
        sizes: ['M', 'L'],
        rentalPrice: 100000,
        rentalDailyPrice: 100000,
        rentalSecurityDeposit: 100000,
        availableBySize: { M: 4, L: 2 },
        rentalDays: 1,
      },
    ]);
    mocks.rentalCreate.mockResolvedValue({ _id: 'created-rental' });
  });
  it('shows automatic cancellation reason and time without allowing review or assignment', async () => {
    const record = intakeFixture();
    record.booking.status = 'cancelled';
    record.booking.cancelledAt = '2026-10-18T00:00:00+07:00';
    record.booking.cancellationReason =
      'Tự động hủy vì đã quá ngày chụp dự kiến mà yêu cầu chưa được duyệt.';
    record.workflow.lifecycle = 'cancelled';
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    expect(await screen.findByText(/Tự động hủy vì đã quá ngày chụp dự kiến/)).toHaveTextContent(
      'Hủy lúc',
    );
    expect(screen.getAllByText('Đã hủy').length).toBeGreaterThan(0);
    expect(
      screen.getByText('Đơn đã hủy. Thông tin phân công được giữ để tra cứu.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duyệt yêu cầu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gắn thợ' })).not.toBeInTheDocument();
  });

  it('takes the existing account booking action to the shared booking entry', async () => {
    renderPage(<BookingsPage />, '/account/bookings', '/account/bookings', false);
    await screen.findByText('Chưa có yêu cầu phù hợp.');
    const booking = screen.getByRole('link', { name: 'Chụp kỉ yếu' });
    expect(booking).toHaveAttribute('href', '/account/bookings/new');

    fireEvent.click(booking);
    expect(await screen.findByTestId('destination')).toHaveTextContent('/account/bookings/new');
  });

  it('keeps an intake request informational with one back link and no quote or payment actions', async () => {
    const record = intakeFixture();
    record.booking.endAt = '2026-10-18T03:00:00.000Z';
    record.booking.pricePerMember = 750000;
    mocks.workflowGet.mockResolvedValue(record);
    const { container } = renderBooking();
    await screen.findByRole('heading', { name: 'Yêu cầu của lớp 12A1' });
    expect(screen.getAllByRole('region', { name: 'Tiến độ đơn' })).toHaveLength(1);
    expect(
      within(screen.getByRole('region', { name: 'Tiến độ đơn' })).getAllByRole('listitem'),
    ).toHaveLength(7);
    expect(container.querySelector('[aria-current="step"]')).toHaveTextContent('Chờ duyệt');
    expect(container.querySelector('.customer-booking-intake')).toHaveTextContent('18/10/2026');
    expect(
      screen.getByText('Yêu cầu đang chờ studio xem xét. Thời gian đề xuất chưa giữ lịch.'),
    ).toBeInTheDocument();
    const back = screen.getByRole('link', { name: 'Đơn của tôi' });
    expect(screen.getAllByRole('link', { name: 'Đơn của tôi' })).toHaveLength(1);
    expect(back).toHaveAttribute('href', '/account/orders?tab=bookings');
    expect(screen.getAllByRole('button', { name: 'Tải lại hồ sơ' })).toHaveLength(1);
    expect(screen.queryByText(/Phiên bản hồ sơ|₫/)).not.toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Chi tiết báo giá' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Thanh toán và đối soát' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: /Tôi đồng ý báo giá|Ghi nhận giao dịch|Gửi yêu cầu cho studio|Hủy/,
      }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Loại yêu cầu')).not.toBeInTheDocument();
    fireEvent.click(back);
    expect(await screen.findByTestId('destination')).toHaveTextContent(
      '/account/orders?tab=bookings',
    );
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it('handles missing intake fields and timestamps without displaying processing history', async () => {
    const empty = intakeFixture();
    delete empty.booking.className;
    delete empty.booking.school;
    delete empty.booking.contactName;
    delete empty.booking.phone;
    delete empty.booking.note;
    const updated = intakeFixture();
    updated.workflow.createdAt = '2026-10-12T02:00:00.000Z';
    updated.workflow.events = [
      {
        action: 'intake.updated',
        message: 'Studio đã nhận thông tin bổ sung của lớp.',
        at: '2026-10-12T09:30:00.000Z',
      },
    ];
    mocks.workflowGet.mockResolvedValueOnce(empty).mockResolvedValue(updated);
    mocks.legacyGet
      .mockRejectedValueOnce(apiFailure('Không tải được hồ sơ ban đầu'))
      .mockResolvedValue({
        ...updated.booking,
        createdAt: '2026-10-12T01:30:00.000Z',
        events: [{ message: 'Lớp đã gửi yêu cầu chụp.', at: '2026-10-12T08:00:00.000Z' }],
      });
    renderBooking();
    await screen.findByText('Yêu cầu đang chờ studio xem xét. Thời gian đề xuất chưa giữ lịch.');
    expect(screen.getAllByText('Chưa cập nhật').length).toBeGreaterThan(0);
    expect(screen.queryByRole('heading', { name: 'Lịch sử xử lý' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Invalid Date|undefined|NaN/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại hồ sơ' }));
    await within(await screen.findByRole('region', { name: 'Thông tin yêu cầu' })).findByText(
      /12\/10\/2026\s*·\s*08:30/,
    );
    expect(screen.queryByText('Studio đã nhận thông tin bổ sung của lớp.')).not.toBeInTheDocument();
    expect(screen.queryByText('Lớp đã gửi yêu cầu chụp.')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Thông tin yêu cầu' })).getByText(
        /12\/10\/2026\s*·\s*08:30/,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Chưa có cập nhật trong quy trình.')).not.toBeInTheDocument();
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it('leaves intake presentation after refresh and keeps the existing active quote consent contract', async () => {
    const fresh = bookingFixture(false);
    fresh.workflow.version = 8;
    fresh.workflow.quote!.version = 3;
    mocks.workflowGet.mockResolvedValueOnce(intakeFixture()).mockResolvedValue(fresh);
    const accepted = bookingFixture();
    accepted.workflow.version = 9;
    accepted.workflow.quote!.version = 3;
    mocks.workflowAct.mockResolvedValue(accepted);
    const { container } = renderBooking();
    await screen.findByRole('heading', { name: 'Yêu cầu của lớp 12A1' });
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại hồ sơ' }));
    const consent = await screen.findByRole('button', { name: 'Tôi đồng ý báo giá phiên bản 3' });
    expect(container.querySelector('.customer-booking-intake')).toBeNull();
    expect(screen.getByRole('table', { name: 'Chi tiết báo giá' })).toBeInTheDocument();
    expect(mocks.workflowGet).toHaveBeenCalledTimes(2);
    expect(mocks.workflowAct).not.toHaveBeenCalled();
    fireEvent.click(consent);
    await waitFor(() =>
      expect(mocks.workflowAct).toHaveBeenCalledWith(
        'booking-1',
        8,
        'quote.accept',
        {},
        'action-1',
      ),
    );
  });

  it('keeps pending admin requests on the legacy approval form and its required feedback gate', async () => {
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    mocks.workflowGet.mockResolvedValue(intakeFixture());
    const { container } = renderBooking(false);
    await openAdminTab('Lịch & ekip');
    await screen.findByRole('heading', { name: 'Xét duyệt yêu cầu ban đầu' });
    expect(container.querySelector('.customer-booking-intake')).toBeNull();
    expect(container.querySelector('main .admin-yearbook')).toBeInTheDocument();
    const feedback = screen.getByLabelText('Phản hồi cho khách');
    expect(feedback.tagName).toBe('TEXTAREA');
    expect(feedback).not.toHaveClass('customer-control');
    const approve = screen.getByRole('button', { name: 'Duyệt yêu cầu' });
    const reject = screen.getByRole('button', { name: 'Từ chối' });
    expect(approve).toBeEnabled();
    expect(reject).toBeEnabled();
    expect(approve).toHaveAccessibleDescription(
      'Nhập nội dung phản hồi cho khách trước khi duyệt yêu cầu.',
    );
    fireEvent.click(approve);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Nhập nội dung phản hồi cho khách trước khi duyệt yêu cầu.',
    );
    expect(toast.error).toHaveBeenCalledWith(
      'Nhập nội dung phản hồi cho khách trước khi duyệt yêu cầu.',
    );
    expect(mocks.bookingReview).not.toHaveBeenCalled();
    fireEvent.click(reject);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Nhập lý do từ chối để phản hồi cho khách.',
    );
    expect(mocks.bookingReview).not.toHaveBeenCalled();
    fireEvent.change(feedback, { target: { value: 'Studio đã nhận yêu cầu của lớp.' } });
    expect(approve).toBeEnabled();
    expect(reject).toBeEnabled();
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it('keeps quote quantity/unit/total and payment data readable in the customer table', async () => {
    renderBooking();
    const table = await screen.findByRole('table', { name: 'Chi tiết báo giá' });
    expect(within(table).getByRole('cell', { name: '2' })).toHaveAttribute(
      'data-label',
      'Số lượng',
    );
    expect(within(table).getByRole('cell', { name: '750.000 ₫' })).toHaveAttribute(
      'data-label',
      'Đơn giá',
    );
    expect(within(table).getAllByRole('cell', { name: '1.500.000 ₫' })[0]).toHaveAttribute(
      'data-label',
      'Thành tiền',
    );
    expect(screen.getByText('Cọc cần có')).toBeInTheDocument();
    expect(screen.getByText('Đã hoàn')).toBeInTheDocument();
    expect(screen.getByText('1.000.000 ₫')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ghi nhận thanh toán' })).not.toBeInTheDocument();
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it.each(['requested', 'proposed'] as const)(
    'hides service change controls even when a request is %s',
    async (status) => {
      const record = bookingFixture();
      record.workflow.lifecycle = 'change_pending';
      record.workflow.changeRequest = {
        _id: 'change-1',
        kind: 'change',
        status,
        priceDelta: 0,
        terms: [],
        note: 'Lớp muốn đổi địa điểm chụp sang công viên.',
        at: '2026-10-01T08:00:00.000Z',
      };
      mocks.workflowGet.mockResolvedValue(record);
      renderBooking();
      await screen.findByRole('heading', { name: 'Lớp 12A' });
      expect(
        screen.queryByRole('heading', { name: 'Yêu cầu thay đổi hoặc hủy dịch vụ' }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText(record.workflow.changeRequest.note!)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Rút yêu cầu' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Gửi yêu cầu cho studio' }),
      ).not.toBeInTheDocument();
      expect(mocks.workflowAct).not.toHaveBeenCalled();
    },
  );

  it('displays the supplied quote total independently of line sums and keeps the existing nonfinite fallback', async () => {
    const record = bookingFixture();
    record.workflow.quote!.total = 9876543210;
    record.workflow.quote!.lines = [
      { label: 'Giá chưa xác định', quantity: 2, unitPrice: Number.NaN },
    ];
    record.workflow.payments!.totalDue = 0;
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    const table = await screen.findByRole('table', { name: 'Chi tiết báo giá' });
    expect(within(table).getAllByRole('cell', { name: '0 ₫' })).toHaveLength(2);
    expect(within(table).getByRole('cell', { name: '9.876.543.210 ₫' })).toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it('shows a stale quote failure without optimistic consent, then reloads the current workflow version', async () => {
    const old = bookingFixture(false),
      fresh = bookingFixture(false);
    fresh.workflow.version = 8;
    fresh.workflow.quote!.version = 3;
    mocks.workflowGet.mockResolvedValueOnce(old).mockResolvedValue(fresh);
    mocks.workflowAct.mockRejectedValueOnce(apiFailure('Báo giá đã thay đổi'));
    renderBooking();
    fireEvent.click(await screen.findByRole('button', { name: 'Tôi đồng ý báo giá phiên bản 2' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Báo giá đã thay đổi');
    expect(toast.error).toHaveBeenCalledWith('Báo giá đã thay đổi');
    expect(screen.getByRole('button', { name: 'Tôi đồng ý báo giá phiên bản 2' })).toBeEnabled();
    expect(mocks.workflowAct).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại hồ sơ' }));
    const accepted = bookingFixture(true);
    accepted.workflow.version = 9;
    accepted.workflow.quote!.version = 3;
    mocks.workflowAct.mockResolvedValue(accepted);
    fireEvent.click(await screen.findByRole('button', { name: 'Tôi đồng ý báo giá phiên bản 3' }));
    await waitFor(() =>
      expect(mocks.workflowAct.mock.calls[1].slice(0, 4)).toEqual([
        'booking-1',
        8,
        'quote.accept',
        {},
      ]),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Tôi đồng ý báo giá phiên bản/ }),
      ).not.toBeInTheDocument(),
    );
  });

  it('does not display old cancellation proposals or their actions', async () => {
    const record = bookingFixture();
    record.workflow.changeRequest = {
      _id: 'change-current',
      kind: 'cancel',
      status: 'proposed',
      priceDelta: -1000000,
      finalPayable: 500000,
      refundDue: 0,
      terms: ['Điều kiện hủy'],
      at: '2026-10-01T08:00:00.000Z',
    };
    mocks.workflowGet.mockResolvedValue(record);
    renderBooking();
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    expect(screen.queryByRole('button', { name: 'Đồng ý đề xuất' })).not.toBeInTheDocument();
    expect(screen.queryByText('Điều kiện hủy')).not.toBeInTheDocument();
    expect(mocks.workflowAct).not.toHaveBeenCalled();
  });

  it('retains legacy admin fields and native controls outside customer appearance', async () => {
    mocks.auth.user = { _id: 'admin-1', name: 'Admin', roles: [0] };
    mocks.workflowGet.mockResolvedValue(bookingFixture(false));
    const { container } = renderBooking(false);
    await openAdminTab('Lịch & ekip');
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    expect(container.querySelector('main .admin-yearbook')).toBeInTheDocument();
    expect(screen.getByLabelText('Ngày chụp')).toHaveAttribute('type', 'date');
    expect(screen.getByLabelText('Ngày chụp')).not.toHaveClass('customer-control');
    expect(screen.getByRole('button', { name: 'Gửi phiên bản báo giá mới' })).not.toHaveClass(
      'customer-button',
    );
    expect(screen.queryByRole('button', { name: /Tôi đồng ý báo giá/ })).not.toBeInTheDocument();
    expect(container.querySelector('[class*="customer-order-"]')).toBeNull();
  });

  it('keeps rental size/quantity/period prices and both due and refund rows including zero', async () => {
    renderRental();
    await screen.findByRole('heading', { name: 'Đơn thuê trang phục' });
    expect(screen.getByRole('list', { name: 'Trang phục trong đơn' })).toHaveTextContent('Áo dài');
    expect(screen.getByText('Cỡ M · 2 món')).toBeInTheDocument();
    expect(screen.getByText(/Đơn giá kỳ thuê ban đầu:/)).toHaveTextContent('100.000 ₫');
    expect(screen.getByText('Cọc bảo đảm theo đơn:').closest('.customer-price')).toHaveTextContent(
      '500.000 ₫',
    );
    expect(screen.getByText('Còn thu')).toBeInTheDocument();
    expect(screen.getByText('Cần hoàn')).toBeInTheDocument();
    expect(screen.getAllByText('0 ₫')).toHaveLength(2);
    expect(mocks.rentalAct).not.toHaveBeenCalled();
  });

  it('submits an extension with its native date and suppresses repeated clicks while pending', async () => {
    const order = rentalFixture('checked_out');
    const extensionDate = new Date(Date.now() + 31 * 86400000).toISOString().slice(0, 10);
    mocks.rentalGet.mockResolvedValue(order);
    const pending = deferred<RentalOrder>();
    mocks.rentalAct.mockReturnValue(pending.promise);
    renderRental();
    await screen.findByRole('heading', { name: 'Đơn thuê trang phục' });
    fireEvent.change(screen.getByLabelText('Ngày trả gia hạn'), {
      target: { value: extensionDate },
    });
    fireEvent.change(screen.getByLabelText('Lý do thay đổi đơn thuê'), {
      target: { value: '  Thêm buổi diễn  ' },
    });
    const send = screen.getByRole('button', { name: 'Gửi yêu cầu thay đổi đơn thuê' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(send).toBeDisabled();
    expect(mocks.rentalAct).toHaveBeenCalledTimes(1);
    expect(mocks.rentalAct).toHaveBeenLastCalledWith(
      'rental-1',
      6,
      'change.request',
      { kind: 'extend', note: 'Thêm buổi diễn', returnDate: extensionDate },
      'action-1',
    );
    order.change = {
      _id: 'extend-1',
      kind: 'extend',
      status: 'requested',
      note: 'Thêm buổi diễn',
      terms: [],
      returnDate: extensionDate,
    };
    await act(async () => pending.resolve({ ...order }));
    expect(
      screen.queryByRole('button', { name: 'Gửi yêu cầu thay đổi đơn thuê' }),
    ).not.toBeInTheDocument();
  });

  it('cancels before handover without an extension date and preserves keys across failure/retry', async () => {
    mocks.rentalGet.mockResolvedValue(rentalFixture('awaiting_deposit'));
    mocks.rentalAct.mockRejectedValue(apiFailure('Chưa gửi được yêu cầu'));
    renderRental();
    await screen.findByRole('heading', { name: 'Đơn thuê trang phục' });
    expect(screen.queryByLabelText('Ngày trả gia hạn')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Lý do thay đổi đơn thuê'), {
      target: { value: '  Hủy trước giao  ' },
    });
    const send = screen.getByRole('button', { name: 'Gửi yêu cầu thay đổi đơn thuê' });
    fireEvent.click(send);
    await screen.findByRole('alert');
    fireEvent.click(send);
    await waitFor(() => expect(send).toBeEnabled());
    expect(mocks.rentalAct).toHaveBeenCalledTimes(2);
    expect(mocks.rentalAct).toHaveBeenLastCalledWith(
      'rental-1',
      6,
      'change.request',
      { kind: 'cancel', note: 'Hủy trước giao' },
      'action-1',
    );
    fireEvent.change(screen.getByLabelText('Lý do thay đổi đơn thuê'), {
      target: { value: 'Lý do mới' },
    });
    fireEvent.click(send);
    await waitFor(() => expect(mocks.rentalAct).toHaveBeenCalledTimes(3));
    expect(mocks.rentalAct.mock.calls[2][4]).toBe('action-2');
  });

  it('uses the refreshed rental quote version after a stale failure and never consents automatically', async () => {
    const old = rentalFixture('quoting'),
      fresh = rentalFixture('quoting');
    fresh.version = 7;
    fresh.quote!.version = 3;
    mocks.rentalGet.mockResolvedValueOnce(old).mockResolvedValue(fresh);
    mocks.rentalAct.mockRejectedValueOnce(apiFailure('Phiên bản đã thay đổi'));
    renderRental();
    fireEvent.click(await screen.findByRole('button', { name: 'Tôi đồng ý báo giá thuê 2' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Phiên bản đã thay đổi');
    expect(mocks.rentalAct).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại hồ sơ' }));
    const accepted = rentalFixture('awaiting_deposit');
    accepted.version = 8;
    accepted.quote!.version = 3;
    mocks.rentalAct.mockResolvedValue(accepted);
    fireEvent.click(await screen.findByRole('button', { name: 'Tôi đồng ý báo giá thuê 3' }));
    await waitFor(() =>
      expect(mocks.rentalAct).toHaveBeenLastCalledWith(
        'rental-1',
        7,
        'quote.accept',
        { quoteVersion: 3 },
        'action-2',
      ),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: /Tôi đồng ý báo giá thuê/ }),
      ).not.toBeInTheDocument(),
    );
  });

  it('accepts an extension proposal using the active change id without recalculating its final fee', async () => {
    const order = rentalFixture('checked_out');
    order.quote!.fee = 250000;
    order.change = {
      _id: 'extend-current',
      kind: 'extend',
      status: 'proposed',
      finalFee: 350000,
      note: 'Gia hạn',
      terms: ['Giá cuối'],
      returnDate: futureDate(),
    };
    mocks.rentalGet.mockResolvedValue(order);
    const pending = deferred<RentalOrder>();
    mocks.rentalAct.mockReturnValue(pending.promise);
    renderRental();
    const accept = await screen.findByRole('button', { name: 'Đồng ý thay đổi đơn thuê' });
    expect(screen.getByText(/Phí gia hạn đã đồng ý:/)).toHaveTextContent('50.000 ₫');
    expect(screen.getByText(/Phí thuê cuối cùng:/)).toHaveTextContent('350.000 ₫');
    fireEvent.click(accept);
    fireEvent.click(accept);
    expect(mocks.rentalAct).toHaveBeenCalledTimes(1);
    expect(mocks.rentalAct).toHaveBeenLastCalledWith(
      'rental-1',
      6,
      'change.accept',
      { changeId: 'extend-current' },
      'action-1',
    );
    order.change.status = 'applied';
    await act(async () => pending.resolve({ ...order }));
    expect(
      screen.queryByRole('button', { name: 'Đồng ý thay đổi đơn thuê' }),
    ).not.toBeInTheDocument();
  });

  it('keeps new rental drafts through a guest login redirect and reuses a failed submission key', async () => {
    mocks.auth.user = null;
    const rentalPath = `/rental/start?item=costume-1&receiveDate=${futureDate()}&returnDate=${futureDate()}`;
    const first = renderPage(<NewRentalPage />, rentalPath, '/rental/start');
    expect(document.querySelectorAll('input[type="date"]')).toHaveLength(2);
    await screen.findByRole('group', { name: 'Mẫu thuê 1' });
    fireEvent.change(screen.getByLabelText('Kích cỡ 1'), { target: { value: 'M' } });
    fireEvent.change(screen.getByLabelText('Số lượng 1'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Người liên hệ'), {
      target: { value: '  Khách thuê  ' },
    });
    fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: '0901234567' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem lại yêu cầu thuê' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: /Tôi đã đọc/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập để đặt thuê' }));
    expect(await screen.findByTestId('destination')).toHaveTextContent(
      '/login?returnTo=' +
        encodeURIComponent(
          `/rental/start?item=costume-1&receiveDate=${futureDate()}&returnDate=${futureDate()}`,
        ),
    );
    expect(JSON.parse(sessionStorage.getItem(RENTAL_DRAFT_KEY)!)).toMatchObject({
      preview: true,
      lines: [{ costumeId: 'costume-1', size: 'M', quantity: '2' }],
    });
    first.unmount();
    mocks.auth.user = { _id: 'client-1', name: 'Khách thuê', roles: [6] };
    const pending = deferred<RentalOrder>();
    mocks.rentalCreate
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue({ _id: 'created-rental' });
    renderPage(<NewRentalPage />, rentalPath, '/rental/start');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Tôi đã đọc/ }));
    const send = await screen.findByRole('button', { name: 'Đặt thuê và thanh toán cọc' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(mocks.rentalCreate).toHaveBeenCalledTimes(1);
    await act(async () => pending.reject(apiFailure('Gửi thất bại')));
    await screen.findByRole('alert');
    if (!screen.getByRole<HTMLInputElement>('checkbox', { name: /Tôi đã đọc/ }).checked)
      fireEvent.click(await screen.findByRole('checkbox', { name: /Tôi đã đọc/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Đặt thuê và thanh toán cọc' }));
    await screen.findByTestId('destination');
    expect(screen.getByTestId('destination')).toHaveTextContent(
      '/account/rentals/created-rental?payment=deposit',
    );
    expect(mocks.rentalCreate).toHaveBeenCalledTimes(2);
    expect(mocks.rentalCreate).toHaveBeenLastCalledWith(
      {
        termsAccepted: true,
        policyVersion: 'rental-auto-v1',
        contactName: 'Khách thuê',
        phone: '0901234567',
        note: '',
        receiveDate: futureDate(),
        returnDate: futureDate(),
        lines: [{ costumeId: 'costume-1', size: 'M', quantity: 2 }],
      },
      'action-1',
    );
    expect(sessionStorage.getItem(RENTAL_DRAFT_KEY)).toBeNull();
  });
});
