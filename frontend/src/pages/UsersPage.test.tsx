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
