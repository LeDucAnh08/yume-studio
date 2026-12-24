import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { packageService } from '../services/packageService';
import { bookingService } from '../services/bookingService';
import {
  BOOKING_DRAFT_KEY,
  createBookingDraft,
  readBookingDraft,
  writeBookingDraft,
} from '../services/bookingDraft';
import { NewBookingPage } from './BookingsPage';
import ExcelJS from 'exceljs';

const { auth } = vi.hoisted(() => ({
  auth: {
    user: { _id: 'client-1', name: 'Khách thử', roles: [6] } as {
      _id: string;
      name: string;
      roles: number[];
    } | null,
  },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => auth,
}));

vi.mock('../services/packageService', () => ({
  packageService: { listPublic: vi.fn() },
}));

vi.mock('../services/bookingService', () => ({
  bookingLabels: { pending: 'Chờ duyệt', approved: 'Đã duyệt yêu cầu', rejected: 'Đã từ chối' },
  bookingService: {
    costumes: vi.fn(),
    create: vi.fn(),
    list: vi.fn(),
    get: vi.fn(),
    review: vi.fn(),
    notifications: vi.fn(),
    read: vi.fn(),
  },
}));

const vnDateTimeInput = (value: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
};

const futureWindow = (days = 30, hours = 2) => {
  const day = vnDateTimeInput(new Date(Date.now() + days * 24 * 60 * 60 * 1000)).slice(0, 10);
  const start = new Date(`${day}T08:00:00+07:00`);
  return {
    start: vnDateTimeInput(start),
    end: vnDateTimeInput(new Date(start.getTime() + hours * 60 * 60 * 1000)),
  };
};

function RouteDestination() {
  const location = useLocation();
  return (
    <>
      <p data-testid="destination">{location.pathname + location.search + location.hash}</p>
      <p data-testid="destination-state">{JSON.stringify(location.state)}</p>
    </>
  );
}

async function choosePackage() {
  await screen.findByRole('heading', { name: 'Chọn gói chụp phù hợp' });
  fireEvent.click(screen.getAllByRole('button', { name: 'Chọn gói' })[0]);
  fireEvent.click(screen.getByRole('button', { name: /Tiếp tục/ }));
  await screen.findByRole('heading', { name: 'Cho Yume biết về lớp mình' });
}

function fillDetails(options: { endDays?: number } = {}) {
  const { start, end } = futureWindow(30);
  const endValue = options.endDays
    ? vnDateTimeInput(
        new Date(Date.parse(`${start}:00+07:00`) + options.endDays * 24 * 60 * 60 * 1000),
      )
    : end;
  fireEvent.change(screen.getByLabelText('Tên lớp / nhóm'), { target: { value: '12A1' } });
  fireEvent.change(screen.getByLabelText('Trường'), { target: { value: 'THPT Yume' } });
  fireEvent.change(screen.getByLabelText('Họ tên người liên hệ'), {
    target: { value: 'Khách thử' },
  });
  fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: '0901234567' } });
  fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '30' } });
  fireEvent.change(screen.getByLabelText('Địa điểm mong muốn'), { target: { value: 'Hà Nội' } });
  const startInput = screen.getByLabelText<HTMLInputElement>(/^Ngày.*bắt đầu mong muốn$/);
  fireEvent.change(startInput, {
    target: { value: startInput.type === 'date' ? start.slice(0, 10) : start },
  });
  const endInput = screen.getByLabelText<HTMLInputElement>('Ngày và giờ kết thúc mong muốn');
  if (!endInput.readOnly) {
    fireEvent.change(endInput, { target: { value: endValue } });
  }
  return { start, end: endInput.value };
}

async function reviewRequest() {
  fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
  await screen.findByRole('heading', { name: 'Thông tin học sinh' });
  fireEvent.click(screen.getByRole('button', { name: /Xem lại yêu cầu/ }));
  await screen.findByRole('heading', { name: 'Kiểm tra trước khi gửi' });
  const consent = screen.getByRole('checkbox', { name: /Tôi đồng ý giá gói/ });
  if (!(consent as HTMLInputElement).checked) fireEvent.click(consent);
}

describe('NewBookingPage', () => {
  it('imports Excel into empty rows, validates cells, preserves edits on failure and restores the draft', async () => {
    const draft = {
      ...createBookingDraft('client-1'),
      step: 3 as const,
      members: '3',
      students: [
        {
          name: 'Đã nhập tay',
          phone: '',
          height: '',
          weight: '',
          pantsSize: '',
          shirtSize: '',
          notes: 'Giữ nguyên',
        },
      ],
    };
    writeBookingDraft(draft);
    const open = () =>
      render(
        <MemoryRouter>
          <NewBookingPage />
        </MemoryRouter>,
      );
    const page = open();
    await screen.findByRole('heading', { name: 'Thông tin học sinh' });
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Học sinh');
    sheet.addRow([
      'Họ tên',
      'Số điện thoại',
      'Chiều cao (cm)',
      'Cân nặng (kg)',
      'Size quần',
      'Size áo',
    ]);
    sheet.addRow(['Nguyễn An', '0901234567', 165, 50, '28', 'M']);
    sheet.addRow(['Bình', 'sai', 300, 60, 'M', 'L']);
    const buffer = await workbook.xlsx.writeBuffer();
    const file = new File([buffer], 'hoc-sinh.xlsx');
    Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
    fireEvent.change(screen.getByLabelText('Chọn file Excel học sinh'), {
      target: { files: [file] },
    });
    await screen.findByText(/Đã nhập 2 học sinh/);
    expect(screen.getByLabelText('Họ tên học sinh 1')).toHaveValue('Đã nhập tay');
    expect(screen.getByLabelText('Họ tên học sinh 2')).toHaveValue('Nguyễn An');
    expect(screen.getByLabelText('Số điện thoại học sinh 2')).toHaveValue('0901234567');
    expect(screen.getByLabelText('Size áo học sinh 2')).toHaveValue('M');
    expect(screen.getByLabelText('Chiều cao (cm) học sinh 3')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(screen.getByLabelText('Số điện thoại học sinh 3')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    const saved = readBookingDraft();
    fireEvent.change(screen.getByLabelText('Chọn file Excel học sinh'), {
      target: { files: [file] },
    });
    await screen.findByText(/bảng chỉ còn 0 hàng trống/);
    expect(readBookingDraft()).toEqual(saved);
    expect(bookingService.create).not.toHaveBeenCalled();
    page.unmount();
    open();
    expect(await screen.findByLabelText('Họ tên học sinh 2')).toHaveValue('Nguyễn An');
    expect(readBookingDraft()?.students[0].notes).toBe('Giữ nguyên');
  });
  it('restores a yearbook review and keeps later edits instead of replaying stale history state', async () => {
    const window = futureWindow();
    const bookingDraft = {
      ...createBookingDraft('client-1'),
      restorationId: 'restore-yearbook',
      step: 4 as const,
      packageId: 'package-1',
      className: '12A1',
      school: 'Trường A',
      contactName: 'Đại diện lớp',
      phone: '0901234567',
      members: '1',
      startAt: window.start,
      endAt: window.end,
      location: 'Sân trường',
      note: 'Nội dung từ đơn cũ',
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
    };
    const open = () =>
      render(
        <MemoryRouter
          initialEntries={[{ pathname: '/account/bookings/new', state: { bookingDraft } }]}
        >
          <NewBookingPage />
        </MemoryRouter>,
      );
    let page = open();
    expect(
      await screen.findByRole('heading', { name: 'Kiểm tra trước khi gửi' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Nội dung từ đơn cũ')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Tôi đồng ý giá gói/ })).not.toBeChecked();
    expect(readBookingDraft()?.students[0]).toMatchObject({
      name: 'Nguyễn An',
      height: '165',
      shirtSize: 'M',
    });
    expect(bookingService.create).not.toHaveBeenCalled();
    writeBookingDraft({
      ...readBookingDraft()!,
      note: 'Đã sửa sau khi khôi phục',
      idempotencyKey: 'fresh-retry-key',
    });
    page.unmount();
    page = open();
    expect(await screen.findByText('Đã sửa sau khi khôi phục')).toBeInTheDocument();
    expect(readBookingDraft()?.idempotencyKey).toBe('fresh-retry-key');
    page.unmount();
  });
  it.each([
    ['full_day', '19:00'],
    ['half_day', '13:00'],
    ['two_thirds_day', '15:00'],
  ] as const)('automatically fills and submits the end time for %s', async (duration, end) => {
    vi.mocked(packageService.listPublic).mockResolvedValue([
      { _id: 'package-1', name: 'Gói thử', pricePerMember: 500_000, duration },
    ]);
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    const endInput = screen.getByLabelText('Ngày và giờ kết thúc mong muốn');
    expect(endInput).toHaveAttribute('readonly');
    expect(endInput).toHaveValue('');
    fillDetails();
    const startInput = screen.getByLabelText('Ngày bắt đầu mong muốn');
    expect(startInput).toHaveAttribute('type', 'date');
    fireEvent.change(startInput, { target: { value: '2099-11-01' } });
    expect(endInput).toHaveValue(`2099-11-01T${end}`);
    fireEvent.change(startInput, { target: { value: '2099-11-02' } });
    expect(endInput).toHaveValue(`2099-11-02T${end}`);
    expect(readBookingDraft()).toMatchObject({
      startAt: '2099-11-02T07:00',
      endAt: `2099-11-02T${end}`,
    });
    fireEvent.change(startInput, { target: { value: '' } });
    expect(endInput).toHaveValue('');
    fireEvent.change(startInput, { target: { value: '2099-11-02' } });
    await reviewRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bookingService.create).mock.calls[0][0]).toMatchObject({
      startAt: new Date('2099-11-02T07:00:00+07:00').toISOString(),
      endAt: new Date(`2099-11-02T${end}:00+07:00`).toISOString(),
    });
  });

  it('recalculates a restored draft and package changes, and allows manual ends without a duration', async () => {
    sessionStorage.setItem(
      BOOKING_DRAFT_KEY,
      JSON.stringify({
        ...createBookingDraft('client-1'),
        packageId: 'package-1',
        step: 2,
        startAt: '2099-11-01T22:27',
        endAt: '2099-11-02T04:27',
      }),
    );
    vi.mocked(packageService.listPublic).mockResolvedValue([
      { _id: 'package-1', name: 'Gói nửa ngày', pricePerMember: 500_000, duration: 'half_day' },
      { _id: 'package-2', name: 'Gói trọn ngày', pricePerMember: 700_000, duration: 'full_day' },
      { _id: 'package-3', name: 'Gói linh hoạt', pricePerMember: 900_000 },
    ]);
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Ngày và giờ kết thúc mong muốn')).toHaveValue(
        '2099-11-01T13:00',
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    fireEvent.click(
      within(screen.getByRole('heading', { name: 'Gói trọn ngày' }).closest('article')!).getByRole(
        'button',
        { name: 'Chọn gói' },
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục/ }));
    expect(screen.getByLabelText('Ngày bắt đầu mong muốn')).toHaveValue('2099-11-01');
    expect(screen.getByLabelText('Ngày và giờ kết thúc mong muốn')).toHaveValue('2099-11-01T19:00');
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    fireEvent.click(
      within(screen.getByRole('heading', { name: 'Gói linh hoạt' }).closest('article')!).getByRole(
        'button',
        { name: 'Chọn gói' },
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục/ }));
    const manualEnd = screen.getByLabelText('Ngày và giờ kết thúc mong muốn');
    expect(manualEnd).not.toHaveAttribute('readonly');
    fireEvent.change(manualEnd, { target: { value: '2099-11-01T11:00' } });
    expect(manualEnd).toHaveValue('2099-11-01T11:00');
  });

  it('accepts a date at a month boundary without carrying over the current time', async () => {
    vi.mocked(packageService.listPublic).mockResolvedValue([
      { _id: 'package-1', name: 'Gói thử', pricePerMember: 500_000, duration: 'full_day' },
    ]);
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    fireEvent.change(screen.getByLabelText('Ngày bắt đầu mong muốn'), {
      target: { value: '2099-11-30' },
    });
    expect(screen.getByLabelText('Ngày và giờ kết thúc mong muốn')).toHaveValue('2099-11-30T19:00');
    await reviewRequest();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(bookingService.create).not.toHaveBeenCalled();
  });

  it.each([
    ['06:00', '2099-11-30'],
    ['22:27', '2099-12-01'],
  ])('sets the earliest shooting date correctly at %s Vietnam time', async (time, minimumDay) => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(`2099-11-30T${time}:00+07:00`));
    try {
      vi.mocked(packageService.listPublic).mockResolvedValue([
        { _id: 'package-1', name: 'Gói thử', pricePerMember: 500_000, duration: 'full_day' },
      ]);
      render(
        <MemoryRouter>
          <NewBookingPage />
        </MemoryRouter>,
      );
      await choosePackage();
      expect(screen.getByLabelText('Ngày bắt đầu mong muốn')).toHaveAttribute('min', minimumDay);
      fillDetails();
      fireEvent.change(screen.getByLabelText('Ngày bắt đầu mong muốn'), {
        target: { value: minimumDay },
      });
      await reviewRequest();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally {
      now.mockRestore();
    }
  });

  it('numbers 25 student rows without a notes column and preserves details through reload and resizing', async () => {
    const page = render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(26);
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual([
      'STT',
      'Họ tên',
      'Số điện thoại',
      'Chiều cao (cm)',
      'Cân nặng (kg)',
      'Size quần',
      'Size áo',
    ]);
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual(Array.from({ length: 25 }, (_, index) => String(index + 1)));
    for (const [label, value] of [
      ['Họ tên', 'Nguyễn An'],
      ['Số điện thoại', '0901234567'],
      ['Chiều cao (cm)', '165.5'],
      ['Cân nặng (kg)', '52.5'],
      ['Size quần', '28'],
      ['Size áo', 'M'],
    ])
      fireEvent.change(screen.getByLabelText(`${label} học sinh 1`), { target: { value } });
    page.unmount();
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Thông tin học sinh' });
    expect(screen.getByLabelText('Họ tên học sinh 1')).toHaveValue('Nguyễn An');
    expect(screen.getByLabelText('Size quần học sinh 1')).toHaveValue('28');
    expect(screen.queryByLabelText('Ghi chú học sinh 1')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '26' } });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    expect(screen.getAllByRole('row')).toHaveLength(27);
    expect(screen.getByLabelText('Họ tên học sinh 1')).toHaveValue('Nguyễn An');
    fireEvent.click(screen.getByRole('button', { name: /Xem lại yêu cầu/ }));
    expect(screen.getByText('Nguyễn An')).toBeInTheDocument();
    expect(screen.getByText('Đã nhập 1 / 26 học sinh.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đồng ý giá gói/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bookingService.create).mock.calls[0][0].students).toEqual([
      {
        name: 'Nguyễn An',
        phone: '0901234567',
        height: 165.5,
        weight: 52.5,
        pantsSize: '28',
        shirtSize: 'M',
        notes: '',
      },
    ]);
  });

  it('validates entered student details and prevents reducing the count over populated rows', async () => {
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    fireEvent.change(screen.getByLabelText('Chiều cao (cm) học sinh 21'), {
      target: { value: '251' },
    });
    fireEvent.change(screen.getByLabelText('Cân nặng (kg) học sinh 21'), {
      target: { value: '-1' },
    });
    fireEvent.change(screen.getByLabelText('Số điện thoại học sinh 21'), {
      target: { value: 'abc' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Xem lại yêu cầu/ }));
    for (const label of ['Họ tên', 'Số điện thoại', 'Chiều cao (cm)', 'Cân nặng (kg)']) {
      expect(screen.getByLabelText(`${label} học sinh 21`)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(bookingService.create).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Họ tên học sinh 21'), { target: { value: 'Bạn B' } });
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Các hàng ngoài số lượng mới vẫn có thông tin',
    );
    fireEvent.change(screen.getByLabelText(/^Số thành viên dự kiến/), { target: { value: '21' } });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    expect(screen.getByLabelText('Họ tên học sinh 21')).toHaveValue('Bạn B');
  });

  it('requires agreement to the published package price and deposit before submission', async () => {
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    await reviewRequest();
    const consent = screen.getByRole('checkbox', { name: /Tôi đồng ý giá gói/ });
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Vui lòng xác nhận giá gói');
    expect(bookingService.create).not.toHaveBeenCalled();
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bookingService.create).mock.calls[0][0].packageAgreement).toMatchObject({
      accepted: true,
      depositPercent: 30,
      holdHours: 24,
    });
  });
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
    auth.user = { _id: 'client-1', name: 'Khách thử', roles: [6] };
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    vi.mocked(packageService.listPublic).mockResolvedValue([
      { _id: 'package-1', name: 'Gói thử', pricePerMember: 500_000 },
      { _id: 'package-2', name: 'Gói nâng cao', pricePerMember: 700_000 },
      { _id: 'package-3', name: 'Gói trọn bộ', pricePerMember: 900_000 },
      { _id: 'package-4', name: 'Gói bổ sung', pricePerMember: 1_100_000 },
    ]);
    vi.mocked(bookingService.create).mockResolvedValue({ _id: 'booking-1' });
    vi.mocked(bookingService.costumes).mockResolvedValue([]);
  });

  it('rejects a package shoot spanning different calendar days before submission', async () => {
    render(
      <MemoryRouter>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails({ endDays: 1 });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    expect(
      await screen.findByText('Buổi chụp theo gói cần bắt đầu và kết thúc trong cùng ngày.'),
    ).toBeInTheDocument();
    expect(bookingService.create).not.toHaveBeenCalled();
  });

  it('keeps discovery context and package comparison while collecting class and VN schedule details', async () => {
    render(
      <MemoryRouter
        initialEntries={[
          '/booking/start?source=portfolio&package=package-1&concept=Vintage&item=costume-1&itemName=Áo%20dài',
        ]}
      >
        <NewBookingPage />
      </MemoryRouter>,
    );

    await screen.findByText('Concept tham khảo: Vintage');
    expect(
      screen.queryByRole('navigation', { name: 'Khám phá và tài khoản' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Dịch vụ' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Concept' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Bảng giá' })).not.toBeInTheDocument();
    const packageStep = screen.getByRole('region', { name: 'Chọn gói chụp phù hợp' });
    const packageCards = within(packageStep).getAllByRole('article');
    expect(packageCards).toHaveLength(4);
    expect(
      within(packageCards[3]).getByRole('heading', { name: 'Gói bổ sung' }),
    ).toBeInTheDocument();
    packageCards
      .slice(0, 3)
      .forEach((card) =>
        fireEvent.click(within(card).getByRole('button', { name: 'So sánh gói' })),
      );
    expect(screen.getByRole('heading', { name: 'So sánh gói dịch vụ' })).toBeInTheDocument();
    fireEvent.click(within(packageCards[3]).getByRole('button', { name: 'So sánh gói' }));
    expect(
      await screen.findByText('Bạn có thể so sánh tối đa 3 gói cùng lúc.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đang chọn' }));
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục/ }));

    const times = fillDetails();
    await reviewRequest();
    expect(screen.getByText('12A1')).toBeInTheDocument();
    expect(screen.getByText('THPT Yume')).toBeInTheDocument();
    const readableContext = 'Trang phục/phụ kiện tham khảo: Áo dài';
    expect(
      within(screen.getByRole('complementary', { name: 'Bạn đang tham khảo' })).getByText(
        readableContext,
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Kiểm tra trước khi gửi' })).getByText(
        readableContext,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/mã costume-1/)).not.toBeInTheDocument();
    expect(screen.queryByText('Nguồn: Trang giới thiệu')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sửa thông tin' }));
    expect(screen.getByLabelText('Tên lớp / nhóm')).toHaveValue('12A1');
    expect(screen.getByLabelText('Ngày và giờ bắt đầu mong muốn')).toHaveValue(times.start);
    fireEvent.click(screen.getByRole('button', { name: /Quay lại/ }));
    const comparison = screen.getByRole('region', { name: 'So sánh gói dịch vụ' });
    for (const name of ['Gói thử', 'Gói nâng cao', 'Gói trọn bộ']) {
      expect(within(comparison).getByRole('heading', { name })).toBeInTheDocument();
    }
    expect(
      within(comparison).queryByRole('heading', { name: 'Gói bổ sung' }),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Chọn gói chụp phù hợp' })).getAllByRole('article'),
    ).toHaveLength(4);
  });

  it('keeps the guest review draft and return target through sign-in before submitting', async () => {
    auth.user = null;
    const returnTo =
      '/booking/start?source=concepts&concept=Vintage&item=costume-1&itemName=' +
      encodeURIComponent('Áo dài') +
      '#review';
    const guest = render(
      <MemoryRouter initialEntries={[returnTo]}>
        <Routes>
          <Route path="/booking/start" element={<NewBookingPage />} />
          <Route path="*" element={<RouteDestination />} />
        </Routes>
      </MemoryRouter>,
    );

    await choosePackage();
    const { start, end } = fillDetails();
    fireEvent.change(screen.getByLabelText('Điều Yume nên biết thêm'), {
      target: { value: 'Chụp cùng cô chủ nhiệm.' },
    });
    await reviewRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập để gửi' }));

    expect(await screen.findByTestId('destination')).toHaveTextContent('/login');
    expect(screen.getByTestId('destination-state').textContent).toBe(
      JSON.stringify({ from: returnTo }),
    );
    expect(bookingService.create).not.toHaveBeenCalled();
    const saved = JSON.parse(sessionStorage.getItem(BOOKING_DRAFT_KEY) || 'null');
    expect(saved).toMatchObject({
      ownerId: null,
      step: 4,
      packageId: 'package-1',
      className: '12A1',
      school: 'THPT Yume',
      contactName: 'Khách thử',
      members: '30',
      startAt: start,
      endAt: end,
      source: 'concepts',
      concept: 'Vintage',
      itemId: 'costume-1',
      itemName: 'Áo dài',
      note: 'Chụp cùng cô chủ nhiệm.',
    });

    guest.unmount();
    auth.user = { _id: 'client-1', name: 'Khách thử', roles: [6] };
    render(
      <MemoryRouter initialEntries={[returnTo]}>
        <Routes>
          <Route path="/booking/start" element={<NewBookingPage />} />
          <Route path="*" element={<RouteDestination />} />
        </Routes>
      </MemoryRouter>,
    );

    await screen.findByRole('heading', { name: 'Kiểm tra trước khi gửi' });
    const review = screen.getByRole('region', { name: 'Kiểm tra trước khi gửi' });
    await within(review).findByText('Gói thử');
    for (const text of ['12A1', 'THPT Yume', 'Gói thử', 'Chụp cùng cô chủ nhiệm.']) {
      expect(within(review).getByText(text)).toBeInTheDocument();
    }
    expect(within(review).getByText('Trang phục/phụ kiện tham khảo: Áo dài')).toBeInTheDocument();
    expect(screen.queryByText(/mã costume-1/)).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(bookingService.create).not.toHaveBeenCalled();
    fireEvent.click(submit);

    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    const [payload, key] = vi.mocked(bookingService.create).mock.calls[0];
    expect(key).toBe(saved.idempotencyKey);
    expect(payload).toMatchObject({
      packageId: 'package-1',
      className: '12A1',
      school: 'THPT Yume',
      contactName: 'Khách thử',
      members: 30,
      startAt: new Date(`${start}:00+07:00`).toISOString(),
      endAt: new Date(`${end}:00+07:00`).toISOString(),
    });
    expect(payload.note).toContain('Trang phục/phụ kiện tham khảo: Áo dài (mã costume-1)');
    expect(payload.note).toContain('Nguồn: Concept');
    expect(payload.note).toContain('Chụp cùng cô chủ nhiệm.');
    expect(await screen.findByTestId('destination')).toHaveTextContent(
      '/account/bookings/booking-1',
    );
    expect(sessionStorage.getItem(BOOKING_DRAFT_KEY)).toBeNull();
  });

  it('allows a booking 30 days ahead, sends class details, and reuses the key only for an unchanged retry', async () => {
    vi.mocked(bookingService.create)
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockRejectedValueOnce(new Error('temporary failure'))
      .mockResolvedValueOnce({ _id: 'booking-1' });
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );

    await choosePackage();
    const { start, end } = fillDetails();
    await reviewRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await screen.findByRole('alert');
    const first = vi.mocked(bookingService.create).mock.calls[0];

    fireEvent.click(screen.getByRole('button', { name: 'Sửa thông tin' }));
    await reviewRequest();
    await screen.findByRole('heading', { name: 'Kiểm tra trước khi gửi' });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(2));
    const second = vi.mocked(bookingService.create).mock.calls[1];
    expect(second[1]).toBe(first[1]);

    fireEvent.click(screen.getByRole('button', { name: 'Sửa thông tin' }));
    fireEvent.change(screen.getByLabelText('Tên lớp / nhóm'), { target: { value: '12A2' } });
    await reviewRequest();
    await screen.findByRole('heading', { name: 'Kiểm tra trước khi gửi' });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(3));

    const [payload, thirdKey] = vi.mocked(bookingService.create).mock.calls[2];
    expect(payload).toMatchObject({
      packageId: 'package-1',
      className: '12A2',
      school: 'THPT Yume',
      contactName: 'Khách thử',
      phone: '0901234567',
      members: 30,
      location: 'Hà Nội',
    });
    expect(payload.startAt).toBe(new Date(`${start}:00+07:00`).toISOString());
    expect(payload.endAt).toBe(new Date(`${end}:00+07:00`).toISOString());
    expect(first[1]).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
    expect(thirdKey).not.toBe(first[1]);
    await waitFor(() => expect(sessionStorage.getItem('yume.booking-draft.v1')).toBeNull());
  });

  it('rejects a requested time range longer than seven days', async () => {
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails({ endDays: 8 });
    fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
    expect(
      await screen.findByText('Khoảng thời gian yêu cầu không được dài quá 7 ngày.'),
    ).toBeInTheDocument();
    expect(bookingService.create).not.toHaveBeenCalled();
  });

  it('validates phone on blur and blocks review for blank, malformed or incorrectly sized numbers', async () => {
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    const phone = screen.getByLabelText('Số điện thoại');
    for (const value of [
      '',
      '        ',
      '........',
      'abcdefgh',
      '12345678',
      '0000000000',
      '090123456',
      '09012345678',
      '+840901234567',
      '090123456a',
      '09+01234567',
    ]) {
      fireEvent.change(phone, { target: { value } });
      fireEvent.blur(phone);
      expect(phone).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('alert')).toHaveTextContent(
        value.trim() ? 'Nhập số điện thoại gồm 10 chữ số' : 'Vui lòng nhập số điện thoại.',
      );
      fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
      expect(
        screen.queryByRole('heading', { name: 'Kiểm tra trước khi gửi' }),
      ).not.toBeInTheDocument();
      expect(bookingService.create).not.toHaveBeenCalled();
    }
    fireEvent.change(phone, { target: { value: '0901234567' } });
    expect(phone).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await reviewRequest();
  });

  it.each(['0901234567', '+84901234567', '090 123 4567', '(+84) 90.123.4567'])(
    'accepts and submits the valid phone format %s',
    async (phone) => {
      render(
        <MemoryRouter initialEntries={['/account/bookings/new']}>
          <NewBookingPage />
        </MemoryRouter>,
      );
      await choosePackage();
      fillDetails();
      fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: phone } });
      await reviewRequest();
      fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
      await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
      expect(vi.mocked(bookingService.create).mock.calls[0][0].phone).toBe(phone);
    },
  );

  it('allows clearing and restoring member text, validates whole numbers and submits a numeric member count', async () => {
    const page = render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await choosePackage();
    fillDetails();
    const input = screen.getByRole('textbox', { name: /^Số thành viên dự kiến/ });
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveValue('');
    expect(readBookingDraft()?.members).toBe('');
    page.unmount();
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { name: 'Cho Yume biết về lớp mình' });
    const restored = screen.getByRole('textbox', { name: /^Số thành viên dự kiến/ });
    expect(restored).toHaveValue('');
    for (const value of ['', '0', '-1', '1.5', '1e2', 'abc', '1001']) {
      fireEvent.change(restored, { target: { value } });
      fireEvent.click(screen.getByRole('button', { name: /Nhập thông tin học sinh/ }));
      expect(restored).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Nhập số thành viên là số nguyên từ 1 đến 1.000.',
      );
      expect(bookingService.create).not.toHaveBeenCalled();
    }
    fireEvent.change(restored, { target: { value: '40' } });
    await reviewRequest();
    expect(screen.getByText('40 thành viên')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bookingService.create).mock.calls[0][0].members).toBe(40);
  });

  it('shows included clothing in the package, comparison and review without a selection step or catalog request', async () => {
    vi.mocked(packageService.listPublic).mockResolvedValue([
      {
        _id: 'package-1',
        name: 'Gói thử',
        pricePerMember: 500_000,
        costumes: [
          { _id: 'type-1', name: 'Áo dài' },
          { _id: 'type-2', name: 'Vest' },
        ],
      },
    ]);
    render(
      <MemoryRouter initialEntries={['/account/bookings/new']}>
        <NewBookingPage />
      </MemoryRouter>,
    );
    const card = (await screen.findAllByRole('article'))[0];
    expect(within(card).getByText('Trang phục đã bao gồm')).toBeInTheDocument();
    expect(within(card).getByText('Áo dài, Vest')).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'So sánh gói' }));
    expect(screen.getByText('Đã bao gồm trang phục: Áo dài, Vest')).toBeInTheDocument();
    await choosePackage();
    fillDetails();
    await reviewRequest();
    expect(
      within(screen.getByRole('list', { name: 'Các bước gửi yêu cầu' })).getAllByRole('listitem'),
    ).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'Trang phục đã bao gồm' })).toBeInTheDocument();
    expect(screen.getByText('Áo dài, Vest')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sửa trang phục' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Giữ tạm 24 giờ/)).not.toBeInTheDocument();
    expect(bookingService.costumes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
    await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
    expect(vi.mocked(bookingService.create).mock.calls[0][0]).not.toHaveProperty(
      'costumeSelections',
    );
  });

  it.each([
    [1, 3],
    [2, 3],
    [2, 4],
    [3, 3],
    [4, 3],
  ] as const)(
    'migrates version %i step %i to student intake, preserving entered details and dropping obsolete costume choices',
    async (version, step) => {
      const { start, end } = futureWindow();
      sessionStorage.setItem(
        `yume.booking-draft.v${version}`,
        JSON.stringify({
          ...createBookingDraft(),
          version,
          step,
          packageId: 'package-1',
          className: '12A cũ',
          school: 'THPT Yume',
          contactName: 'Khách thử',
          phone: '0901234567',
          members: 30,
          location: 'Hà Nội',
          startAt: start,
          endAt: end,
          note: 'Bản nháp cũ',
          students: [
            {
              name: 'Học sinh trước cập nhật',
              phone: '',
              height: '',
              weight: '',
              pantsSize: '',
              shirtSize: '',
            },
          ],
          costumeSelections: [{ costumeId: 'obsolete', size: 'M', quantity: 20 }],
        }),
      );
      expect(readBookingDraft()).toMatchObject({
        version: 4,
        step: 3,
        className: '12A cũ',
        note: 'Bản nháp cũ',
      });
      expect(readBookingDraft()).not.toHaveProperty('costumeSelections');
      expect(readBookingDraft()?.students[0].notes).toBe('');
      render(
        <MemoryRouter initialEntries={['/account/bookings/new']}>
          <NewBookingPage />
        </MemoryRouter>,
      );
      await screen.findByRole('heading', { name: 'Thông tin học sinh' });
      fireEvent.change(screen.getByLabelText('Họ tên học sinh 30'), {
        target: { value: 'Học sinh cuối danh sách' },
      });
      expect(readBookingDraft()?.students[29].name).toBe('Học sinh cuối danh sách');
      fireEvent.click(screen.getByRole('button', { name: /Xem lại yêu cầu/ }));
      await screen.findByText('Gói thử');
      expect(screen.getByRole('row', { name: 'Học sinh 30' })).toHaveTextContent('30');
      expect(screen.getByRole('heading', { name: 'Kiểm tra trước khi gửi' })).toBeInTheDocument();
      expect(screen.getByText('Bản nháp cũ')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đồng ý giá gói/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Gửi yêu cầu tới Yume' }));
      await waitFor(() => expect(bookingService.create).toHaveBeenCalledTimes(1));
      expect(vi.mocked(bookingService.create).mock.calls[0][0]).not.toHaveProperty(
        'costumeSelections',
      );
      expect(sessionStorage.getItem(`yume.booking-draft.v${version}`)).toBeNull();
    },
  );
});
