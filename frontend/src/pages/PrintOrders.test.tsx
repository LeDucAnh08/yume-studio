import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminPrintCatalogPage from './AdminPrintCatalogPage';
import AdminPrintOrdersPage from './AdminPrintOrdersPage';
import PrintOrderWizardPage from './PrintOrderWizardPage';
import CustomerOrdersPage from './CustomerOrdersPage';
import PrintOrderDetailPage from './PrintOrderDetailPage';
import { CustomerAppearanceContext } from '@/components/customer/CustomerAppearance';
import { PrintOrderProgress } from '@/components/customer/PrintOrderProgress';
import { printService, type PrintCatalogData, type PrintOrderDto } from '@/services/printService';
import { userService } from '@/services/userService';

const authMocks = vi.hoisted(() => ({
  user: {
    _id: 'cust-1',
    name: 'Nguyễn Minh Anh',
    username: 'minhanh',
    roles: [6],
    emailVerifiedAt: '2026-12-01',
  },
}));

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => authMocks,
}));

vi.mock('@/services/printService', async (orig) => {
  const actual = await orig<typeof import('@/services/printService')>();
  return {
    ...actual,
    printService: {
      ...actual.printService,
      getCatalog: vi.fn(),
      createCatalogItem: vi.fn(),
      updateCatalogItem: vi.fn(),
      deleteCatalogItem: vi.fn(),
      uploadCatalogImage: vi.fn(),
      uploadFiles: vi.fn(),
      deleteFile: vi.fn(),
      fetchProtectedBlob: vi.fn(),
      getMyEntitlements: vi.fn(),
      getAlbumContext: vi.fn(),
      quote: vi.fn(),
      createOrder: vi.fn(),
      listOrders: vi.fn(),
      getOrder: vi.fn(),
      updateStatus: vi.fn(),
      cancelOrder: vi.fn(),
      reconcileOrder: vi.fn(),
      refundOrder: vi.fn(),
      addNote: vi.fn(),
    },
  };
});

vi.mock('@/services/userService', () => ({
  userService: {
    getCoordinators: vi.fn(),
  },
}));

vi.mock('react-toastify', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const sampleCatalog: PrintCatalogData = {
  materials: [
    { _id: 'mat-1', name: 'Ảnh giấy lụa', extraPrice: 15000, active: true, displayOrder: 10 },
  ],
  sizes: [
    {
      _id: 'size-1',
      name: '13x18',
      extraPrice: 10000,
      active: true,
      displayOrder: 10,
      widthCm: 13,
      heightCm: 18,
    },
  ],
  frames: [{ _id: 'frm-1', name: 'Không khung', extraPrice: 0, active: true, displayOrder: 10 }],
  glasses: [{ _id: 'gls-1', name: 'Không kính', extraPrice: 0, active: true, displayOrder: 10 }],
  products: [],
};

const sampleOrder: PrintOrderDto = {
  _id: 'po-1',
  orderCode: 'IN-20261204-001',
  client: { _id: 'cust-1', name: 'Nguyễn Minh Anh', username: 'minhanh' },
  assignedTo: null,
  source: 'album',
  albumServiceType: 'concept',
  sourceOrderId: 'co-1',
  packageName: 'Gói Chụp Concept B',
  status: 'paid',
  statusLabel: 'Đã thanh toán',
  paymentStatus: 'paid',
  paymentMethod: 'sepay',
  pricing: {
    printSubtotal: 25000,
    frameSubtotal: 0,
    glassSubtotal: 0,
    shippingFee: 30000,
    giftDiscount: 0,
    extraFee: 0,
    totalAmount: 55000,
    totalToPay: 55000,
    freeImagesUsed: 0,
    extraImagesCount: 1,
    totalCopies: 1,
    totalItems: 1,
  },
  paymentReference: 'PRIN-123',
  studioNote: '',
  customerNote: '',
  version: 1,
  createdAt: '2026-12-04T08:00:00.000Z',
  updatedAt: '2026-12-04T08:00:00.000Z',
  allowedTransitions: ['received', 'issue', 'cancelled'],
  canManage: true,
  canSupport: true,
  canCancel: true,
  items: [
    {
      _id: 'item-1',
      sourceKind: 'album_local',
      fileName: 'final-01.jpg',
      materialId: 'mat-1',
      sizeId: 'size-1',
      frameId: 'frm-1',
      glassId: 'gls-1',
      materialName: 'Ảnh giấy lụa',
      sizeName: '13x18',
      frameName: 'Không khung',
      glassName: 'Không kính',
      quantity: 1,
      freeUnits: 0,
      paidUnits: 1,
      unitPrintPrice: 25000,
      unitFramePrice: 0,
      unitGlassPrice: 0,
      printSubtotal: 25000,
      frameSubtotal: 0,
      glassSubtotal: 0,
      giftDiscount: 0,
      lineTotal: 25000,
      thumbnailUrl: '/api/print-orders/po-1/items/item-1/image?size=thumb',
      originalUrl: '/api/print-orders/po-1/items/item-1/image',
    },
  ],
  statusHistory: [
    {
      _id: 'h-1',
      oldStatus: 'awaiting_payment',
      newStatus: 'paid',
      oldStatusLabel: 'Chờ thanh toán',
      newStatusLabel: 'Đã thanh toán',
      at: '2026-12-04T08:01:00.000Z',
    },
  ],
  shipping: {
    deliveryMethod: 'delivery',
    recipientName: 'Nguyễn Minh Anh',
    phone: '0901234567',
    address: '12 Nguyễn Trãi, Hà Nội',
  },
  payments: [],
  activePayment: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!URL.createObjectURL) {
    URL.createObjectURL = vi.fn(() => 'blob:mock');
    URL.revokeObjectURL = vi.fn();
  }
  authMocks.user = {
    _id: 'cust-1',
    name: 'Nguyễn Minh Anh',
    username: 'minhanh',
    roles: [6],
    emailVerifiedAt: '2026-12-01',
  };
  vi.mocked(printService.getCatalog).mockResolvedValue(sampleCatalog);
  vi.mocked(printService.fetchProtectedBlob).mockResolvedValue(
    new Blob(['img'], { type: 'image/jpeg' }),
  );
  vi.mocked(userService.getCoordinators).mockResolvedValue([]);
});

describe('Print Orders UI', () => {
  it('uses the shared profile, keeps the return context and shows print specifications without an order code', async () => {
    vi.mocked(printService.getOrder).mockResolvedValue({
      ...sampleOrder,
      status: 'printing',
      statusLabel: 'Đang in',
      canCancel: false,
    });
    render(
      <MemoryRouter
        initialEntries={[
          {
            pathname: '/account/print/po-1',
            state: { ordersReturnTo: '/account/orders?tab=prints&page=2' },
          },
        ]}
      >
        <CustomerAppearanceContext.Provider value={true}>
          <Routes>
            <Route path="/account/print/:id" element={<PrintOrderDetailPage />} />
          </Routes>
        </CustomerAppearanceContext.Provider>
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Hồ sơ đơn in ảnh' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('complementary', { name: 'Việc cần làm và thanh toán' }),
    ).toHaveTextContent('Đã thanh toán đủ');
    expect(screen.getByRole('table', { name: 'Chi tiết ảnh in' })).toHaveTextContent(
      'final-01.jpg',
    );
    expect(screen.queryByText(sampleOrder.orderCode)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đơn của tôi' })).toHaveAttribute(
      'href',
      '/account/orders?tab=prints&page=2',
    );
    expect(screen.queryByRole('button', { name: 'Hủy đơn in' })).not.toBeInTheDocument();
  });

  it('hides an expired print QR and simulation while retaining its deadline and saved price', async () => {
    vi.mocked(printService.getOrder).mockResolvedValue({
      ...sampleOrder,
      status: 'awaiting_payment',
      statusLabel: 'Chờ thanh toán',
      paymentStatus: 'pending',
      activePayment: {
        id: 'pay',
        kind: 'payment',
        method: 'sepay',
        reference: 'PRINT-TEST',
        amount: 55000,
        total: 55000,
        received: 0,
        status: 'pending',
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        demoSimulation: true,
        qrUrl: '/expired-qr.png',
      },
    });
    render(
      <MemoryRouter initialEntries={['/account/print/po-1']}>
        <Routes>
          <Route path="/account/print/:id" element={<PrintOrderDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Hồ sơ đơn in ảnh' });
    expect(screen.queryByRole('img', { name: 'Mã QR thanh toán' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Giả lập thanh toán' })).not.toBeInTheDocument();
    expect(screen.getByRole('timer')).toBeInTheDocument();
    expect(screen.getByText('Tổng thanh toán').parentElement).toHaveTextContent('55.000');
  });

  it('keeps the actual refund amount and Vietnamese payment status in print history', async () => {
    vi.mocked(printService.getOrder).mockResolvedValue({
      ...sampleOrder,
      status: 'cancelled',
      statusLabel: 'Đã hủy',
      paymentStatus: 'partial_refund',
      canCancel: false,
      payments: [
        {
          id: 'refund-1',
          kind: 'refund',
          method: 'bank_transfer',
          reference: 'REF-1',
          amount: 30000,
          total: 30000,
          received: 0,
          status: 'refunded',
        },
      ],
    });
    render(
      <MemoryRouter initialEntries={['/account/print/po-1']}>
        <Routes>
          <Route path="/account/print/:id" element={<PrintOrderDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole('heading', { level: 1, name: 'Hồ sơ đơn in ảnh' });
    fireEvent.click(screen.getByText('Lịch sử thanh toán', { exact: true }));
    expect(screen.getByText(/Hoàn tiền ·/)).toHaveTextContent('30.000 đ · Đã hoàn tiền');
    expect(screen.queryByText('Đã thanh toán đủ')).not.toBeInTheDocument();
  });

  it.each(['cancelled', 'issue'] as const)(
    'retains the terminal print milestone for %s without marking future work complete',
    (status) => {
      render(<PrintOrderProgress order={{ ...sampleOrder, status }} />);
      expect(screen.getByRole('region', { name: 'Tiến độ đơn' })).toHaveTextContent(
        status === 'cancelled' ? 'Đã hủy' : 'Có vấn đề cần xử lý',
      );
      expect(screen.queryByText('Hoàn thành')).not.toBeInTheDocument();
    },
  );
  it('renders In ảnh tab in CustomerOrdersPage when ?tab=prints', async () => {
    vi.mocked(printService.listOrders).mockResolvedValue({
      items: [sampleOrder],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
    vi.mocked(printService.getMyEntitlements).mockResolvedValue([]);

    render(
      <MemoryRouter initialEntries={['/account/orders?tab=prints']}>
        <CustomerOrdersPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('tab', { name: 'In ảnh' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('IN-20261204-001')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Tiến độ đơn' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '1 ảnh · 1 bản in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem hồ sơ đầy đủ/i })).toHaveAttribute(
      'href',
      '/account/print/po-1',
    );
  });

  it('supports album print selection and free gift checkout in PrintOrderWizardPage', async () => {
    vi.mocked(printService.getAlbumContext).mockResolvedValue({
      sourceType: 'concept',
      sourceOrderId: 'co-1',
      packageName: 'Gói Concept B',
      eligible: true,
      blockReason: '',
      entitlement: {
        enabled: true,
        quantity: 2,
        includeFrame: false,
        includeGlass: false,
        allowCustomConfig: false,
        extraPrintPrice: 50000,
        packageName: 'Gói Concept B',
        totalQuantity: 2,
        usedQuantity: 0,
      },
      photos: [
        {
          id: 'ph-1',
          sourceKind: 'album_local',
          fileName: 'concept-final.jpg',
          thumbnailUrl: '/api/concept-orders/co-1/delivery/photos/ph-1?size=thumb',
        },
      ],
    });
    vi.mocked(printService.quote).mockResolvedValue({
      items: [
        {
          sourceKind: 'album_local',
          sourcePhotoId: 'ph-1',
          fileName: 'concept-final.jpg',
          materialId: 'mat-1',
          sizeId: 'size-1',
          frameId: 'frm-1',
          glassId: 'gls-1',
          quantity: 1,
          materialName: 'Ảnh giấy lụa',
          sizeName: '13x18',
          frameName: 'Không khung',
          glassName: 'Không kính',
          freeUnits: 1,
          paidUnits: 0,
          unitPrintPrice: 25000,
          unitFramePrice: 0,
          unitGlassPrice: 0,
          printSubtotal: 0,
          frameSubtotal: 0,
          glassSubtotal: 0,
          giftDiscount: 25000,
          lineTotal: 0,
        },
      ],
      remainingGiftBefore: 2,
      freeImagesUsed: 1,
      remainingGiftAfter: 1,
      extraImagesCount: 0,
      printSubtotal: 0,
      frameSubtotal: 0,
      glassSubtotal: 0,
      shippingFee: 0,
      giftDiscount: 25000,
      extraFee: 0,
      totalAmount: 25000,
      totalToPay: 0,
      totalCopies: 1,
      totalItems: 1,
      giftExpired: false,
    });
    vi.mocked(printService.createOrder).mockResolvedValue({
      ...sampleOrder,
      _id: 'po-free',
      orderCode: 'IN-FREE-1',
      status: 'received',
      statusLabel: 'Đã tiếp nhận',
      paymentStatus: 'free',
    });

    render(
      <MemoryRouter initialEntries={['/account/print/from-album/concept/co-1']}>
        <Routes>
          <Route
            path="/account/print/from-album/:sourceType/:sourceOrderId"
            element={<PrintOrderWizardPage />}
          />
          <Route path="/account/print/:id" element={<h1>Chi tiết đơn in đã tạo</h1>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText(/concept-final\.jpg/)).toBeInTheDocument();
    expect(screen.getByText(/Quyền lợi ảnh in được tặng từ gói/i)).toBeInTheDocument();

    fireEvent.click(screen.getByText('concept-final.jpg'));
    await waitFor(() => expect(printService.quote).toHaveBeenCalled());
  });

  it('allows AdminPrintCatalogPage to create a new print material option', async () => {
    vi.mocked(printService.createCatalogItem).mockResolvedValue({ _id: 'mat-2' });

    render(
      <MemoryRouter>
        <AdminPrintCatalogPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Ảnh giấy lụa')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Thêm chất liệu in/i }));
    fireEvent.change(screen.getByLabelText(/Tên lựa chọn/i), { target: { value: 'Ảnh canvas' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() =>
      expect(printService.createCatalogItem).toHaveBeenCalledWith(
        'materials',
        expect.objectContaining({ name: 'Ảnh canvas' }),
      ),
    );
  });

  it('lists orders and opens detail view in AdminPrintOrdersPage', async () => {
    authMocks.user = {
      _id: 'adm-1',
      name: 'Admin',
      username: 'admin',
      roles: [1],
      emailVerifiedAt: '2026-12-01',
    };
    vi.mocked(printService.listOrders).mockResolvedValue({
      items: [sampleOrder],
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
    vi.mocked(printService.getOrder).mockResolvedValue(sampleOrder);

    render(
      <MemoryRouter>
        <AdminPrintOrdersPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText('IN-20261204-001')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Xem & Xử lý/i }));
    expect(await screen.findByText(/Cập nhật trạng thái & điều phối/i)).toBeInTheDocument();
  });
});
