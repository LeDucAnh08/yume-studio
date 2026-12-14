import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import customersReducer from '../store/slices/customersSlice';
import CustomersPage from './CustomersPage';
import CustomerDetailPage from './CustomerDetailPage';
import { customerService } from '../services/customerService';
import { scheduleService } from '../services/scheduleService';
import { packageService } from '../services/packageService';
import { userService } from '../services/userService';
import type { Customer } from '../types';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'adm-1', name: 'Hùng Danh', username: 'hungdanh', roles: [1] } }),
}));

vi.mock('../services/customerService', async (orig) => {
  const actual = await orig<typeof import('../services/customerService')>();
  return {
    ...actual,
    customerService: {
      ...actual.customerService,
      getAll: vi.fn(),
      getOne: vi.fn(),
      getStudents: vi.fn(),
      updateStage: vi.fn(),
      addNote: vi.fn(),
      createContract: vi.fn(),
      getFeedbackLink: vi.fn(),
    },
  };
});

vi.mock('../services/scheduleService', () => ({
  scheduleService: { getAll: vi.fn() },
}));

vi.mock('../services/packageService', () => ({
  packageService: { getAll: vi.fn() },
}));

vi.mock('../services/userService', () => ({
  userService: { getCoordinators: vi.fn(), getPhotographers: vi.fn() },
}));

vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const baseClass: Customer = {
  _id: 'cls-1',
  className: 'Test',
  school: 'THCS Lê Lợi',
  contactName: 'Hùng',
  contactPhone: '0855022004',
  contactAddress: 'Hà Nội',
  total: 33,
  totalMale: 19,
  totalFemale: 14,
  pipelineStage: 'deposited',
  depositAmount: 500000,
  depositDate: '2026-12-08T00:00:00.000Z',
  activityLogs: [
    {
      _id: 'log-1',
      type: 'stage_change',
      fromStage: 'contacted',
      toStage: 'deposited',
      note: 'Đã nhận tiền cọc 500k',
      actorName: 'Hùng Danh',
      at: '2026-12-08T13:00:00.000Z',
    },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  vi.mocked(customerService.getAll).mockResolvedValue({
    data: [baseClass],
    total: 1,
    page: 1,
    limit: 500,
    stageCounts: { deposited: 1 },
    schools: ['THCS Lê Lợi'],
  });
  vi.mocked(customerService.getOne).mockResolvedValue(baseClass);
  vi.mocked(customerService.getStudents).mockResolvedValue({ source: 'legacy', students: [] });
  vi.mocked(scheduleService.getAll).mockResolvedValue({ data: [], total: 0, page: 1, limit: 100 });
  vi.mocked(packageService.getAll).mockResolvedValue([
    {
      _id: 'pkg-vip1',
      name: 'Vip 1',
      pricePerMember: 539000,
      studentsPerCrew: 15,
    },
  ]);
  vi.mocked(userService.getCoordinators).mockResolvedValue([]);
  vi.mocked(userService.getPhotographers).mockResolvedValue([]);
});

describe('Class CRM Kanban & Contract workflow', () => {
  it('switches to Kanban Bảng view showing 8 pipeline columns and class cards', async () => {
    const store = configureStore({ reducer: { customers: customersReducer } });
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/customers']}>
          <CustomersPage />
        </MemoryRouter>
      </Provider>,
    );

    await screen.findByRole('table', { name: 'Danh sách lớp học' });
    fireEvent.click(screen.getByRole('button', { name: /Bảng/i }));

    expect(await screen.findByText('500.000 đ')).toBeInTheDocument();
    expect(screen.getAllByText('1. Chưa làm việc').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('4. Đã cọc').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('8. Hoàn thành').length).toBeGreaterThanOrEqual(2);
  });

  it('replaces Không chốt with Lớp huỷ cọc after deposit and copies feedback link synchronously', async () => {
    const execCommand = vi.fn(() => true);
    document.execCommand = execCommand;

    const contactedClass: Customer = {
      ...baseClass,
      pipelineStage: 'contacted',
      depositAmount: 0,
      feedbackUrl: '/feedback/cls-1?access=tok-123',
    };
    vi.mocked(customerService.getOne).mockResolvedValueOnce(contactedClass);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/customers/cls-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('button', { name: /Không chốt/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Lớp huỷ cọc/i })).not.toBeInTheDocument();

    vi.mocked(customerService.updateStage!).mockResolvedValueOnce({
      ...contactedClass,
      pipelineStage: 'not_shot',
      depositAmount: 500000,
      selectedPackage: { _id: 'pkg-vip1', name: 'Vip 1', pricePerMember: 539000 },
    });
    fireEvent.click(screen.getByRole('button', { name: /Chuyển sang: Đã cọc/i }));
    const pkgSelect = (await screen.findByLabelText(/Gói kỷ yếu \*/i)) as HTMLSelectElement;
    expect(pkgSelect.value).toBe('pkg-vip1');
    fireEvent.click(screen.getByLabelText(/Tạo lịch chụp luôn/i));
    expect(screen.getByLabelText(/Gói kỷ yếu \*/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Ghi chú/i), {
      target: { value: 'Đã nhận cọc gói Vip 1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Xác nhận$/i }));
    await waitFor(() =>
      expect(customerService.updateStage).toHaveBeenCalledWith(
        'cls-1',
        expect.objectContaining({
          stage: 'deposited',
          packageId: 'pkg-vip1',
          createSchedule: false,
        }),
      ),
    );
    unmount();

    const notShotClass: Customer = {
      ...baseClass,
      pipelineStage: 'not_shot',
      feedbackUrl: '/feedback/cls-1?access=tok-123',
    };
    vi.mocked(customerService.getOne).mockResolvedValueOnce(notShotClass);

    const { unmount: unmountNotShot } = render(
      <MemoryRouter initialEntries={['/customers/cls-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('button', { name: /Lớp huỷ cọc/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Không chốt/i })).not.toBeInTheDocument();
    expect(
      screen.getByText(/Chỉ tạo được link feedback sau khi lớp hoàn tất buổi chụp/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Link form feedback của lớp')).not.toBeInTheDocument();
    unmountNotShot();

    const printingPendingClass: Customer = {
      ...baseClass,
      pipelineStage: 'printing_pending',
      feedbackUrl: '/feedback/cls-1?access=tok-123',
    };
    vi.mocked(customerService.getOne).mockResolvedValueOnce(printingPendingClass);

    render(
      <MemoryRouter initialEntries={['/customers/cls-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const linkInput = (await screen.findByLabelText(
      'Link form feedback của lớp',
    )) as HTMLInputElement;
    expect(linkInput.value).toContain('/feedback/cls-1?access=tok-123');
    expect(screen.queryByRole('button', { name: /Lớp huỷ cọc/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Lớp huỷ cọc/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Copy$/i }));
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('allows deposited class to create and view formatted 8-page contract document', async () => {
    const withContract: Customer = {
      ...baseClass,
      contractData: {
        contractNumber: '20261208/YUME STUDIO',
        signedDate: '2026-12-08T13:45:00.000Z',
        packageId: 'pkg-vip1',
        packageName: 'Vip 1',
        pricePerMember: 539000,
        shootDate: '2026-12-09T00:00:00.000Z',
        location: 'Hà Nội',
        total: 33,
        totalMale: 19,
        totalFemale: 14,
        studentsPerCrew: 15,
        recommendedPhotographers: 3,
        photographerCount: 3,
        videographerCount: 0,
        durationLabel: '1 ngày',
        editingScopeLabel: 'Chỉnh sửa toàn bộ file ảnh',
        deliveryDays: 14,
        extraServices: [],
        extraServicesTotal: 0,
        packageSubtotal: 17787000,
        totalAmount: 17787000,
        totalAmountInWords: 'Mười bảy triệu bảy trăm tám mươi bảy nghìn đồng',
        depositAmount: 500000,
        depositDate: '2026-12-08T00:00:00.000Z',
        remainingAmount: 17287000,
        depositMethodText: 'Chuyển khoản',
        partyB: {
          companyName: 'YUME STUDIO – CHỤP ẢNH KỶ YẾU',
          address: 'Hà Nội',
          representative: 'Lại Trần Hiếu',
          role: 'Sale',
          cccd: '002206000116',
          phone: '0818.321.871',
          bankAccountName: 'Lê Đức Anh',
          bankAccountNumber: '3598702147',
          bankName: 'MBBank',
        },
        createdAt: '2026-12-08T13:45:00.000Z',
        createdByName: 'Hùng Danh',
      },
    };
    vi.mocked(customerService.createContract).mockResolvedValue(withContract);

    render(
      <MemoryRouter initialEntries={['/customers/cls-1']}>
        <Routes>
          <Route path="/customers/:id" element={<CustomerDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Quy trình chăm sóc')).toBeInTheDocument();
    expect(screen.getByText('Đã nhận tiền cọc 500k')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo' }));
    expect(await screen.findByText(/17\.787\.000 đ/)).toBeInTheDocument();
    expect(screen.getByText(/17\.287\.000 đ/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo hợp đồng' }));

    await waitFor(() => expect(customerService.createContract).toHaveBeenCalled());
    expect(await screen.findByText('HỢP ĐỒNG DỊCH VỤ CHỤP ẢNH KỶ YẾU')).toBeInTheDocument();
    expect(screen.getByText('Mười bảy triệu bảy trăm tám mươi bảy nghìn đồng')).toBeInTheDocument();
    expect(screen.getByText('BẢNG GIÁ TRANG PHỤC PHÁT SINH')).toBeInTheDocument();
  });
});
