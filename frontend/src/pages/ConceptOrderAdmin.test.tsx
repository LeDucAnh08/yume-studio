import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ConceptOrderPage from './ConceptOrderPage';
import { conceptService, type ConceptOrder } from '../services/conceptService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'admin', roles: [1] } }),
}));
vi.mock('../services/conceptService', async (original) => ({
  ...(await original<typeof import('../services/conceptService')>()),
  conceptService: {
    order: vi.fn(),
    command: vi.fn(),
    availability: vi.fn(),
    album: vi.fn(),
    staff: vi.fn(),
  },
}));
const fixture = (): ConceptOrder =>
  ({
    _id: 'concept-order-abc123',
    package: 'pkg',
    version: 3,
    isOwner: false,
    canManage: true,
    canEdit: true,
    canAccount: true,
    status: 'confirmed',
    photographer: 'photo',
    photographerName: 'Lê Minh Khoa',
    snapshot: {
      name: 'Chân dung Tự nhiên',
      conceptName: 'Chân dung cá nhân',
      price: 900000,
      deposit: 270000,
      durationMinutes: 60,
    },
    startAt: '2026-12-14T07:00:00Z',
    endAt: '2026-12-14T08:00:00Z',
    originalStartAt: '2026-12-14T07:00:00Z',
    contactName: 'Mai Anh',
    phone: '0912345678',
    people: 1,
    wardrobe: 'pending',
    brief: '',
    references: [],
    costumes: [],
    netReceived: 270000,
    refundDue: 0,
    paymentRequests: [],
    payments: [{ kind: 'deposit', amount: 270000, at: '2026-11-12T07:00:00Z' }],
    events: [{ action: 'payment', message: 'Đã nhận đủ cọc.', at: '2026-11-12T07:00:00Z' }],
  }) as unknown as ConceptOrder;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(conceptService.order).mockResolvedValue(fixture());
  vi.mocked(conceptService.staff).mockResolvedValue([]);
  vi.mocked(conceptService.album).mockRejectedValue({ response: { status: 404 } });
});

describe('admin concept order detail', () => {
  it('uses the yearbook-style progress, tabs and overview', async () => {
    render(
      <MemoryRouter initialEntries={['/concept-orders/concept-order-abc123']}>
        <Routes>
          <Route path="/concept-orders/:id" element={<ConceptOrderPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Chân dung cá nhân · Chân dung Tự nhiên/,
      }),
    ).toBeInTheDocument();
    const steps = screen.getByRole('list', { name: 'Tiến độ đơn' });
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent('Đã xác nhận');
    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'Tổng quan',
      'Lịch & điều phối',
      'Thanh toán',
      'Bàn giao',
      'Lịch sử',
    ]);
    expect(screen.getByText('Lê Minh Khoa')).toBeInTheDocument();
    expect(screen.getByText('Phân công hậu kỳ', { selector: 'h2' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Điều phối/ }));
    expect(
      within(screen.getByRole('tabpanel', { name: 'Lịch & điều phối' })).getByRole('button', {
        name: 'Phân công hậu kỳ',
      }),
    ).toBeInTheDocument();
  });
});
