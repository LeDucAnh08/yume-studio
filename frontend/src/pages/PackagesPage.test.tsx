import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PackagesPage from './PackagesPage';
import packagesReducer from '../store/slices/packagesSlice';

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  costumeTypes: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../services/packageService', () => ({
  packageService: {
    getAll: mocks.getAll,
    create: mocks.create,
    update: mocks.update,
    remove: mocks.remove,
  },
}));

vi.mock('../services/costumeTypeService', () => ({
  costumeTypeService: {
    getAll: mocks.costumeTypes,
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

const samplePackage = {
  _id: 'pkg-1',
  name: 'Gói Thanh Xuân',
  pricePerMember: 180000,
  depositPercent: 30,
  depositHoldHours: 24,
  duration: 'half_day' as const,
  editingScope: 'full' as const,
  deliveryDays: 7,
  studentsPerCrew: 20,
  description: 'Gói cơ bản cho lớp',
  isPopular: false,
  costumes: [{ _id: 'type-1', name: 'Áo dài' }],
};

function renderPackages() {
  const store = configureStore({
    reducer: { packages: packagesReducer },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <PackagesPage />
      </MemoryRouter>
    </Provider>,
  );
}

describe('PackagesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    mocks.getAll.mockResolvedValue([samplePackage]);
    mocks.costumeTypes.mockResolvedValue([{ _id: 'type-1', name: 'Áo dài' }]);
    mocks.create.mockResolvedValue({ ...samplePackage, _id: 'pkg-2', name: 'Gói Cao Cấp' });
    mocks.update.mockResolvedValue({ ...samplePackage, name: 'Gói Thanh Xuân Mới' });
    mocks.remove.mockResolvedValue({});
  });

  it('allows creating a package with valid inputs and omits blank optional numeric fields', async () => {
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');

    fireEvent.click(screen.getByRole('button', { name: 'Thêm gói' }));
    const dialog = screen.getByRole('dialog', { name: 'Thêm gói chụp' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() => {
      expect(within(dialog).getByText('Vui lòng nhập tên gói.')).toBeInTheDocument();
    });
    expect(mocks.create).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/Tên gói/i), {
      target: { value: '  Gói Cao Cấp  ' },
    });
    fireEvent.change(within(dialog).getByLabelText(/Giá\/thành viên/i), {
      target: { value: '320000' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Gói Cao Cấp',
          pricePerMember: 320000,
          depositPercent: 30,
          depositHoldHours: 24,
          deliveryDays: undefined,
          studentsPerCrew: undefined,
        }),
      );
    });
    expect(mocks.toastSuccess).toHaveBeenCalledWith('Thêm gói chụp thành công!');
  });

  it('filters packages by search and edits an existing package', async () => {
    mocks.getAll.mockResolvedValue([
      samplePackage,
      { ...samplePackage, _id: 'pkg-2', name: 'Gói VIP', description: 'Flycam' },
    ]);
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');
    expect(screen.getByText('Gói VIP')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm gói chụp kỷ yếu' }), {
      target: { value: 'VIP' },
    });
    expect(screen.queryByText('Gói Thanh Xuân')).not.toBeInTheDocument();
    expect(screen.getByText('Gói VIP')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sửa gói Gói VIP' }));
    const dialog = screen.getByRole('dialog', { name: 'Sửa gói chụp' });
    fireEvent.change(within(dialog).getByLabelText(/Tên gói/i), {
      target: { value: 'Gói VIP Pro' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));

    await waitFor(() => {
      expect(mocks.update).toHaveBeenCalledWith(
        'pkg-2',
        expect.objectContaining({ name: 'Gói VIP Pro' }),
      );
    });
  });

  it('confirms deletion and surfaces server error messages when deletion is blocked', async () => {
    mocks.remove.mockRejectedValueOnce({
      response: { data: { message: 'Gói đã có đơn hoặc lịch chụp; không thể xóa.' } },
    });
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');

    fireEvent.click(screen.getByRole('button', { name: 'Xoá gói Gói Thanh Xuân' }));
    const confirm = screen.getByRole('dialog', { name: 'Xác nhận xoá' });
    expect(confirm).toHaveTextContent('Gói Thanh Xuân');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Xoá' }));

    await waitFor(() => {
      expect(mocks.remove).toHaveBeenCalledWith('pkg-1');
    });
    expect(mocks.toastError).toHaveBeenCalledWith('Gói đã có đơn hoặc lịch chụp; không thể xóa.');

    fireEvent.click(screen.getByRole('button', { name: 'Xoá gói Gói Thanh Xuân' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Xác nhận xoá' })).getByRole('button', {
        name: 'Xoá',
      }),
    );
    await waitFor(() => {
      expect(mocks.toastSuccess).toHaveBeenCalledWith('Đã xoá gói chụp.');
    });
  });
});
