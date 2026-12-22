import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import PackageEditorPage from './PackageEditorPage';

const mocks = vi.hoisted(() => ({
  getOne: vi.fn(),
  saveContent: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  costumeTypes: vi.fn(),
  shrink: vi.fn(),
}));
vi.mock('../utils/shrinkImage', async (original) => ({
  ...(await original<typeof import('../utils/shrinkImage')>()),
  shrinkImage: mocks.shrink,
}));
vi.mock('../services/costumeTypeService', () => ({
  costumeTypeService: { getAll: mocks.costumeTypes },
}));
vi.mock('../services/packageService', () => ({
  packageService: mocks,
  packageImageUrl: (id: string) => `/api/media/packages/${id}`,
}));
const pkg = {
  _id: 'package-1',
  name: 'Gói thử',
  pricePerMember: 500000,
  depositPercent: 30,
  depositHoldHours: 24,
  detailsVersion: 0,
};
function open(path = '/settings/packages/package-1') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings/packages/new" element={<PackageEditorPage />} />
        <Route path="/settings/packages/:id" element={<PackageEditorPage />} />
        <Route path="/settings/packages" element={<h1>Danh sách gói</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}
async function ready() {
  await screen.findByLabelText('Đối tượng phù hợp');
}
const SAVED = 'Đã lưu. Thay đổi mới đã hiển thị trên trang khách hàng.';

describe('Package editor', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  beforeEach(() => {
    mocks.getOne.mockReset();
    mocks.saveContent.mockReset();
    mocks.shrink.mockReset();
    mocks.create.mockReset();
    mocks.update.mockReset();
    mocks.costumeTypes.mockResolvedValue([{ _id: 'type-1', name: 'Áo dài' }]);
    mocks.getOne.mockResolvedValue(pkg);
    mocks.update.mockImplementation(async (_id: string, body: Record<string, unknown>) => ({
      ...pkg,
      ...body,
    }));
    mocks.create.mockImplementation(async (body: Record<string, unknown>) => ({
      ...pkg,
      ...body,
      _id: 'package-2',
    }));
    mocks.saveContent.mockImplementation(async (_id: string, body: FormData) => {
      const { details } = JSON.parse(body.get('content') as string);
      return { ...pkg, detailsVersion: 1, details: { ...details, gallery: [] } };
    });
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:demo'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  });
  afterEach(() => vi.restoreAllMocks());

  it('saves structured content, trims empty benefit lines and keeps the version', async () => {
    open();
    await ready();
    fireEvent.change(screen.getByLabelText('Đối tượng phù hợp'), {
      target: { value: 'Lớp cuối cấp' },
    });
    const additionalContent = {
      'Sản phẩm bàn giao': ['deliverables', '20 ảnh/người\nNhận qua Google Drive'],
      'Phạm vi buổi chụp': ['shootScope', '4 giờ, 2 concept tại sân trường'],
      'Điều kiện áp dụng giá': ['pricingConditions', 'Từ 30 thành viên tại Hà Nội'],
    };
    for (const [label, [, value]] of Object.entries(additionalContent)) {
      expect(screen.getByLabelText(label)).toHaveValue('');
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    fireEvent.change(screen.getByLabelText('Quyền lợi bổ sung (mỗi dòng một quyền lợi)'), {
      target: { value: ' Album lớp \n\nẢnh cá nhân\n' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mục vào lịch trình buổi chụp mẫu' }));
    fireEvent.change(screen.getByLabelText(/Mốc thời gian 1/), { target: { value: '08:00' } });
    fireEvent.change(screen.getByLabelText(/Hoạt động 1/), { target: { value: 'Tập trung' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    const body = mocks.saveContent.mock.calls[0][1] as FormData;
    const sent = JSON.parse(body.get('content') as string);
    expect(sent.version).toBe(0);
    expect(sent.details.audience).toBe('Lớp cuối cấp');
    for (const [label, [key, value]] of Object.entries(additionalContent)) {
      expect(sent.details[key]).toBe(value);
      expect(screen.getByLabelText(label)).toHaveValue(value);
    }
    expect(sent.details.benefits).toEqual(['Album lớp', 'Ảnh cá nhân']);
    expect(sent.details.itinerary).toEqual([
      { time: '08:00', title: 'Tập trung', description: '' },
    ]);
    expect(screen.getByRole('button', { name: 'Lưu gói chụp' })).toBeDisabled();
  });

  it('loads saved package information and lets the admin clear it', async () => {
    mocks.getOne.mockResolvedValueOnce({
      ...pkg,
      details: {
        deliverables: 'Album lớp',
        shootScope: 'Chụp tại sân trường',
        pricingConditions: 'Từ 30 người',
      },
    });
    open();
    await ready();
    for (const [label, value] of [
      ['Sản phẩm bàn giao', 'Album lớp'],
      ['Phạm vi buổi chụp', 'Chụp tại sân trường'],
      ['Điều kiện áp dụng giá', 'Từ 30 người'],
    ]) {
      expect(screen.getByLabelText(label)).toHaveValue(value);
      fireEvent.change(screen.getByLabelText(label), { target: { value: '' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    const sent = JSON.parse(mocks.saveContent.mock.calls[0][1].get('content') as string);
    for (const key of ['deliverables', 'shootScope', 'pricingConditions']) {
      expect(sent.details[key]).toBe('');
    }
  });

  it('keeps changes after a conflict and can retry saving', async () => {
    mocks.saveContent.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Nội dung đã thay đổi. Hãy tải lại.' } },
    });
    open();
    await ready();
    fireEvent.change(screen.getByLabelText('Đối tượng phù hợp'), {
      target: { value: 'Nội dung đang sửa' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Đối tượng phù hợp')).toHaveValue('Nội dung đang sửa');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    expect(mocks.saveContent).toHaveBeenCalledTimes(2);
  });

  it('uploads files only on save, supports captions and rejects oversized images', async () => {
    open();
    await ready();
    const file = new File(['test-image'], 'lop.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Chọn ảnh từ máy'), { target: { files: [file] } });
    expect(mocks.saveContent).not.toHaveBeenCalled();
    await screen.findByLabelText(/Mô tả ảnh 1/);
    expect(screen.getByLabelText(/Mô tả ảnh 1/)).toHaveValue('lop');
    fireEvent.change(screen.getByLabelText('Chú thích ảnh 1'), {
      target: { value: 'Ngày kỷ yếu' },
    });
    const unsupported = new File(['gif'], 'anim.gif', { type: 'image/gif' });
    fireEvent.change(screen.getByLabelText('Chọn ảnh từ máy'), {
      target: { files: [unsupported] },
    });
    const imageAlert = await within(screen.getByRole('region', { name: 'Ảnh demo' })).findByRole(
      'alert',
    );
    expect(imageAlert).toHaveTextContent('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByLabelText(/Mô tả ảnh 2/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await waitFor(() => expect(mocks.saveContent).toHaveBeenCalledOnce());
    const body = mocks.saveContent.mock.calls[0][1] as FormData;
    expect(body.getAll('images')).toHaveLength(1);
    expect(JSON.parse(body.get('content') as string).details.gallery).toEqual([
      { uploadIndex: 0, alt: 'lop', caption: 'Ngày kỷ yếu' },
    ]);
  });

  it('confirms leaving with unsaved edits and stays if the user declines', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open();
    await ready();
    fireEvent.change(screen.getByLabelText('Đối tượng phù hợp'), { target: { value: 'Chưa lưu' } });
    fireEvent.click(screen.getByRole('link', { name: 'Về danh sách gói' }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Đối tượng phù hợp')).toHaveValue('Chưa lưu');
  });

  it('orders and deletes itinerary rows without losing their values', async () => {
    open();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mục vào lịch trình buổi chụp mẫu' }));
    fireEvent.change(screen.getByLabelText(/Hoạt động 1/), { target: { value: 'Đầu tiên' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm mục vào lịch trình buổi chụp mẫu' }));
    fireEvent.change(screen.getByLabelText(/Hoạt động 2/), { target: { value: 'Thứ hai' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Đưa mục 2 lên trong Lịch trình buổi chụp mẫu' }),
    );
    expect(screen.getByLabelText(/Hoạt động 1/)).toHaveValue('Thứ hai');
    fireEvent.click(
      screen.getByRole('button', { name: 'Xóa mục 1 trong Lịch trình buổi chụp mẫu' }),
    );
    expect(screen.getByLabelText(/Hoạt động 1/)).toHaveValue('Đầu tiên');
  });

  it('shows package information and content together in one page without a modal', async () => {
    open();
    await ready();
    expect(screen.getByLabelText(/Tên gói/)).toHaveValue('Gói thử');
    expect(screen.getByLabelText(/Giá\/thành viên/)).toHaveValue(500000);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xoá gói/ })).not.toBeInTheDocument();
  });

  it('saves only package information when the content is untouched', async () => {
    open();
    await ready();
    fireEvent.change(screen.getByLabelText(/Tên gói/), { target: { value: '  Gói mới  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    expect(mocks.update).toHaveBeenCalledWith(
      'package-1',
      expect.objectContaining({ name: 'Gói mới' }),
    );
    expect(mocks.saveContent).not.toHaveBeenCalled();
  });

  it('saves information first and then content in the same action', async () => {
    open();
    await ready();
    fireEvent.change(screen.getByLabelText(/Tên gói/), { target: { value: 'Gói hai' } });
    fireEvent.change(screen.getByLabelText('Đối tượng phù hợp'), { target: { value: 'Lớp 12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(mocks.saveContent).toHaveBeenCalledOnce();
    expect(mocks.update.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.saveContent.mock.invocationCallOrder[0],
    );
    expect(screen.getByRole('button', { name: 'Lưu gói chụp' })).toBeDisabled();
  });

  it('keeps content drafts and reports it when content fails after information was saved', async () => {
    mocks.saveContent.mockRejectedValueOnce({
      response: { status: 409, data: { message: 'Nội dung đã thay đổi.' } },
    });
    open();
    await ready();
    fireEvent.change(screen.getByLabelText(/Tên gói/), { target: { value: 'Gói ba' } });
    fireEvent.change(screen.getByLabelText('Đối tượng phù hợp'), { target: { value: 'Giữ lại' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Đã lưu thông tin gói nhưng chưa lưu được nội dung chi tiết.');
    expect(screen.getByLabelText('Đối tượng phù hợp')).toHaveValue('Giữ lại');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText(SAVED);
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(mocks.saveContent).toHaveBeenCalledTimes(2);
  });

  it('validates required information before saving anything', async () => {
    open();
    await ready();
    fireEvent.change(screen.getByLabelText(/Tên gói/), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await screen.findByText('Vui lòng nhập tên gói.');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.saveContent).not.toHaveBeenCalled();
  });

  it('creates a package, then opens its edit page', async () => {
    mocks.getOne.mockResolvedValue({ ...pkg, _id: 'package-2', name: 'Gói tạo mới' });
    open('/settings/packages/new');
    await ready();
    expect(screen.getByRole('heading', { name: 'Thêm gói chụp' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Tên gói/), { target: { value: 'Gói tạo mới' } });
    fireEvent.change(screen.getByLabelText(/Giá\/thành viên/), { target: { value: '320000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu gói chụp' }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Gói tạo mới', pricePerMember: 320000, depositPercent: 30 }),
    );
    expect(mocks.update).not.toHaveBeenCalled();
    await screen.findByText('Đã thêm gói chụp. Bạn có thể bổ sung nội dung chi tiết bên dưới.');
    expect(mocks.getOne).toHaveBeenCalledWith('package-2');
  });

  it('shrinks a JPG larger than 5 MB before adding it, and reports unreadable or huge files', async () => {
    mocks.shrink.mockImplementation(
      async (file: File) => new File(['small'], file.name, { type: 'image/jpeg' }),
    );
    open();
    await ready();
    const big = new File([new Uint8Array(6 * 1024 * 1024)], 'anh-lon.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Chọn ảnh từ máy'), { target: { files: [big] } });
    await screen.findByLabelText(/Mô tả ảnh 1/);
    expect(mocks.shrink).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    const huge = new File([new Uint8Array(30 * 1024 * 1024 + 1)], 'khong-lo.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(screen.getByLabelText('Chọn ảnh từ máy'), { target: { files: [huge] } });
    expect(
      await within(screen.getByRole('region', { name: 'Ảnh demo' })).findByRole('alert'),
    ).toHaveTextContent('Mỗi ảnh tối đa 30 MB.');

    mocks.shrink.mockRejectedValueOnce(new Error('Không đọc được ảnh.'));
    fireEvent.change(screen.getByLabelText('Chọn ảnh từ máy'), { target: { files: [big] } });
    expect(
      await within(screen.getByRole('region', { name: 'Ảnh demo' })).findByText(
        'Không đọc được ảnh.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText(/Mô tả ảnh 2/)).not.toBeInTheDocument();
  });
});
