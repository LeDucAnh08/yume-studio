import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PackagesPage from './PackagesPage';
import packagesReducer from '../store/slices/packagesSlice';

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../services/packageService', () => ({
  packageService: { getAll: mocks.getAll, remove: mocks.remove },
}));
vi.mock('react-toastify', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

const samplePackage = {
  _id: 'pkg-1',
  name: 'Gói Thanh Xuân',
  pricePerMember: 180000,
  duration: 'half_day' as const,
  editingScope: 'full' as const,
  deliveryDays: 7,
  studentsPerCrew: 20,
  description: 'Gói cơ bản cho lớp',
  isPopular: false,
  costumes: [{ _id: 'type-1', name: 'Áo dài' }],
};

function renderPackages() {
  const store = configureStore({ reducer: { packages: packagesReducer } });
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
    mocks.getAll.mockResolvedValue([samplePackage]);
    mocks.remove.mockResolvedValue({});
  });

  it('links to the single package editor for creating and editing', async () => {
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');
    expect(screen.getByRole('link', { name: 'Thêm gói' })).toHaveAttribute(
      'href',
      '/settings/packages/new',
    );
    expect(screen.getByRole('link', { name: 'Chỉnh sửa gói Gói Thanh Xuân' })).toHaveAttribute(
      'href',
      '/settings/packages/pkg-1',
    );
  });

  it('keeps only edit and delete actions in each row and opens no modal', async () => {
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');
    expect(screen.queryByRole('link', { name: /Nội dung chi tiết/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sửa gói/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Chỉnh sửa gói/ })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /Xoá gói/ })).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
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
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('pkg-1'));
    expect(mocks.toastError).toHaveBeenCalledWith('Gói đã có đơn hoặc lịch chụp; không thể xóa.');

    fireEvent.click(screen.getByRole('button', { name: 'Xoá gói Gói Thanh Xuân' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Xác nhận xoá' })).getByRole('button', {
        name: 'Xoá',
      }),
    );
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledWith('Đã xoá gói chụp.'));
  });

  it('filters packages by search', async () => {
    mocks.getAll.mockResolvedValue([
      samplePackage,
      { ...samplePackage, _id: 'pkg-2', name: 'Gói VIP', description: 'Flycam' },
    ]);
    renderPackages();
    await screen.findByText('Gói Thanh Xuân');
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm gói chụp kỷ yếu' }), {
      target: { value: 'VIP' },
    });
    expect(screen.queryByText('Gói Thanh Xuân')).not.toBeInTheDocument();
    expect(screen.getByText('Gói VIP')).toBeInTheDocument();
  });
});
