import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import usersReducer from '../store/slices/usersSlice';
import UsersPage from './UsersPage';

const mocks = vi.hoisted(() => ({
  getAll: vi.fn(),
  remove: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('../services/userService', () => ({ userService: mocks }));
vi.mock('react-toastify', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'me', username: 'admin', roles: [1] },
    updateUser: vi.fn(),
  }),
}));

const demoUser = {
  _id: 'user-2',
  username: 'khach.demo',
  name: 'Khách demo',
  roles: [6],
  isActive: true,
};

function renderPage() {
  const store = configureStore({ reducer: { users: usersReducer } });
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </Provider>,
  );
}

async function confirmDelete() {
  fireEvent.click(await screen.findByRole('button', { name: /Xoá/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xoá' }));
}

describe('UsersPage deletion', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getAll.mockResolvedValue([demoUser]);
  });

  it('shows the server reason when the account cannot be deleted', async () => {
    mocks.remove.mockRejectedValueOnce({
      response: { data: { message: 'Tài khoản đã có dữ liệu liên quan. Hãy vô hiệu hóa.' } },
    });
    renderPage();
    await confirmDelete();
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        'Tài khoản đã có dữ liệu liên quan. Hãy vô hiệu hóa.',
      ),
    );
  });

  it('falls back to a generic message when the server gives no reason', async () => {
    mocks.remove.mockRejectedValueOnce(new Error('network'));
    renderPage();
    await confirmDelete();
    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith('Xoá thất bại, vui lòng thử lại.'),
    );
  });
});

describe('UsersPage filters', () => {
  const people = [
    { _id: 'a', username: 'admin.one', roles: [1], isActive: true },
    { _id: 'b', username: 'sale.one', roles: [7], isActive: true },
    { _id: 'c', username: 'photo.locked', roles: [3], isActive: false },
    { _id: 'd', username: 'khach.one', roles: [6], isActive: true },
  ];
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getAll.mockResolvedValue(people);
  });

  it('filters by role and status and can clear the filters', async () => {
    renderPage();
    await screen.findByText('admin.one');
    expect(screen.getByRole('status')).toHaveTextContent('4 / 4 tài khoản');

    fireEvent.change(screen.getByLabelText('Lọc theo vai trò'), { target: { value: 'sale' } });
    expect(screen.getByText('sale.one')).toBeInTheDocument();
    expect(screen.queryByText('admin.one')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Lọc theo vai trò'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Lọc theo trạng thái'), { target: { value: 'locked' } });
    expect(screen.getByText('photo.locked')).toBeInTheDocument();
    expect(screen.queryByText('khach.one')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 / 4 tài khoản');

    fireEvent.change(screen.getByLabelText('Lọc theo vai trò'), { target: { value: 'admin' } });
    expect(screen.getByText('Không có tài khoản phù hợp bộ lọc')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Xoá bộ lọc' }));
    expect(screen.getAllByRole('row')).toHaveLength(5);
  });
});
