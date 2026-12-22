import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ConceptManagePage from './ConceptManagePage';
import { Concept, ManagedCatalog, conceptService } from '../services/conceptService';

vi.mock('../components/ImageCropDialog', () => ({
  ImageCropDialog: ({ file, onConfirm }: { file: File | null; onConfirm: (file: File) => void }) =>
    file ? (
      <button type="button" onClick={() => onConfirm(file)}>
        Dùng ảnh này
      </button>
    ) : null,
}));
vi.mock('../services/conceptService', async (original) => ({
  ...(await original<typeof import('../services/conceptService')>()),
  conceptService: { manage: vi.fn(), save: vi.fn(), uploadImage: vi.fn() },
}));
const initial: Concept[] = [
  {
    _id: 'portrait',
    name: 'Chân dung cá nhân',
    description: 'Mô tả thật',
    coverUrl: '/portrait.webp',
    active: true,
    story: 'Câu chuyện cũ',
    preparation: 'Chuẩn bị cũ',
    gallery: [{ url: '/one.webp', caption: 'Ảnh gốc' }],
  },
  {
    _id: 'aodai',
    name: 'Áo dài',
    description: 'Áo dài truyền thống',
    coverUrl: '/aodai.webp',
    active: false,
  },
];
let records: Concept[];
const catalog = () => ({ concepts: structuredClone(records) }) as ManagedCatalog;
const tab = (name: string) =>
  fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0, ctrlKey: false });
const table = () => within(screen.getByRole('table', { name: 'Danh sách concept' }));
const open = async () => {
  render(<ConceptManagePage />);
  await screen.findByRole('table', { name: 'Danh sách concept' });
};
const edit = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Sửa concept ${name}` }));
  await screen.findByLabelText(/Tên concept/);
};
const create = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Thêm concept' }));
  await screen.findByLabelText(/Tên concept/);
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

beforeEach(() => {
  vi.resetAllMocks();
  records = structuredClone(initial);
  vi.mocked(conceptService.manage).mockImplementation(async () => catalog());
  vi.mocked(conceptService.save).mockImplementation(async (_kind, body) => {
    const value = body as Concept & { id?: string };
    const saved = { ...value, _id: value.id || 'new-concept' };
    records = value.id
      ? records.map((item) => (item._id === value.id ? saved : item))
      : [...records, saved];
    return {} as never;
  });
});

describe('concept management table', () => {
  it('lists real concepts with status and edit controls without customer-page links', async () => {
    await open();
    expect(screen.getByRole('heading', { level: 1, name: 'Quản lý concept' })).toBeInTheDocument();
    expect(table().getByText('Chân dung cá nhân')).toBeInTheDocument();
    expect(table().getByText('Đang mở')).toBeInTheDocument();
    expect(table().getByText('Đang ẩn')).toBeInTheDocument();
    expect(table().queryByRole('link', { name: /Xem trang khách/ })).not.toBeInTheDocument();
    expect(table().getByRole('button', { name: 'Sửa concept Chân dung cá nhân' })).toBeEnabled();
    expect(table().getByRole('button', { name: 'Sửa concept Áo dài' })).toBeEnabled();
    expect(screen.queryByText('Hồ sơ thợ')).not.toBeInTheDocument();
    expect(screen.queryByText('Giờ Studio')).not.toBeInTheDocument();
    expect(table().queryByRole('button', { name: /Xoá|Xóa/ })).not.toBeInTheDocument();
  });

  it('filters rows by name', async () => {
    await open();
    fireEvent.change(screen.getByLabelText('Tìm concept'), { target: { value: 'ÁO' } });
    expect(table().queryByText('Chân dung cá nhân')).not.toBeInTheDocument();
    expect(table().getByText('Áo dài')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tìm concept'), { target: { value: 'không có' } });
    expect(screen.getByText('Không tìm thấy concept phù hợp.')).toBeInTheDocument();
  });

  it('edits inline service pricing and wardrobe types when MySQL capabilities are available', async () => {
    records[0] = {
      ...records[0],
      price: 900000,
      durationMinutes: 60,
      maxPeople: 1,
      retouchQuota: 10,
      extraPhotoPrice: 70000,
      costumeCount: 1,
      costumeTypes: ['type-a'],
      version: 3,
    };
    vi.mocked(conceptService.manage).mockImplementation(async () => ({
      ...catalog(),
      capabilities: { conceptServicesInline: true },
      costumeTypes: [{ _id: 'type-a', name: 'Áo dài' }],
    }));
    await open();
    expect(table().getByText('60 phút')).toBeInTheDocument();
    await edit('Chân dung cá nhân');
    expect(screen.getByLabelText('Giá concept (VND)')).toHaveValue(900000);
    expect(screen.getByRole('checkbox', { name: 'Áo dài' })).toBeChecked();
    fireEvent.change(screen.getByLabelText('Giá concept (VND)'), { target: { value: '950000' } });
    save();
    await waitFor(() =>
      expect(conceptService.save).toHaveBeenCalledWith(
        'concept',
        expect.objectContaining({ price: 950000, costumeTypes: ['type-a'], version: 3 }),
        expect.any(String),
      ),
    );
  });

  it('preserves edits across tabs and saves the full concept, including visibility', async () => {
    await open();
    await edit('Chân dung cá nhân');
    expect(screen.getAllByRole('tab').map((item) => item.textContent)).toEqual([
      'Thông tin chung',
      'Nội dung giới thiệu',
      'Ảnh tham khảo',
      'Hướng dẫn chuẩn bị',
    ]);
    fireEvent.change(screen.getByLabelText('Mô tả ngắn'), { target: { value: 'Mô tả mới' } });
    tab('Nội dung giới thiệu');
    fireEvent.change(screen.getByLabelText('Câu chuyện và phong cách'), {
      target: { value: 'Câu chuyện mới' },
    });
    tab('Hướng dẫn chuẩn bị');
    expect(screen.getByLabelText('Chuẩn bị trước buổi chụp')).toHaveValue('Chuẩn bị cũ');
    tab('Thông tin chung');
    expect(screen.getByLabelText('Mô tả ngắn')).toHaveValue('Mô tả mới');
    fireEvent.click(screen.getByRole('switch', { name: 'Hiển thị concept' }));
    save();
    await screen.findByText('Đã lưu concept.');
    expect(conceptService.save).toHaveBeenCalledWith(
      'concept',
      expect.objectContaining({
        id: 'portrait',
        active: false,
        description: 'Mô tả mới',
        story: 'Câu chuyện mới',
        preparation: 'Chuẩn bị cũ',
        gallery: initial[0].gallery,
      }),
      expect.any(String),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      table().queryByRole('link', { name: 'Xem trang khách của Chân dung cá nhân' }),
    ).not.toBeInTheDocument();
  });

  it('keeps unsaved content until discard is explicitly chosen', async () => {
    await open();
    await edit('Chân dung cá nhân');
    fireEvent.change(screen.getByLabelText(/Tên concept/), { target: { value: 'Tên chưa lưu' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hủy thay đổi' }));
    expect(await screen.findByText('Bỏ thay đổi chưa lưu?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp tục chỉnh sửa' }));
    expect(screen.getByLabelText(/Tên concept/)).toHaveValue('Tên chưa lưu');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy thay đổi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ thay đổi' }));
    await waitFor(() => expect(screen.queryByLabelText(/Tên concept/)).not.toBeInTheDocument());
    expect(conceptService.save).not.toHaveBeenCalled();
    await edit('Chân dung cá nhân');
    expect(screen.getByLabelText(/Tên concept/)).toHaveValue(initial[0].name);
  });

  it('closes without confirmation when nothing changed', async () => {
    await open();
    await edit('Áo dài');
    fireEvent.click(screen.getByRole('button', { name: 'Hủy thay đổi' }));
    await waitFor(() => expect(screen.queryByLabelText(/Tên concept/)).not.toBeInTheDocument());
    expect(screen.queryByText('Bỏ thay đổi chưa lưu?')).not.toBeInTheDocument();
  });

  it('creates a concept without duplicating a busy submission', async () => {
    await open();
    await create();
    fireEvent.change(screen.getByLabelText(/Tên concept/), { target: { value: 'Concept mới' } });
    const submit = screen.getByRole('button', { name: 'Lưu thay đổi' });
    fireEvent.click(submit);
    fireEvent.click(submit);
    await screen.findByText('Đã lưu concept.');
    expect(conceptService.save).toHaveBeenCalledTimes(1);
    expect(table().getByText('Concept mới')).toBeInTheDocument();
  });

  it('retains edits and reuses the idempotency key after an uncertain save', async () => {
    await open();
    await edit('Chân dung cá nhân');
    vi.mocked(conceptService.save).mockRejectedValueOnce(new Error('network'));
    fireEvent.change(screen.getByLabelText('Mô tả ngắn'), {
      target: { value: 'Giữ nội dung này' },
    });
    save();
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Mô tả ngắn')).toHaveValue('Giữ nội dung này');
    save();
    await screen.findByText('Đã lưu concept.');
    expect(vi.mocked(conceptService.save).mock.calls[1][2]).toBe(
      vi.mocked(conceptService.save).mock.calls[0][2],
    );
  });

  it('also preserves the creation retry key if saving succeeds but refreshing fails', async () => {
    await open();
    await create();
    fireEvent.change(screen.getByLabelText(/Tên concept/), { target: { value: 'Tạo an toàn' } });
    vi.mocked(conceptService.manage).mockRejectedValueOnce(new Error('refresh'));
    vi.mocked(conceptService.save).mockResolvedValue({} as never);
    save();
    await screen.findByRole('alert');
    expect(screen.getByLabelText(/Tên concept/)).toHaveValue('Tạo an toàn');
    save();
    await screen.findByText('Đã lưu concept.');
    expect(vi.mocked(conceptService.save).mock.calls[1][2]).toBe(
      vi.mocked(conceptService.save).mock.calls[0][2],
    );
  });

  it('adds reference images by uploading files from the computer, with no URL fields', async () => {
    vi.mocked(conceptService.uploadImage).mockResolvedValueOnce('https://cdn.test/two.webp');
    await open();
    await edit('Chân dung cá nhân');
    tab('Ảnh tham khảo');
    expect(screen.queryByLabelText(/Đường dẫn ảnh/)).not.toBeInTheDocument();
    const file = new File(['img'], 'two.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Chọn ảnh tham khảo từ máy tính'), {
      target: { files: [file] },
    });
    await screen.findByLabelText('Chú thích ảnh 2');
    expect(conceptService.uploadImage).toHaveBeenCalledWith(file);
    expect(screen.queryByLabelText(/Đường dẫn ảnh/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chú thích ảnh 2'), { target: { value: 'Ảnh mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xóa ảnh 1' }));
    save();
    await screen.findByText('Đã lưu concept.');
    expect(conceptService.save).toHaveBeenCalledWith(
      'concept',
      expect.objectContaining({
        gallery: [{ url: 'https://cdn.test/two.webp', caption: 'Ảnh mới' }],
      }),
      expect.any(String),
    );
  });

  it('reports unsupported and failed image uploads next to the gallery', async () => {
    await open();
    await edit('Chân dung cá nhân');
    tab('Ảnh tham khảo');
    const input = screen.getByLabelText('Chọn ảnh tham khảo từ máy tính');
    fireEvent.change(input, {
      target: { files: [new File(['gif'], 'anim.gif', { type: 'image/gif' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
    expect(conceptService.uploadImage).not.toHaveBeenCalled();
    vi.mocked(conceptService.uploadImage).mockRejectedValueOnce({
      response: { data: { message: 'Máy chủ từ chối ảnh.' } },
    });
    fireEvent.change(input, {
      target: { files: [new File(['jpg'], 'a.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Máy chủ từ chối ảnh.'),
    );
    expect(screen.queryByLabelText('Chú thích ảnh 2')).not.toBeInTheDocument();
  });

  it('replaces the cover of a hidden concept by uploading a file', async () => {
    vi.mocked(conceptService.uploadImage).mockResolvedValueOnce('https://cdn.test/new-cover.webp');
    await open();
    await edit('Áo dài');
    expect(screen.queryByLabelText(/Đường dẫn ảnh bìa/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thay ảnh' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Chọn ảnh bìa từ máy tính'), {
      target: { files: [new File(['img'], 'cover.jpg', { type: 'image/jpeg' })] },
    });
    expect(conceptService.uploadImage).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Dùng ảnh này', hidden: true }));
    await waitFor(() => expect(conceptService.uploadImage).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled());
    save();
    await screen.findByText('Đã lưu concept.');
    expect(conceptService.save).toHaveBeenCalledWith(
      'concept',
      expect.objectContaining({
        id: 'aodai',
        coverUrl: 'https://cdn.test/new-cover.webp',
        active: false,
      }),
      expect.any(String),
    );
  });

  it('handles an empty catalog and validates names from any editor tab', async () => {
    records = [];
    render(<ConceptManagePage />);
    expect(await screen.findByText(/Chưa có concept/)).toBeInTheDocument();
    await create();
    tab('Hướng dẫn chuẩn bị');
    save();
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Vui lòng nhập tên concept.'),
    );
    expect(screen.getByRole('tab', { name: 'Thông tin chung' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(conceptService.save).not.toHaveBeenCalled();
  });
});
