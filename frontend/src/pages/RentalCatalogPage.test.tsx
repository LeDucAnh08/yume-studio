import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { costumeService } from '../services/costumeService';
import type { RentalCatalogItem } from '../types';
import RentalCatalogPage from './RentalCatalogPage';

const flags = vi.hoisted(() => ({ portal: true }));

vi.mock('../components/Layout/PublicSiteLayout', () => ({
  default: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

vi.mock('../config/features', () => ({
  get clientPortalEnabled() {
    return flags.portal;
  },
}));

vi.mock('../services/costumeService', () => ({
  costumeService: {
    getPublicCatalog: vi.fn(),
    getPublicCatalogCategories: vi.fn(),
  },
}));

const receiveDate = '2098-04-10';
const returnDate = '2098-04-12';
const periodQuery = `receiveDate=${receiveDate}&returnDate=${returnDate}`;
const item: RentalCatalogItem = {
  _id: 'outfit-1',
  name: 'Áo dài xanh',
  gender: 'female',
  itemKind: 'clothing',
  rentalPrice: 999_000,
  rentalDailyPrice: 120_000,
  sizes: ['S', 'M'],
  availableBySize: { S: 0, M: 3 },
  rentalDays: 3,
};
const groupedItems: RentalCatalogItem[] = [
  { ...item, categoryId: 'type-1', category: 'Áo dài' },
  {
    ...item,
    _id: 'outfit-2',
    name: 'Áo dài trắng',
    categoryId: 'type-2',
    category: '  ÁＯ   ＤÀＩ  ',
  },
  {
    ...item,
    _id: 'outfit-3',
    name: 'Áo dài hồng',
    categoryId: 'type-1',
    category: 'áo dài',
  },
  { ...item, _id: 'outfit-4', name: 'Áo trơn', category: null },
  { ...item, _id: 'outfit-5', name: 'Áo khoác', category: '   ' },
  {
    ...item,
    _id: 'accessory-1',
    name: 'Khăn áo dài',
    itemKind: 'accessory',
    categoryId: 'type-1',
    category: 'Áo dài',
  },
  { ...item, _id: 'accessory-2', name: 'Nơ cài áo', itemKind: 'accessory', category: null },
];

function Location() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname + location.search}</p>;
}

function renderCatalog(query = '') {
  return render(
    <MemoryRouter initialEntries={[`/costumes${query ? `?${query}` : ''}`]}>
      <Location />
      <Routes>
        <Route path="/costumes" element={<RentalCatalogPage />} />
        <Route path="/rental/start" element={<p>Yêu cầu thuê</p>} />
        <Route path="/booking/start" element={<p>Yêu cầu chụp</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function catalogUrl() {
  return new URL(screen.getByTestId('location').textContent!, 'http://localhost');
}

describe('date-first rental catalog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    flags.portal = true;
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue([item]);
  });

  it('shows the seeded product image without changing selection or availability', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue([
      { ...item, imageUrl: '/costume-demo/blueAoDai.webp' },
    ]);
    renderCatalog(periodQuery);
    const image = await screen.findByRole('img', { name: item.name });
    expect(image).toHaveAttribute('src', '/costume-demo/blueAoDai.webp');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(screen.getByText('M: 3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `Chọn mẫu ${item.name}` })).toHaveAttribute(
      'href',
      `/rental/start?item=${item._id}&${periodQuery}`,
    );
  });

  it('does not fetch or show products before both dates are valid, and keeps dates outside optional filters', async () => {
    renderCatalog();
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveValue('');
    expect(screen.getByLabelText(/Ngày trả/)).toHaveValue('');
    expect(screen.getByLabelText(/Ngày nhận/).closest('details')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tìm sản phẩm', hidden: true })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Ngày nhận/), { target: { value: receiveDate } });
    expect(costumeService.getPublicCatalogCategories).not.toHaveBeenCalled();
    expect(costumeService.getPublicCatalog).not.toHaveBeenCalled();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Tạo yêu cầu thuê riêng' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Ngày trả/), { target: { value: returnDate } });
    expect(await screen.findByRole('heading', { name: item.name })).toBeInTheDocument();
    expect(costumeService.getPublicCatalog).toHaveBeenCalledWith({ receiveDate, returnDate });
    expect(costumeService.getPublicCatalogCategories).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent(periodQuery);
  });

  it('groups returned items by kind and normalized category without merging categories across kinds', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue(groupedItems);
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name, level: 4 });

    expect(screen.getByRole('heading', { name: 'Chọn nhóm hàng' })).toBeInTheDocument();
    const kinds = screen.getByRole('group', { name: 'Nhóm hàng' });
    expect(within(kinds).getByRole('button', { name: /^Tất cả / })).toHaveTextContent('7 mẫu');
    expect(within(kinds).getByRole('button', { name: /^Tất cả / })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(kinds).getByRole('button', { name: /^Trang phục\b/ })).toHaveTextContent('5 mẫu');
    expect(within(kinds).getByRole('button', { name: /^Phụ kiện\b/ })).toHaveTextContent('2 mẫu');

    const clothingCategories = screen.getByRole('group', { name: 'Danh mục trang phục' });
    const accessoryCategories = screen.getByRole('group', { name: 'Danh mục phụ kiện' });
    expect(within(clothingCategories).getAllByRole('button')).toHaveLength(2);
    expect(
      within(clothingCategories).getByRole('button', { name: /^Áo dài\b/i }),
    ).toHaveTextContent('3 mẫu');
    expect(
      within(clothingCategories).getByRole('button', { name: /^Trang phục khác\b/ }),
    ).toHaveTextContent('2 mẫu');
    expect(within(accessoryCategories).getAllByRole('button')).toHaveLength(2);
    expect(
      within(accessoryCategories).getByRole('button', { name: /^Áo dài\b/i }),
    ).toHaveTextContent('1 mẫu');
    expect(
      within(accessoryCategories).getByRole('button', { name: /^Phụ kiện khác\b/ }),
    ).toHaveTextContent('1 mẫu');
    expect(screen.getAllByRole('button', { name: 'Tất cả danh mục' })).toHaveLength(1);

    const clothingResults = screen.getByRole('region', { name: 'Trang phục' });
    const accessoryResults = screen.getByRole('region', { name: 'Phụ kiện' });
    expect(
      within(clothingResults).getByRole('heading', { name: 'Trang phục', level: 2 }),
    ).toBeInTheDocument();
    expect(
      within(clothingResults).getByRole('heading', { name: /^Áo dài/i, level: 3 }),
    ).toBeInTheDocument();
    expect(
      within(accessoryResults).getByRole('heading', { name: 'Phụ kiện', level: 2 }),
    ).toBeInTheDocument();
    expect(
      within(accessoryResults).getByRole('heading', { name: /^Áo dài/i, level: 3 }),
    ).toBeInTheDocument();
    expect(within(clothingResults).getAllByRole('article')).toHaveLength(5);
    expect(within(accessoryResults).getAllByRole('article')).toHaveLength(2);
    for (const product of groupedItems) {
      expect(screen.getByRole('heading', { name: product.name, level: 4 })).toBeInTheDocument();
    }
    expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(1);
    expect(costumeService.getPublicCatalogCategories).not.toHaveBeenCalled();
  });

  it('filters categories locally with canonical URL values and resets the category when changing kinds', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue(groupedItems);
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    const kinds = screen.getByRole('group', { name: 'Nhóm hàng' });
    const clothingCategory = within(
      screen.getByRole('group', { name: 'Danh mục trang phục' }),
    ).getByRole('button', { name: /^Áo dài\b/i });
    fireEvent.click(clothingCategory);

    expect(clothingCategory).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(screen.queryByRole('heading', { name: 'Khăn áo dài' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Áo trơn' })).not.toBeInTheDocument();
    expect(catalogUrl().searchParams.get('kind')).toBe('clothing');
    expect(catalogUrl().searchParams.get('category')).toBe('áo dài');
    expect(catalogUrl().searchParams.get('receiveDate')).toBe(receiveDate);
    expect(catalogUrl().searchParams.get('returnDate')).toBe(returnDate);

    fireEvent.click(within(kinds).getByRole('button', { name: /^Phụ kiện\b/ }));
    expect(catalogUrl().searchParams.get('kind')).toBe('accessory');
    expect(catalogUrl().searchParams.has('category')).toBe(false);
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Khăn áo dài' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Nơ cài áo' })).toBeInTheDocument();
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục phụ kiện' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    );
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(catalogUrl().searchParams.get('kind')).toBe('accessory');
    expect(catalogUrl().searchParams.get('category')).toBe('áo dài');

    fireEvent.click(screen.getByRole('button', { name: 'Tất cả danh mục' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(catalogUrl().searchParams.get('kind')).toBe('accessory');
    expect(catalogUrl().searchParams.has('category')).toBe(false);
    fireEvent.click(within(kinds).getByRole('button', { name: /^Tất cả / }));
    expect(screen.getAllByRole('article')).toHaveLength(7);
    expect(catalogUrl().searchParams.has('kind')).toBe(false);
    expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(1);
    expect(costumeService.getPublicCatalog).toHaveBeenCalledWith({ receiveDate, returnDate });
  });

  it('restores a category URL and keeps an unavailable category in its requested kind until reset', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue(groupedItems);
    const first = renderCatalog(
      `${periodQuery}&kind=clothing&category=${encodeURIComponent('áo dài')}`,
    );
    await screen.findByRole('heading', { name: item.name });
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(costumeService.getPublicCatalog).toHaveBeenCalledWith({ receiveDate, returnDate });
    first.unmount();

    renderCatalog(`${periodQuery}&kind=clothing&category=${encodeURIComponent('phụ kiện khác')}`);
    await waitFor(() => expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(2));
    await screen.findByRole('heading', {
      name: 'Danh mục đã chọn chưa có mặt hàng phù hợp',
    });
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    const kinds = screen.getByRole('group', { name: 'Nhóm hàng' });
    expect(within(kinds).getByRole('button', { name: /^Trang phục\b/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(kinds).getByRole('button', { name: /^Phụ kiện\b/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(catalogUrl().searchParams.get('kind')).toBe('clothing');
    expect(catalogUrl().searchParams.get('category')).toBe('phụ kiện khác');
    fireEvent.click(screen.getByRole('button', { name: 'Xem tất cả danh mục' }));
    expect(screen.getAllByRole('article')).toHaveLength(7);
    expect(catalogUrl().searchParams.has('kind')).toBe(false);
    expect(catalogUrl().searchParams.has('category')).toBe(false);
    expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['2020-01-01', '2020-01-02', 'hôm nay'],
    ['2098-04-12', '2098-04-10', 'Ngày trả phải'],
    ['2098-02-30', '2098-03-01', 'không hợp lệ'],
    ['2098-01-01', '2099-01-02', '366 ngày'],
  ])('does not fetch an invalid period %s to %s', async (receive, returned, message) => {
    renderCatalog(`receiveDate=${receive}&returnDate=${returned}`);
    await screen.findByText(new RegExp(message));
    expect(costumeService.getPublicCatalog).not.toHaveBeenCalled();
    expect(screen.queryByRole('article')).not.toBeInTheDocument();
  });

  it('shows daily pricing, the inclusive estimate and available sizes; preserves dates through filters, clear and CTA', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue([
      item,
      { ...item, _id: 'outfit-2', name: 'Nơ cài áo', rentalDailyPrice: null },
    ]);
    renderCatalog(periodQuery);
    const card = (await screen.findByRole('heading', { name: item.name })).closest('article')!;
    expect(within(card).getByText('M: 3')).toBeInTheDocument();
    expect(within(card).queryByText('S: 0')).not.toBeInTheDocument();
    expect(within(card).getByText('120.000 ₫')).toBeInTheDocument();
    expect(within(card).getByText('360.000 ₫')).toBeInTheDocument();
    expect(screen.getByText('Liên hệ báo giá')).toBeInTheDocument();
    expect(screen.queryByText('999.000 ₫')).not.toBeInTheDocument();
    expect(screen.queryByText('Minh hoạ nhóm hàng')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Giá/ngày từ (đ)'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Giá/ngày đến (đ)'), { target: { value: '200000' } });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Nhóm hàng' })).getByRole('button', {
        name: /^Trang phục\b/,
      }),
    );
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Trang phục khác\b/,
      }),
    );
    fireEvent.change(screen.getByLabelText('Kích cỡ'), { target: { value: 'M' } });
    fireEvent.submit(
      screen.getByRole('button', { name: 'Tìm sản phẩm', hidden: true }).closest('form')!,
    );
    await waitFor(() =>
      expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({
        receiveDate,
        returnDate,
        size: 'M',
        minPrice: 100000,
        maxPrice: 200000,
      }),
    );
    await screen.findByRole('heading', { name: item.name });
    fireEvent.click(screen.getByRole('button', { name: 'Xoá lọc', hidden: true }));
    await waitFor(() =>
      expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({ receiveDate, returnDate }),
    );
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveValue(receiveDate);
    expect(screen.getByLabelText(/Ngày trả/)).toHaveValue(returnDate);
    expect(screen.getByLabelText('Kích cỡ')).toHaveValue('');
    expect(screen.getByLabelText('Giá/ngày từ (đ)')).toHaveValue(null);
    expect(screen.getByLabelText('Giá/ngày đến (đ)')).toHaveValue(null);
    expect(catalogUrl().searchParams.has('kind')).toBe(false);
    expect(catalogUrl().searchParams.has('category')).toBe(false);
    await screen.findByRole('heading', { name: item.name });
    fireEvent.click(screen.getByRole('link', { name: `Chọn mẫu ${item.name}` }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/rental/start?item=outfit-1&${periodQuery}`,
    );
  });

  it('requires a specific category and shows only its available sizes in order', async () => {
    const choices: RentalCatalogItem[] = [
      {
        ...item,
        category: 'Áo dài',
        sizes: ['XXL', 'S', 'L', 'M'],
        availableBySize: { XXL: 1, S: 0, L: 2, M: 3 },
      },
      {
        ...item,
        _id: 'dress-2',
        name: 'Áo dài nhỏ',
        category: 'áo dài',
        sizes: ['XS', 'M'],
        availableBySize: { XS: 1, M: 1 },
      },
      {
        ...item,
        _id: 'shoes',
        name: 'Giày thuê',
        itemKind: 'accessory',
        category: 'Giày',
        sizes: ['40', '38', '36'],
        availableBySize: { 40: 2, 38: 0, 36: 3 },
      },
      {
        ...item,
        _id: 'scarf',
        name: 'Khăn thuê',
        itemKind: 'accessory',
        category: 'Áo dài',
        sizes: ['FREE'],
        availableBySize: { FREE: 2 },
      },
    ];
    vi.mocked(costumeService.getPublicCatalog).mockImplementation(async (filters) =>
      choices.filter((product) => !filters.size || !!product.availableBySize?.[filters.size]),
    );
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    const size = screen.getByLabelText('Kích cỡ');
    const options = () =>
      within(size)
        .getAllByRole('option')
        .map((option) => (option as HTMLOptionElement).value);
    expect(size).toBeDisabled();
    expect(options()).toEqual(['']);
    expect(size).toHaveAccessibleDescription('Chọn một danh mục để xem kích cỡ phù hợp.');
    const kinds = screen.getByRole('group', { name: 'Nhóm hàng' });
    fireEvent.click(within(kinds).getByRole('button', { name: /^Trang phục\b/ }));
    expect(size).toBeDisabled();
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    );
    expect(size).toBeEnabled();
    expect(options()).toEqual(['', 'XS', 'M', 'L', 'XXL']);
    fireEvent.change(size, { target: { value: 'M' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem mẫu còn trống' }));
    await waitFor(() =>
      expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({
        receiveDate,
        returnDate,
        size: 'M',
      }),
    );
    await waitFor(() => expect(size).toBeEnabled());
    expect(options()).toEqual(['', 'XS', 'M', 'L', 'XXL']);
    // A size filter must not remove other categories or carry clothing sizes into footwear.
    fireEvent.click(within(kinds).getByRole('button', { name: /^Phụ kiện\b/ }));
    await waitFor(() =>
      expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({ receiveDate, returnDate }),
    );
    await screen.findByRole('heading', { name: 'Giày thuê' });
    expect(size).toBeDisabled();
    expect(size).toHaveValue('');
    const accessories = screen.getByRole('group', { name: 'Danh mục phụ kiện' });
    fireEvent.click(within(accessories).getByRole('button', { name: /^Giày\b/ }));
    expect(options()).toEqual(['', '36', '40']);
    expect(size).toBeEnabled();
    fireEvent.click(within(accessories).getByRole('button', { name: /^Áo dài\b/i }));
    expect(options()).toEqual(['', 'FREE']);
    expect(size).toHaveValue('');
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveValue(receiveDate);
    expect(screen.getByLabelText(/Ngày trả/)).toHaveValue(returnDate);
  });

  it('keeps category choices when price filtering has no results and disables sizes for an empty category', async () => {
    vi.mocked(costumeService.getPublicCatalog)
      .mockResolvedValueOnce([{ ...item, category: 'Áo dài' }])
      .mockResolvedValueOnce([]);
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    );
    fireEvent.change(screen.getByLabelText('Giá/ngày từ (đ)'), { target: { value: '200000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem mẫu còn trống' }));
    await waitFor(() => expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('article')).not.toBeInTheDocument());
    expect(screen.getByRole('group', { name: 'Danh mục trang phục' })).toBeInTheDocument();
    expect(screen.getByLabelText('Kích cỡ')).toHaveValue('');
    expect(
      within(screen.getByLabelText('Kích cỡ'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Tất cả size', 'M']);
  });

  it('refreshes category sizes for new dates without carrying the previous size or losing the price filter', async () => {
    const nextReturnDate = '2098-04-13';
    const initial = { ...item, category: 'Áo dài' };
    const next = { ...initial, sizes: ['L'], availableBySize: { L: 2 } };
    vi.mocked(costumeService.getPublicCatalog).mockImplementation(async (filters) => [
      filters.returnDate === nextReturnDate ? next : initial,
    ]);
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    );
    fireEvent.change(screen.getByLabelText('Kích cỡ'), { target: { value: 'M' } });
    fireEvent.change(screen.getByLabelText('Giá/ngày từ (đ)'), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem mẫu còn trống' }));
    await waitFor(() => expect(screen.getByLabelText('Kích cỡ')).toBeEnabled());
    fireEvent.change(screen.getByLabelText(/Ngày trả/), { target: { value: nextReturnDate } });
    await waitFor(() =>
      expect(
        within(screen.getByLabelText('Kích cỡ')).getByRole('option', { name: 'L' }),
      ).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Kích cỡ')).toHaveValue('');
    expect(
      within(screen.getByLabelText('Kích cỡ')).queryByRole('option', { name: 'M' }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Giá/ngày từ (đ)')).toHaveValue(100000);
    expect(costumeService.getPublicCatalog).toHaveBeenCalledWith({
      receiveDate,
      returnDate: nextReturnDate,
      minPrice: 100000,
    });
    expect(costumeService.getPublicCatalog).toHaveBeenCalledWith({
      receiveDate,
      returnDate: nextReturnDate,
    });
  });

  it('keeps the size control disabled if the selected category has no available size', async () => {
    vi.mocked(costumeService.getPublicCatalog).mockResolvedValue([
      { ...item, category: 'Áo dài', availableBySize: { S: 0, M: 0 } },
    ]);
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Danh mục trang phục' })).getByRole('button', {
        name: /^Áo dài\b/i,
      }),
    );
    expect(screen.getByLabelText('Kích cỡ')).toBeDisabled();
    expect(screen.getByLabelText('Kích cỡ')).toHaveAccessibleDescription(
      'Danh mục này chưa có kích cỡ còn trống trong kỳ thuê.',
    );
  });

  it('applies the price sliders through the period action and rejects inverted numeric bounds without fetching', async () => {
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    fireEvent.change(screen.getByLabelText('Giá tối thiểu'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Giá tối đa'), { target: { value: '150000' } });
    expect(screen.getByLabelText('Giá/ngày từ (đ)')).toHaveValue(100000);
    expect(screen.getByLabelText('Giá/ngày đến (đ)')).toHaveValue(150000);
    fireEvent.click(screen.getByRole('button', { name: 'Xem mẫu còn trống' }));
    await waitFor(() =>
      expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({
        receiveDate,
        returnDate,
        minPrice: 100000,
        maxPrice: 150000,
      }),
    );
    await screen.findByRole('heading', { name: item.name });
    const requests = vi.mocked(costumeService.getPublicCatalog).mock.calls.length;
    fireEvent.change(screen.getByLabelText('Giá/ngày từ (đ)'), { target: { value: '200000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem mẫu còn trống' }));
    expect(screen.getByRole('alert')).toHaveTextContent('giá từ không được lớn hơn giá đến');
    expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(requests);
    fireEvent.click(screen.getByRole('button', { name: 'Xoá lọc', hidden: true }));
    expect(screen.getByLabelText('Giá/ngày từ (đ)')).toHaveValue(null);
    expect(screen.getByLabelText('Giá/ngày đến (đ)')).toHaveValue(null);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('locks the existing period while adding, preserves the mode through filters, and offers a return path', async () => {
    renderCatalog(`${periodQuery}&add=1`);
    await screen.findByRole('heading', { name: item.name });
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/Ngày trả/)).toHaveAttribute('readonly');
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveValue(receiveDate);
    expect(screen.getByLabelText(/Ngày trả/)).toHaveValue(returnDate);
    fireEvent.click(screen.getByRole('button', { name: 'Xoá lọc', hidden: true }));
    await screen.findByRole('heading', { name: item.name });
    expect(catalogUrl().searchParams.get('add')).toBe('1');
    expect(screen.getByRole('link', { name: `Chọn mẫu ${item.name}` })).toHaveAttribute(
      'href',
      `/rental/start?item=${item._id}&${periodQuery}&add=1`,
    );
    expect(screen.queryByRole('link', { name: 'Tạo yêu cầu thuê riêng' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Quay lại yêu cầu thuê' })).toHaveAttribute(
      'href',
      `/rental/start?${periodQuery}`,
    );
    expect(costumeService.getPublicCatalog).toHaveBeenLastCalledWith({ receiveDate, returnDate });
  });

  it('offers card selection without a separate request creation button', async () => {
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    expect(screen.getByLabelText(/Ngày nhận/)).toHaveValue(receiveDate);
    expect(screen.queryByRole('link', { name: 'Tạo yêu cầu thuê riêng' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Liên hệ thuê riêng' })).not.toBeInTheDocument();
    const select = screen.getByRole('link', { name: `Chọn mẫu ${item.name}` });
    expect(select).toHaveAttribute('href', `/rental/start?item=${item._id}&${periodQuery}`);
    fireEvent.click(select);
    expect(screen.getByTestId('location')).toHaveTextContent(
      `/rental/start?item=${item._id}&${periodQuery}`,
    );
  });

  it('does not offer selection when the client portal and its rental route are disabled', async () => {
    flags.portal = false;
    renderCatalog(periodQuery);
    await screen.findByRole('heading', { name: item.name });
    expect(screen.queryByRole('link', { name: /^Chọn mẫu / })).not.toBeInTheDocument();
  });

  it('hides previous results immediately on date change and ignores stale responses', async () => {
    let resolveOld!: (items: RentalCatalogItem[]) => void;
    let resolveNew!: (items: RentalCatalogItem[]) => void;
    vi.mocked(costumeService.getPublicCatalog)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveOld = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNew = resolve;
          }),
      );
    renderCatalog(periodQuery);
    await waitFor(() => expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(1));
    fireEvent.change(screen.getByLabelText(/Ngày trả/), { target: { value: '2098-04-13' } });
    await waitFor(() => expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { name: item.name })).not.toBeInTheDocument();
    await act(async () => resolveNew([{ ...item, name: 'Áo dài mới' }]));
    expect(await screen.findByRole('heading', { name: 'Áo dài mới' })).toBeInTheDocument();
    await act(async () => resolveOld([item]));
    expect(screen.queryByRole('heading', { name: item.name })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Áo dài mới' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Ngày nhận/), { target: { value: '' } });
    expect(screen.queryByRole('heading', { name: 'Áo dài mới' })).not.toBeInTheDocument();
    expect(costumeService.getPublicCatalog).toHaveBeenCalledTimes(2);
  });
});
