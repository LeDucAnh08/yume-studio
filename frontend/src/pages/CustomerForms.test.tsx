import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomerAppearanceContext } from '@/components/customer/CustomerAppearance';
import PublicMemberIntakePage from './PublicMemberIntakePage';
import StudentFormPage from './StudentFormPage';
import FeedbackFormPage from './FeedbackFormPage';
import ProfilePage from './ProfilePage';

const mocks = vi.hoisted(() => ({
  intake: vi.fn(),
  submitMember: vi.fn(),
  requestId: vi.fn(),
  schedule: vi.fn(),
  submitStudent: vi.fn(),
  feedbackGet: vi.fn(),
  feedbackPost: vi.fn(),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  requestEmail: vi.fn(),
  emailVerification: false,
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  auth: {
    user: { username: 'customer.test', name: 'Khách thử', roles: [6] } as {
      username: string;
      name: string;
      roles: number[];
      email?: string;
      emailVerifiedAt?: string | null;
    },
    updateUser: vi.fn(),
  },
}));

vi.mock('../services/bookingWorkflowService', () => ({
  bookingWorkflowService: {
    getPublicMemberIntake: mocks.intake,
    submitPublicMember: mocks.submitMember,
  },
  createWorkflowRequestId: mocks.requestId,
}));
vi.mock('../services/scheduleService', () => ({
  scheduleService: { getPublicByCustomer: mocks.schedule },
}));
vi.mock('../services/studentService', () => ({
  studentService: { createPublic: mocks.submitStudent },
}));
vi.mock('../services/authService', () => ({
  authService: { updateProfile: mocks.updateProfile, changePassword: mocks.changePassword },
}));
vi.mock('../services/emailService', () => ({
  emailService: { request: mocks.requestEmail },
  emailError: () => 'Chưa thể gửi email. Vui lòng thử lại.',
}));
vi.mock('../config/features', () => ({
  conceptBookingEnabled: true,
  clientPortalEnabled: true,
  get customerEmailVerificationEnabled() {
    return mocks.emailVerification;
  },
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }));
vi.mock('react-toastify', () => ({ toast: mocks.toast }));
vi.mock('../services/feedbackService', () => ({
  feedbackService: { uploadImage: vi.fn() },
}));
vi.mock('axios', () => ({
  default: { create: () => ({ get: mocks.feedbackGet, post: mocks.feedbackPost }) },
}));

function renderPage(page: ReactNode, path: string, route: string, customer = true) {
  return render(
    <CustomerAppearanceContext.Provider value={customer}>
      <div className={customer ? 'customer-ui customer-tokens' : undefined}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={route} element={page} />
          </Routes>
        </MemoryRouter>
      </div>
    </CustomerAppearanceContext.Provider>,
  );
}

describe('Customer form presentation keeps submission contracts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    mocks.auth.user = { username: 'customer.test', name: 'Khách thử', roles: [6] };
    let requestSequence = 0;
    mocks.requestId.mockImplementation(() => 'request-' + ++requestSequence);
    mocks.intake.mockResolvedValue({
      bookingTitle: 'Lớp 12A',
      packageName: 'Gói kỷ yếu',
      allowedCostumes: [{ costumeId: 'costume-1', name: 'Áo dài', sizes: ['S', 'M'] }],
    });
    mocks.submitMember.mockResolvedValue(undefined);
    mocks.schedule.mockResolvedValue({
      customer: { className: 'Lớp 12A', school: 'Trường thử' },
      shootDate: '2026-10-10T08:00:00.000Z',
      package: { name: 'Gói kỷ yếu' },
      costumes: [
        { _id: 'costume-male', name: 'Áo nam', gender: 'male' },
        { _id: 'costume-female', name: 'Áo nữ', gender: 'female' },
        { _id: 'costume-unisex', name: 'Áo chung', gender: 'unisex' },
      ],
    });
    mocks.submitStudent.mockResolvedValue(undefined);
    mocks.feedbackGet.mockResolvedValue({
      data: { data: { _id: 'class-1', className: 'Lớp 12A' } },
    });
    mocks.feedbackPost.mockResolvedValue(undefined);
    mocks.updateProfile.mockResolvedValue({ name: 'Tên mới' });
    mocks.changePassword.mockResolvedValue(undefined);
  });

  it('keeps intake validation, retry request ID and add-another reset', async () => {
    mocks.submitMember.mockRejectedValueOnce(new Error('Connection failed'));
    renderPage(<PublicMemberIntakePage />, '/member-intake/private-token', '/member-intake/:token');
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    expect(mocks.intake).toHaveBeenCalledWith('private-token');
    const name = screen.getByLabelText(/^Họ tên/);
    fireEvent.change(name, { target: { value: ' Lan ' } });
    fireEvent.change(screen.getByLabelText(/Chiều cao/), { target: { value: '64' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi thông tin của tôi' }));
    expect(await screen.findByText('Chiều cao cần từ 80 đến 230 cm.')).toBeInTheDocument();
    expect(mocks.submitMember).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Chiều cao/), { target: { value: '165' } });
    fireEvent.change(screen.getByLabelText(/Cân nặng/), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Áo dài'), { target: { value: 'M' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi thông tin của tôi' }));
    await screen.findByText(
      'Không thể tải hoặc gửi thông tin. Vui lòng kiểm tra kết nối rồi thử lại.',
    );
    const firstSubmission = mocks.submitMember.mock.calls[0];
    expect(firstSubmission).toEqual([
      'private-token',
      {
        name: 'Lan',
        height: 165,
        weight: 55,
        costumeSizes: [{ costumeId: 'costume-1', size: 'M' }],
        requestId: 'request-2',
      },
    ]);
    expect(sessionStorage.length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Gửi thông tin của tôi' }));
    await screen.findByRole('heading', { name: 'Đã gửi thông tin' });
    expect(mocks.submitMember.mock.calls[1]).toEqual(firstSubmission);
    expect(sessionStorage.length).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Khai báo thành viên khác' }));
    expect(screen.getByLabelText(/^Họ tên/)).toHaveValue('');
    expect(screen.getByLabelText('Áo dài')).toHaveValue('');
  });

  it('keeps student gender/costume selections and the public payload', async () => {
    renderPage(<StudentFormPage />, '/form/class-1?access=access-1', '/form/:customer');
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    expect(mocks.schedule).toHaveBeenCalledWith('class-1', 'access-1');
    expect(screen.getByRole('checkbox', { name: 'Áo nam' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Nữ' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Áo nữ' })).toBeChecked());
    expect(screen.queryByRole('checkbox', { name: 'Áo nam' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Áo chung' }));
    fireEvent.change(screen.getByLabelText(/Họ và tên/), { target: { value: 'Lan' } });
    fireEvent.change(screen.getByLabelText(/Chiều cao/), { target: { value: '165' } });
    fireEvent.change(screen.getByLabelText(/Cân nặng/), { target: { value: '55' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: 'Ghi chú thử' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi thông tin' }));
    await screen.findByRole('heading', { name: 'Đã ghi nhận!' });
    expect(mocks.submitStudent).toHaveBeenCalledWith({
      customer: 'class-1',
      access: 'access-1',
      name: 'Lan',
      gender: 'female',
      height: 165,
      weight: 55,
      notes: 'Ghi chú thử',
      costumes: ['costume-female'],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Nhập thêm học sinh khác' }));
    expect(screen.getByLabelText(/Họ và tên/)).toHaveValue('');
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Nam' })).toBeChecked());
  });

  it('submits feedback once through the form and disables pending duplicate clicks', async () => {
    let resolvePost: (() => void) | undefined;
    mocks.feedbackPost.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolvePost = resolve;
        }),
    );
    renderPage(<FeedbackFormPage />, '/feedback/class-1?access=access-1', '/feedback/:customer');
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    const submit = screen.getByRole('button', { name: 'Gửi phản hồi' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByText('Vui lòng chọn từ 1 đến 5 sao cho ekip.')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng chọn từ 1 đến 5 sao cho album.')).toBeInTheDocument();
    expect(
      within(screen.getByRole('radiogroup', { name: 'Đánh giá ekip chụp ảnh' })).getByRole(
        'radio',
        { name: '1 sao' },
      ),
    ).toHaveFocus();
    expect(mocks.feedbackPost).not.toHaveBeenCalled();
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Đánh giá ekip chụp ảnh' })).getByRole(
        'radio',
        { name: '4 sao' },
      ),
    );
    fireEvent.click(
      within(screen.getByRole('radiogroup', { name: 'Đánh giá album ảnh' })).getByRole('radio', {
        name: '5 sao',
      }),
    );
    fireEvent.change(screen.getByLabelText(/Nhận xét về ekip/), {
      target: { value: ' Ekip tốt ' },
    });
    fireEvent.change(screen.getByLabelText(/Nhận xét về album/), {
      target: { value: ' Album đẹp ' },
    });
    await waitFor(() => expect(submit).toBeEnabled());
    expect(submit).toHaveAttribute('form', 'customer-feedback-form');
    fireEvent.click(submit);
    const pending = await screen.findByRole('button', { name: 'Đang gửi…' });
    expect(pending).toBeDisabled();
    fireEvent.click(pending);
    expect(mocks.feedbackPost).toHaveBeenCalledTimes(1);
    expect(mocks.feedbackPost).toHaveBeenCalledWith('/public/feedback', {
      customer: 'class-1',
      access: 'access-1',
      phone: undefined,
      crewFeedback: { rating: 4, description: 'Ekip tốt' },
      albumFeedback: { rating: 5, description: 'Album đẹp' },
      content: undefined,
      suggestion: undefined,
      comment: undefined,
      imageUrl: undefined,
      rating: undefined,
      targetName: undefined,
      targetType: 'studio',
    });
    await act(async () => resolvePost?.());
    await screen.findByRole('heading', { name: 'Cảm ơn bạn rất nhiều!' });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi phản hồi khác' }));
    expect(screen.getByRole('button', { name: 'Gửi phản hồi' })).toBeEnabled();
    expect(screen.getByLabelText(/Nhận xét về ekip/)).toHaveValue('');
  });

  it('keeps customer profile update and password validation', async () => {
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    expect(screen.queryByText('Liên kết Telegram')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tên đăng nhập')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Họ tên hiển thị'), { target: { value: 'Tên mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledWith({ name: 'Tên mới' }));
    expect(mocks.auth.updateUser).toHaveBeenCalledWith({ name: 'Tên mới' });
    expect(mocks.requestEmail).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
      target: { value: 'old-password' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: 'new-password' } });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'different-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    await screen.findByText('Mật khẩu không khớp');
    expect(mocks.changePassword).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Xác nhận mật khẩu mới')).toHaveAttribute('aria-invalid', 'true');
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'new-password' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    await waitFor(() =>
      expect(mocks.changePassword).toHaveBeenCalledWith('old-password', 'new-password'),
    );
    expect(mocks.toast.success).toHaveBeenCalledWith('Đổi mật khẩu thành công');
  });
  it('hides customer email verification on ProfilePage when disabled', () => {
    mocks.emailVerification = false;
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    expect(screen.getByLabelText('Họ tên hiển thị')).toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Email chưa được xác minh|Email đã được xác minh/),
    ).not.toBeInTheDocument();
  });
  it('saves only the name on submit and sends verification from the dedicated button', async () => {
    mocks.emailVerification = true;
    mocks.requestEmail.mockResolvedValue({ email: 'customer@example.test', emailVerifiedAt: null });
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    fireEvent.change(screen.getByLabelText('Họ tên hiển thị'), { target: { value: 'Tên mới' } });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'customer@example.test' },
    });
    expect(screen.getByLabelText('Email').className).toBe(
      screen.getByLabelText('Họ tên hiển thị').className,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledWith({ name: 'Tên mới' }));
    expect(mocks.requestEmail).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Xác minh email' }));
    await waitFor(() => expect(mocks.requestEmail).toHaveBeenCalledWith('customer@example.test'));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Đã ghi nhận yêu cầu xác minh email.',
    );
    expect(mocks.auth.updateUser).toHaveBeenCalledWith({
      email: 'customer@example.test',
      emailVerifiedAt: null,
    });
    expect(mocks.requestEmail).toHaveBeenCalledTimes(1);
  });

  it('validates the email before sending and keeps it for retry when sending fails', async () => {
    mocks.emailVerification = true;
    mocks.requestEmail.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
      email: 'customer@example.test',
      emailVerifiedAt: null,
    });
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    fireEvent.click(screen.getByRole('button', { name: 'Xác minh email' }));
    expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bad@localhost' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác minh email' }));
    expect(await screen.findByText(/Nhập địa chỉ email hợp lệ/)).toBeInTheDocument();
    expect(mocks.requestEmail).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'customer@example.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Xác minh email' }));
    await screen.findByText('Chưa thể gửi email. Vui lòng thử lại.');
    expect(screen.getByLabelText('Email')).toHaveValue('customer@example.test');
    fireEvent.click(screen.getByRole('button', { name: 'Xác minh email' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Đã ghi nhận yêu cầu xác minh email.',
    );
    expect(mocks.requestEmail).toHaveBeenCalledTimes(2);
  });

  it('hides the verify button and does not resend for an already verified email', async () => {
    mocks.emailVerification = true;
    mocks.auth.user.email = 'customer@example.test';
    mocks.auth.user.emailVerifiedAt = '2026-11-10T00:00:00.000Z';
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    expect(screen.queryByRole('button', { name: 'Xác minh email' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(mocks.toast.success).toHaveBeenCalled());
    expect(mocks.requestEmail).not.toHaveBeenCalled();
    expect(screen.getByText('Email đã được xác minh.')).toBeInTheDocument();
  });

  it.each([0, 1, 3, 6])('keeps only account and password sections for role %i', (role) => {
    mocks.auth.user.roles = [role];
    renderPage(<ProfilePage />, '/profile', '/profile', false);
    expect(screen.getByRole('heading', { name: 'Thông tin cá nhân' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Đổi mật khẩu' })).toBeInTheDocument();
    expect(screen.queryByText(/telegram/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Tên đăng nhập')).toBeDisabled();
  });

  it('rejects whitespace names, invalid email and oversized UTF-8 passwords in the customer profile', async () => {
    mocks.emailVerification = true;
    renderPage(<ProfilePage />, '/account/profile', '/account/profile');
    fireEvent.change(screen.getByLabelText('Họ tên hiển thị'), { target: { value: ' ' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'bad@localhost' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Vui lòng nhập họ tên.')).toBeInTheDocument();
    expect(screen.getByText(/Nhập địa chỉ email hợp lệ/)).toBeInTheDocument();
    expect(mocks.updateProfile).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Mật khẩu hiện tại'), {
      target: { value: 'old-pass-123' },
    });
    fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: 'á'.repeat(37) } });
    fireEvent.change(screen.getByLabelText('Xác nhận mật khẩu mới'), {
      target: { value: 'á'.repeat(37) },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Đổi mật khẩu' }));
    expect(await screen.findByText(/Mật khẩu tối đa 72 byte/)).toBeInTheDocument();
    expect(mocks.changePassword).not.toHaveBeenCalled();
  });
  it('reports public student measurement limits before writing a submission', async () => {
    renderPage(<StudentFormPage />, '/form/class-1?access=access-1', '/form/:customer');
    await screen.findByRole('heading', { name: 'Lớp 12A' });
    fireEvent.change(screen.getByLabelText(/Họ và tên/), { target: { value: 'Lan' } });
    fireEvent.change(screen.getByLabelText(/Chiều cao/), { target: { value: '300' } });
    fireEvent.change(screen.getByLabelText(/Cân nặng/), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi thông tin' }));
    expect(await screen.findByText('Chiều cao phải từ 50 đến 250 cm.')).toBeInTheDocument();
    expect(screen.getByText('Cân nặng phải từ 10 đến 200 kg.')).toBeInTheDocument();
    expect(mocks.submitStudent).not.toHaveBeenCalled();
  });
});
