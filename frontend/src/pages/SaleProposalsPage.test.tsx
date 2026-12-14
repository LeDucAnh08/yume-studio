import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SaleProposalsPage from './SaleProposalsPage';
import { saleProposalService, type SaleProposal } from '../services/saleProposalService';
const auth = vi.hoisted(() => ({
  user: { _id: 'client-1', roles: [6], isActive: true, username: 'client' },
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }));
const fixture: SaleProposal = {
  _id: '1',
  clientId: 'client-1',
  clientName: 'Khách thử',
  serviceType: 'yearbook',
  version: 2,
  status: 'sent',
  updatedAt: '2099-01-01',
  orderPath: null,
  revisions: [
    {
      version: 2,
      sentAt: '2099-01-01',
      sentBy: 'Sale Lan',
      payload: {
        students: [
          {
            name: 'Nguyễn An',
            phone: '0901234567',
            height: 165,
            weight: 50,
            pantsSize: 'M',
            shirtSize: 'L',
          },
        ],
      },
      summary: {
        name: 'Gói kỉ yếu',
        total: 100000,
        deposit: 30000,
        contactName: 'Khách thử',
        terms: ['Đặt cọc 30% sau khi studio duyệt.'],
      },
    },
  ],
};
function ProposalListDestination() {
  return <p>Danh sách yêu cầu quản trị {useLocation().search}</p>;
}
function open() {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/account/order-proposals/1',
          state: { proposalOrdersReturnTo: '/workflow-bookings?tab=proposals&page=3' },
        },
      ]}
    >
      <Routes>
        <Route path="/account/order-proposals/:id" element={<SaleProposalsPage />} />
        <Route path="/account/bookings/:id" element={<p>Đơn chính thức</p>} />
        <Route path="/workflow-bookings/:id" element={<p>Đơn chính thức quản trị</p>} />
        <Route path="/workflow-bookings" element={<ProposalListDestination />} />
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  auth.user = { _id: 'client-1', roles: [6], isActive: true, username: 'client' };
  vi.spyOn(saleProposalService, 'get').mockResolvedValue(structuredClone(fixture));
  vi.spyOn(saleProposalService, 'remove').mockResolvedValue({} as never);
  vi.spyOn(saleProposalService, 'action').mockResolvedValue({
    ...fixture,
    status: 'confirmed',
    orderPath: '/account/bookings/99',
  });
});
describe('Sale proposals', () => {
  it('shows the immutable summary and only confirms with explicit consent and the displayed revision', async () => {
    open();
    await screen.findAllByText('Nguyễn An');
    expect(screen.queryByRole('button', { name: 'Gửi khách xác nhận' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Xóa yêu cầu' })).not.toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Xác nhận và đặt dịch vụ' });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }));
    fireEvent.click(submit);
    await waitFor(() =>
      expect(saleProposalService.action).toHaveBeenCalledWith('1', 'confirm', {
        expectedVersion: 2,
        accepted: true,
        note: '',
      }),
    );
    expect(await screen.findByText('Đơn chính thức')).toBeInTheDocument();
  });
  it('keeps the displayed information and consent when the server rejects a changed revision', async () => {
    vi.mocked(saleProposalService.action).mockRejectedValue({
      response: { data: { message: 'Yêu cầu đã thay đổi. Tải lại phiên bản mới.' } },
    });
    open();
    await screen.findAllByText('Nguyễn An');
    fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận và đặt dịch vụ' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Yêu cầu đã thay đổi');
    expect(screen.getAllByText('Nguyễn An')).toHaveLength(2);
  });
  it.each([0, 1, 7])(
    'lets operator role %i create the official order from its reviewed draft',
    async (role) => {
      auth.user = { _id: 'operator-1', roles: [role], isActive: true, username: 'operator' };
      vi.mocked(saleProposalService.get).mockResolvedValue({
        ...fixture,
        status: 'draft',
        revisions: [],
        payload: fixture.revisions[0].payload,
        previewSummary: fixture.revisions[0].summary,
        previewFingerprint: 'reviewed-summary',
      });
      open();
      const submit = await screen.findByRole('button', { name: 'Tạo đơn chính thức' });
      expect(
        screen.queryByRole('button', { name: 'Xác nhận và đặt dịch vụ' }),
      ).not.toBeInTheDocument();
      expect(submit).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Gửi khách xác nhận' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }));
      fireEvent.click(submit);
      await waitFor(() =>
        expect(saleProposalService.action).toHaveBeenCalledWith('1', 'complete', {
          expectedVersion: 2,
          accepted: true,
          note: '',
          summaryFingerprint: 'reviewed-summary',
        }),
      );
      expect(await screen.findByText('Đơn chính thức quản trị')).toBeInTheDocument();
    },
  );
  it('requires a fresh review after operator completion is rejected', async () => {
    auth.user = { _id: 'sale-1', roles: [7], isActive: true, username: 'sale' };
    vi.mocked(saleProposalService.get).mockResolvedValue({
      ...fixture,
      status: 'draft',
      revisions: [],
      payload: fixture.revisions[0].payload,
      previewSummary: fixture.revisions[0].summary,
      previewFingerprint: 'old-summary',
    });
    vi.mocked(saleProposalService.action).mockRejectedValue({
      response: { data: { message: 'Giá đã thay đổi. Tải lại yêu cầu.' } },
    });
    open();
    const submit = await screen.findByRole('button', { name: 'Tạo đơn chính thức' });
    fireEvent.click(screen.getByRole('checkbox', { name: /Tôi đã kiểm tra/ }));
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('Giá đã thay đổi');
    expect(submit).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tải lại yêu cầu' })).toBeInTheDocument();
  });
  it.each([
    [0, 'draft'],
    [1, 'sent'],
    [7, 'declined'],
    [7, 'withdrawn'],
  ])(
    'lets role %i delete a %s request after confirmation and return to the same list',
    async (role, status) => {
      auth.user = {
        _id: 'operator-1',
        roles: [Number(role)],
        isActive: true,
        username: 'operator',
      };
      vi.mocked(saleProposalService.get).mockResolvedValue({ ...fixture, status: String(status) });
      open();
      fireEvent.click(await screen.findByRole('button', { name: 'Xóa yêu cầu' }));
      expect(screen.getByRole('dialog')).toHaveTextContent('Khách thử');
      expect(saleProposalService.remove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Giữ lại' }));
      expect(saleProposalService.remove).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Xóa yêu cầu' }));
      fireEvent.click(screen.getByRole('button', { name: 'Xóa vĩnh viễn' }));
      expect(
        await screen.findByText('Danh sách yêu cầu quản trị ?tab=proposals&page=3'),
      ).toBeInTheDocument();
      expect(saleProposalService.remove).toHaveBeenCalledTimes(1);
      expect(saleProposalService.remove).toHaveBeenCalledWith('1', 2);
    },
  );
  it('keeps a changed request visible when deletion is rejected and offers a reload', async () => {
    auth.user = { _id: 'sale-1', roles: [7], isActive: true, username: 'sale' };
    vi.mocked(saleProposalService.remove).mockRejectedValue({
      response: { data: { message: 'Yêu cầu đã thay đổi. Vui lòng tải lại phiên bản mới.' } },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa yêu cầu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa vĩnh viễn' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Yêu cầu đã thay đổi');
    expect(screen.getByRole('button', { name: 'Xóa yêu cầu' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại yêu cầu' }));
    await waitFor(() => expect(saleProposalService.get).toHaveBeenCalledTimes(2));
  });
  it('preserves confirmed requests and their order link', async () => {
    auth.user = { _id: 'sale-1', roles: [7], isActive: true, username: 'sale' };
    vi.mocked(saleProposalService.get).mockResolvedValue({
      ...fixture,
      status: 'confirmed',
      orderPath: '/account/bookings/99',
    });
    open();
    expect(await screen.findByRole('link', { name: /Mở đơn chính thức/ })).toHaveAttribute(
      'href',
      '/workflow-bookings/99',
    );
    expect(screen.queryByRole('button', { name: 'Xóa yêu cầu' })).not.toBeInTheDocument();
  });
});
