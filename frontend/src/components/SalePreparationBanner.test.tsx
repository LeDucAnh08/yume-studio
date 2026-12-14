import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SalePreparationBanner from './SalePreparationBanner';
import { getSalePreparation, startSalePreparation } from '../services/saleProposalService';
import type { User } from '../types';

const sale: User = { _id: 'sale-1', username: 'sale', roles: [7], isActive: true };
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: sale }) }));
const keys = ['yume.booking-draft.v4', 'yume-concept-draft-v1', 'yume.rental-draft.v1'];
function CurrentPath() {
  return <p>{useLocation().pathname}</p>;
}
function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SalePreparationBanner />
      <CurrentPath />
      <Link to="/workflow-bookings">Danh sách đơn</Link>
      <Link to="/concept-booking/packages/1/book/photographer">Chọn thợ</Link>
      <Link to="/costumes">Chọn trang phục</Link>
    </MemoryRouter>,
  );
  keys.forEach((key) => sessionStorage.setItem(key, '{"note":"Chưa lưu"}'));
}
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem('user', JSON.stringify(sale));
});
describe('assisted preparation lifetime', () => {
  it.each([
    ['yearbook', '/sales/prepare/yearbook'],
    ['concept', '/concept-booking'],
    ['rental', '/rental/start'],
  ] as const)(
    'discards %s inputs when leaving through another navigation link',
    (service, path) => {
      startSalePreparation(sale, { _id: 'client-1', name: 'An' }, service);
      open(path);
      fireEvent.click(screen.getByRole('link', { name: 'Danh sách đơn' }));
      expect(getSalePreparation()).toBeNull();
      keys.forEach((key) => expect(sessionStorage.getItem(key)).toBeNull());
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    },
  );
  it.each([
    ['concept', '/concept-booking/packages/1/book/date', 'Chọn thợ'],
    ['rental', '/rental/start', 'Chọn trang phục'],
  ] as const)(
    'keeps %s inputs during steps and tab focus, then discards them on explicit exit',
    (service, path, next) => {
      startSalePreparation(sale, { _id: 'client-1', name: 'An' }, service);
      open(path);
      fireEvent.click(screen.getByRole('link', { name: next }));
      fireEvent(window, new Event('blur'));
      fireEvent(document, new Event('visibilitychange'));
      fireEvent(window, new Event('focus'));
      expect(getSalePreparation()?.serviceType).toBe(service);
      keys.forEach((key) => expect(sessionStorage.getItem(key)).not.toBeNull());
      fireEvent.click(screen.getByRole('button', { name: 'Thoát soạn yêu cầu' }));
      expect(getSalePreparation()).toBeNull();
      keys.forEach((key) => expect(sessionStorage.getItem(key)).toBeNull());
    },
  );
  it('discards the active preparation when the document closes or reloads', () => {
    startSalePreparation(sale, { _id: 'client-1' }, 'yearbook');
    open('/sales/prepare/yearbook');
    fireEvent(window, new Event('pagehide'));
    expect(getSalePreparation()).toBeNull();
    keys.forEach((key) => expect(sessionStorage.getItem(key)).toBeNull());
    fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }));
    expect(screen.getByText('/workflow-bookings')).toBeInTheDocument();
  });
});
