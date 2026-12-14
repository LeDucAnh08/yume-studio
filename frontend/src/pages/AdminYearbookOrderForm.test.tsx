import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BookingWizardPage from './BookingWizardPage';
import SalePreparationBanner from '../components/SalePreparationBanner';
import { packageService } from '../services/packageService';
import { bookingService } from '../services/bookingService';
import {
  createBookingDraft,
  createStudentDraft,
  readBookingDraft,
  writeBookingDraft,
  BOOKING_DRAFT_KEY,
} from '../services/bookingDraft';
import {
  saleProposalService,
  getSalePreparation,
  startSalePreparation,
  type SaleProposal,
} from '../services/saleProposalService';
import type { User } from '../types';

const { auth } = vi.hoisted(() => ({
  auth: { user: { _id: 'admin', name: 'Quản trị', username: 'admin', roles: [0] } },
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../services/packageService', () => ({ packageService: { listPublic: vi.fn() } }));
vi.mock('../services/bookingService', () => ({ bookingService: { create: vi.fn() } }));
const proposal: SaleProposal = {
  _id: 'proposal-1',
  clientId: 'client-1',
  clientName: 'Đại diện lớp',
  serviceType: 'yearbook',
  status: 'draft',
  version: 2,
  revisions: [],
  orderPath: null,
  updatedAt: '2026-12-08',
};
const day = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
function readyDraft() {
  writeBookingDraft({
    ...createBookingDraft('admin'),
    packageId: 'pkg-1',
    className: '12A1',
    contactName: 'Đại diện lớp',
    phone: '0901234567',
    members: '2',
    location: 'Sân trường',
    startAt: day + 'T07:00',
    endAt: day + 'T13:00',
    students: [{ ...createStudentDraft(), name: 'Nguyễn An', height: '165', notes: 'Giữ ghi chú' }],
  });
}
function open() {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/sales/prepare/yearbook',
          state: { bookingOrdersReturnTo: '/workflow-bookings?view=pending&page=2' },
        },
      ]}
    >
      <SalePreparationBanner />
      <Routes>
        <Route path="/sales/prepare/yearbook" element={<BookingWizardPage staff />} />
        <Route path="/sales/order-proposals/:id" element={<p>Chi tiết yêu cầu đặt hộ</p>} />
        <Route path="/workflow-bookings" element={<p>Danh sách đơn chụp ảnh</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem('user', JSON.stringify(auth.user));
  startSalePreparation(auth.user as User, { _id: 'client-1', name: 'Đại diện lớp' }, 'yearbook');
  vi.mocked(bookingService.create).mockClear();
  vi.mocked(packageService.listPublic).mockResolvedValue([
    {
      _id: 'pkg-1',
      name: 'Gói lớp',
      pricePerMember: 200000,
      duration: 'half_day',
      depositPercent: 30,
      detailsVersion: 4,
    },
  ]);
  vi.spyOn(saleProposalService, 'create').mockResolvedValue(proposal);
});

describe('staff yearbook form', () => {
  it('discards the unsaved form on Back and starts empty for the same customer', async () => {
    readyDraft();
    open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    fireEvent.change(screen.getByRole('textbox', { name: 'Lớp / nhóm' }), {
      target: { value: '12A2' },
    });
    fireEvent.click(screen.getByRole('link', { name: 'Quay lại đơn chụp ảnh' }));
    expect(await screen.findByText('Danh sách đơn chụp ảnh')).toBeInTheDocument();
    expect(getSalePreparation()).toBeNull();
    expect(
      screen.queryByRole('complementary', { name: 'Đang soạn yêu cầu đặt hộ' }),
    ).not.toBeInTheDocument();
    expect(readBookingDraft()).toBeNull();
    startSalePreparation(auth.user as User, { _id: 'client-1', name: 'Đại diện lớp' }, 'yearbook');
    expect(readBookingDraft()).toBeNull();
  });
  it('requires the selected customer context when saving a staff form', async () => {
    readyDraft();
    open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    fireEvent.click(screen.getByRole('checkbox', { name: /Đã kiểm tra giá gói/ }));
    sessionStorage.removeItem('yume.sale-preparation.v1');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    expect(
      await screen.findByText('Phiên soạn yêu cầu đã thay đổi. Vui lòng quay lại chọn khách hàng.'),
    ).toBeInTheDocument();
    expect(saleProposalService.create).not.toHaveBeenCalled();
    expect(bookingService.create).not.toHaveBeenCalled();
  });
  it('shows one staff form with the selected customer and validates all sections on save', async () => {
    open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Tạo đơn chụp kỉ yếu');
    expect(screen.getByRole('textbox', { name: 'Họ tên người liên hệ' })).toHaveValue(
      'Đại diện lớp',
    );
    expect(screen.queryByRole('list', { name: 'Các bước gửi yêu cầu' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại đơn chụp ảnh' })).toHaveAttribute(
      'href',
      '/workflow-bookings?view=pending&page=2',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    expect(
      await screen.findByText('Vui lòng chọn một gói dịch vụ còn khả dụng.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Nhập tên lớp hoặc nhóm.')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng nhập số điện thoại.')).toBeInTheDocument();
    expect(saleProposalService.create).not.toHaveBeenCalled();
  });
  it('preserves drafts after a server error and saves the existing proposal payload with student notes', async () => {
    readyDraft();
    vi.mocked(saleProposalService.create)
      .mockRejectedValueOnce({ response: { data: { message: 'Gói vừa thay đổi, kiểm tra lại.' } } })
      .mockResolvedValueOnce(proposal);
    const page = open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    await waitFor(() =>
      expect(screen.getByLabelText(/^Ngày và giờ kết thúc/)).toHaveValue(day + 'T13:00'),
    );
    expect(screen.getByLabelText(/^Ngày và giờ kết thúc/)).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('checkbox', { name: /Đã kiểm tra giá gói/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    expect(await screen.findByText('Gói vừa thay đổi, kiểm tra lại.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Lớp / nhóm' })).toHaveValue('12A1');
    expect(readBookingDraft()?.students[0].notes).toBe('Giữ ghi chú');
    page.unmount();
    open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    expect(screen.getByRole('textbox', { name: 'Lớp / nhóm' })).toHaveValue('12A1');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    expect(await screen.findByText('Chi tiết yêu cầu đặt hộ')).toBeInTheDocument();
    expect(saleProposalService.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        clientId: 'client-1',
        serviceType: 'yearbook',
        payload: expect.objectContaining({
          className: '12A1',
          members: 2,
          packageAgreement: expect.objectContaining({
            accepted: true,
            detailsVersion: 4,
            pricePerMember: 200000,
          }),
          students: [
            expect.objectContaining({ name: 'Nguyễn An', height: 165, notes: 'Giữ ghi chú' }),
          ],
        }),
      }),
    );
    expect(bookingService.create).not.toHaveBeenCalled();
  });
  it('restores a proposal editor snapshot and saves using its expected version', async () => {
    readyDraft();
    const savedDraft = readBookingDraft()!;
    startSalePreparation(auth.user as User, { _id: 'client-1', name: 'Đại diện lớp' }, 'yearbook', {
      ...proposal,
      editorState: { [BOOKING_DRAFT_KEY]: savedDraft },
    });
    const save = vi.spyOn(saleProposalService, 'action').mockResolvedValue(proposal);
    open();
    await screen.findByRole('option', { name: /Gói lớp/ });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Chỉnh sửa yêu cầu chụp kỉ yếu',
    );
    fireEvent.click(screen.getByRole('checkbox', { name: /Đã kiểm tra giá gói/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu yêu cầu' }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith(
        'proposal-1',
        'save',
        expect.objectContaining({ expectedVersion: 2 }),
      ),
    );
    expect(saleProposalService.create).not.toHaveBeenCalled();
  });
});
