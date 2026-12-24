import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import StaffRentalPreparePage from './StaffRentalPreparePage';
import { costumeService } from '../services/costumeService';
import { rentalService } from '../services/rentalService';
import {
  getSalePreparation,
  saleProposalService,
  startSalePreparation,
} from '../services/saleProposalService';
import type { RentalCatalogItem, User } from '../types';

const staffUser: User = {
  _id: 'sale-1',
  username: 'sale.an',
  name: 'Sale An',
  roles: [7],
  isActive: true,
};

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: staffUser }),
}));

vi.mock('../services/costumeService', () => ({
  costumeService: {
    getPublicCatalog: vi.fn(),
  },
}));

vi.mock('../services/rentalService', async () => {
  const actual = await vi.importActual<typeof import('../services/rentalService')>(
    '../services/rentalService',
  );
  return {
    ...actual,
    rentalService: {
      ...actual.rentalService,
      policy: vi.fn(),
    },
  };
});

const catalogItems: RentalCatalogItem[] = [
  {
    _id: 'costume-1',
    name: 'Áo dài trắng cổ điển',
    itemKind: 'clothing',
    category: 'Áo dài',
    gender: 'female',
    rentalPrice: 120000,
    rentalDailyPrice: 120000,
    sizes: ['S', 'M'],
    availableBySize: { S: 3, M: 2 },
  },
  {
    _id: 'costume-2',
    name: 'Mấn đội đầu',
    itemKind: 'accessory',
    category: 'Áo dài',
    gender: 'unisex',
    rentalPrice: 30000,
    rentalDailyPrice: 30000,
    sizes: ['Freesize'],
    availableBySize: { Freesize: 5 },
  },
];

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/sales/prepare/rental']}>
      <Routes>
        <Route path="/sales/prepare/rental" element={<StaffRentalPreparePage />} />
        <Route path="/sales/order-proposals/:id" element={<p>Chi tiết yêu cầu đặt hộ</p>} />
        <Route path="/rental-orders" element={<p>Danh sách đơn thuê</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('StaffRentalPreparePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    localStorage.setItem('user', JSON.stringify(staffUser));

    vi.mocked(rentalService.policy).mockResolvedValue({
      depositPercent: 30,
      version: 'v1',
      holdMinutes: 30,
      maxPending: 3,
      leadHours: 24,
      turnaroundDays: 1,
      openHour: 9,
      closeHour: 19,
      closedWeekdays: [],
      terms: ['Thanh toán cọc 30% để giữ đồ'],
    });

    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue(catalogItems);
  });

  it('keeps size filter disabled until a category is chosen, groups lines by product, and submits a rental proposal', async () => {
    const createSpy = vi.spyOn(saleProposalService, 'create').mockResolvedValue({
      _id: 'prop-rental-1',
      serviceType: 'rental',
      clientId: 'client-1',
      clientName: 'Nguyễn Minh',
      version: 1,
      status: 'draft',
      orderPath: null,
      updatedAt: '2026-12-24T00:00:00Z',
      revisions: [],
    });

    const route = startSalePreparation(
      staffUser,
      { _id: 'client-1', name: 'Nguyễn Minh' },
      'rental',
    );
    expect(route).toBe('/sales/prepare/rental');

    renderPage();

    // Enter valid rental period (2 days)
    fireEvent.change(screen.getByLabelText(/Ngày nhận đồ/i), {
      target: { value: '2099-10-10' },
    });
    fireEvent.change(screen.getByLabelText(/Ngày trả đồ/i), {
      target: { value: '2099-10-11' },
    });

    // Wait for catalog to load
    await waitFor(() => {
      expect(screen.getByText('Áo dài trắng cổ điển')).toBeInTheDocument();
    });

    // Size filter is disabled until a category is selected
    const sizeFilter = screen.getByLabelText('Lọc theo kích cỡ');
    expect(sizeFilter).toBeDisabled();

    // Clothing & accessory categories with same name ("Áo dài") are listed separately
    const categoryFilter = screen.getByLabelText('Danh mục');
    fireEvent.change(categoryFilter, { target: { value: 'clothing::áo dài' } });
    expect(sizeFilter).not.toBeDisabled();
    expect(screen.queryByText('Mấn đội đầu')).not.toBeInTheDocument();
    expect(screen.getByText('Áo dài trắng cổ điển')).toBeInTheDocument();

    // Add costume from inline catalog
    fireEvent.click(screen.getByRole('button', { name: /Thêm/i }));
    expect(screen.getByRole('button', { name: /Đã chọn/i })).toBeDisabled();

    // Select first size S, qty 2, then click "Thêm size và số lượng" for size M, qty 1
    const firstSizeSelect = screen.getByLabelText(/^Kích cỡ/i);
    fireEvent.change(firstSizeSelect, { target: { value: 'S' } });
    fireEvent.change(screen.getByLabelText(/SL \(còn 3\)/i), { target: { value: '2' } });

    fireEvent.click(screen.getByRole('button', { name: /Thêm size và số lượng/i }));
    const sizeSelects = screen.getAllByLabelText(/^Kích cỡ/i);
    expect(sizeSelects).toHaveLength(2);
    fireEvent.change(sizeSelects[1], { target: { value: 'M' } });

    // Fill phone & accept terms
    fireEvent.change(screen.getByLabelText(/Số điện thoại/i), {
      target: { value: '0912345678' },
    });
    fireEvent.click(
      screen.getByLabelText(/Xác nhận khách hàng đồng ý điều khoản thuê trang phục/i),
    );

    // Submit proposal
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu thuê' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'client-1',
        serviceType: 'rental',
        payload: {
          termsAccepted: true,
          policyVersion: 'v1',
          contactName: 'Nguyễn Minh',
          phone: '0912345678',
          note: '',
          receiveDate: '2099-10-10',
          returnDate: '2099-10-11',
          lines: [
            { costumeId: 'costume-1', size: 'S', quantity: 2 },
            { costumeId: 'costume-1', size: 'M', quantity: 1 },
          ],
        },
      }),
    );

    await waitFor(() => {
      expect(screen.getByText('Chi tiết yêu cầu đặt hộ')).toBeInTheDocument();
    });
    expect(getSalePreparation()).toBeNull();
  });

  it('discards unsaved inputs on exit without persisting a rental draft', async () => {
    startSalePreparation(staffUser, { _id: 'client-1', name: 'Nguyễn Minh' }, 'rental');
    renderPage();

    fireEvent.change(screen.getByLabelText(/Ghi chú/i), {
      target: { value: 'Ghi chú chưa lưu' },
    });
    expect(sessionStorage.getItem('yume.rental-draft.v1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Hủy và thoát' }));
    await waitFor(() => {
      expect(screen.getByText('Danh sách đơn thuê')).toBeInTheDocument();
    });
    expect(getSalePreparation()).toBeNull();
  });
});
