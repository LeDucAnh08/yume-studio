import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import customersReducer from '../store/slices/customersSlice';
import CustomersPage from './CustomersPage';
import type { Customer } from '../types';
const auth = vi.hoisted(() => ({ roles: [1] as number[] }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'staff', roles: auth.roles } }),
}));

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('../services/customerService', () => ({ customerService: mocks }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const customer: Customer = {
  _id: 'class-1',
  className: '12A1',
  school: 'Trường THPT có tên dài',
  contactName: 'Mai Anh',
  contactPhone: '0901234567',
  contactAddress: 'Hà Nội',
  total: 40,
  totalMale: 20,
  totalFemale: 20,
  notes: 'Liên hệ trước khi tới',
};
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="class-location">{JSON.stringify(location)}</output>;
}
function renderPage(path = '/customers') {
  const store = configureStore({
    reducer: {
      customers: customersReducer,
    },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <CustomersPage />
      </MemoryRouter>
    </Provider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  auth.roles = [1];
  mocks.getAll.mockResolvedValue({ data: [customer], total: 25 });
  mocks.create.mockResolvedValue(customer);
  mocks.update.mockResolvedValue(customer);
});

describe('Class list pilot', () => {
  it('offers the "Lớp của tôi" filter only to Sale and ignores a stale mine parameter for others', async () => {
    renderPage('/customers?mine=true');
    await screen.findByRole('link', { name: /Chi tiết lớp 12A1/ });
    expect(screen.queryByRole('button', { name: 'Lớp của tôi' })).not.toBeInTheDocument();
    expect(mocks.getAll).toHaveBeenLastCalledWith(expect.not.objectContaining({ mine: 'true' }));
  });

  it('lets Sale toggle "Lớp của tôi" and sends the mine filter', async () => {
    auth.roles = [7];
    renderPage('/customers');
    fireEvent.click(await screen.findByRole('button', { name: 'Lớp của tôi' }));
    await waitFor(() =>
      expect(mocks.getAll).toHaveBeenLastCalledWith(expect.objectContaining({ mine: 'true' })),
    );
  });

  it('restores list filters and passes them to the class detail Back link', async () => {
    renderPage('/customers?search=12A&page=2&limit=20');
    const detail = await screen.findByRole('link', {
      name: 'Chi tiết lớp 12A1, Trường THPT có tên dài',
    });
    expect(mocks.getAll).toHaveBeenLastCalledWith({
      page: 2,
      limit: 20,
      search: '12A',
    });
    expect(screen.getByRole('textbox', { name: 'Tìm kiếm lớp hoặc trường' })).toHaveValue('12A');
    fireEvent.click(detail);
    expect(screen.getByTestId('class-location')).toHaveTextContent(
      '"pathname":"/customers/class-1"',
    );
    expect(screen.getByTestId('class-location')).toHaveTextContent(
      '"classListReturnTo":"/customers?search=12A&page=2&limit=20"',
    );
  });
  it('searches on Enter, clears search and retains server pagination without a season filter', async () => {
    renderPage();
    await screen.findByRole('table', { name: 'Danh sách lớp học' });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Danh sách lớp học' }),
    ).toBeInTheDocument();
    const search = screen.getByRole('textbox', { name: 'Tìm kiếm lớp hoặc trường' });
    fireEvent.change(search, { target: { value: '12A' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    await waitFor(() =>
      expect(mocks.getAll).toHaveBeenLastCalledWith({
        page: 1,
        limit: 20,
        search: '12A',
      }),
    );
    await screen.findByRole('table');
    const pagination = screen.getAllByRole('navigation', { name: 'Phân trang' })[0];
    fireEvent.click(within(pagination).getByRole('button', { name: 'Trang sau' }));
    await waitFor(() =>
      expect(mocks.getAll).toHaveBeenLastCalledWith({
        page: 2,
        limit: 20,
        search: '12A',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xoá tìm kiếm' }));
    await waitFor(() => expect(mocks.getAll).toHaveBeenLastCalledWith({ page: 1, limit: 20 }));
    expect(search).toHaveFocus();
  });

  it('retains defaults, connects validation and does not submit an invalid form', async () => {
    renderPage();
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: '+ Thêm lớp' }));
    const dialog = screen.getByRole('dialog', { name: 'Thêm lớp mới' });
    expect(within(dialog).getByRole('spinbutton', { name: 'Sĩ số' })).toHaveValue(0);
    expect(within(dialog).queryByRole('combobox', { name: 'Mùa chụp' })).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Người liên hệ' }), {
      target: { value: 'Giữ giá trị này' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: 'Tên lớp' })).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
    expect(within(dialog).getByRole('textbox', { name: 'Tên lớp' })).toHaveAccessibleDescription(
      'Vui lòng nhập tên lớp',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Người liên hệ' })).toHaveValue(
      'Giữ giá trị này',
    );
    expect(mocks.create).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Huỷ' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps edit values and the update payload contract while showing a busy state', async () => {
    let finish!: (value: Customer) => void;
    mocks.update.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    renderPage();
    const table = await screen.findByRole('table');
    fireEvent.click(
      within(table).getByRole('button', { name: 'Sửa lớp 12A1, Trường THPT có tên dài' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Sửa lớp' });
    expect(within(dialog).getByRole('spinbutton', { name: 'Sĩ số' })).toHaveValue(40);
    fireEvent.change(within(dialog).getByLabelText('Ghi chú'), {
      target: { value: 'Ghi chú mới' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('class-1', { ...customer, notes: 'Ghi chú mới' }),
    );
    expect(within(dialog).getByRole('button', { name: 'Đang lưu…' })).toBeDisabled();
    finish(customer);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it('shows a retry after a failed read, then distinguishes an empty search', async () => {
    mocks.getAll.mockRejectedValueOnce(new Error('Network unavailable'));
    renderPage();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await screen.findByRole('table');
    mocks.getAll.mockResolvedValue({ data: [], total: 0 });
    fireEvent.change(screen.getByRole('textbox', { name: 'Tìm kiếm lớp hoặc trường' }), {
      target: { value: 'không-có' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() =>
      expect(screen.getAllByText('Không tìm thấy lớp').length).toBeGreaterThan(0),
    );
  });
});
