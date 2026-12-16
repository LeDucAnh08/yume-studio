import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import UsersPage from './UsersPage';
import usersReducer from '../store/slices/usersSlice';
import { accountRequestService } from '../services/accountRequestService';

beforeAll(() =>
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  ),
);
afterAll(() => vi.unstubAllGlobals());

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'admin', roles: [1] }, updateUser: vi.fn() }),
}));
vi.mock('../services/userService', () => ({
  userService: { getAll: async () => [], create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));
vi.mock('../services/accountRequestService', () => ({
  accountRequestService: { getAll: vi.fn(async () => []), submit: vi.fn(), review: vi.fn() },
}));

describe('Retired staff roles', () => {
  it('lets admin create staff directly without fetching account requests', () => {
    const store = configureStore({ reducer: { users: usersReducer } });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <UsersPage />
        </MemoryRouter>
      </Provider>,
    );
    expect(screen.getByRole('button', { name: 'Thêm người dùng' })).toBeInTheDocument();
    expect(accountRequestService.getAll).not.toHaveBeenCalled();
    expect(screen.queryByText('Yêu cầu cấp tài khoản')).not.toBeInTheDocument();
  });

  it('requires explicit role selection, offers the new Sale and excludes retired accountant/CTV roles', async () => {
    const store = configureStore({ reducer: { users: usersReducer } });
    render(
      <Provider store={store}>
        <MemoryRouter>
          <UsersPage />
        </MemoryRouter>
      </Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Thêm người dùng' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('radio', { name: /^Sale$/ })).toBeInTheDocument();
    expect(within(dialog).queryByText('Kế toán')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Cộng tác viên/)).not.toBeInTheDocument();
    const choices = within(dialog).getAllByRole('radio');
    expect(choices).toHaveLength(4);
    choices.forEach((choice) => expect(choice).not.toBeChecked());
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Thợ chụp ảnh' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: /^Admin$/ }));
    expect(within(dialog).getByRole('radio', { name: /^Admin$/ })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Thợ chụp ảnh' })).not.toBeChecked();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    expect(within(dialog).queryByText('Superadmin')).not.toBeInTheDocument();
    for (const label of ['Admin', 'Thợ chụp ảnh', 'Khách hàng', 'Sale'])
      expect(within(dialog).getByText(label)).toBeInTheDocument();
  });
});
