import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { toast } from 'react-toastify';
import { packageService } from '../services/packageService';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchPackages } from '../store/slices/packagesSlice';
import type { Package } from '../types';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  PageHeader,
  SearchInput,
  TableSkeleton,
} from '@/components/ui';
import type { Column } from '@/components/ui';

const editingScopeLabel: Record<string, string> = {
  full: 'Toàn bộ',
  partial: 'Một phần',
};

const durationLabel: Record<string, string> = {
  full_day: '1 ngày',
  half_day: '1/2 ngày',
  two_thirds_day: '2/3 ngày',
};

const apiErrorMessage = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const PackagesPage = () => {
  const dispatch = useAppDispatch();
  const { list: packages, loading, error } = useAppSelector((s) => s.packages);
  const [search, setSearch] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  useEffect(() => {
    dispatch(fetchPackages());
  }, [dispatch]);

  const filteredPackages = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return packages;
    return packages.filter(
      (pkg) =>
        pkg.name.toLowerCase().includes(keyword) ||
        (pkg.description ?? '').toLowerCase().includes(keyword),
    );
  }, [packages, search]);

  const confirmPackage = packages.find((pkg) => pkg._id === confirmId);

  const doDelete = async () => {
    if (!confirmId) return;
    try {
      await packageService.remove(confirmId);
      toast.success('Đã xoá gói chụp.');
      dispatch(fetchPackages());
    } catch (err) {
      toast.error(apiErrorMessage(err, 'Xoá thất bại, vui lòng thử lại.'));
    }
    setConfirmId(null);
  };

  const columns: Column<Package>[] = [
    {
      key: 'name',
      header: 'Tên gói',
      render: (pkg) => (
        <span className="font-medium inline-flex items-center gap-2">
          {pkg.name}
          {pkg.isPopular && (
            <Badge variant="warning" className="text-[10px] uppercase tracking-wider">
              Phổ biến
            </Badge>
          )}
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Giá/thành viên',
      align: 'right',
      className: 'whitespace-nowrap tabular-nums',
      render: (pkg) => `${pkg.pricePerMember.toLocaleString('vi-VN')}₫`,
    },
    {
      key: 'duration',
      header: 'Thời gian',
      render: (pkg) => (
        <span className="text-muted-foreground">
          {pkg.duration ? durationLabel[pkg.duration] : '—'}
        </span>
      ),
    },
    {
      key: 'crew',
      header: 'Ekip (hs/thợ)',
      render: (pkg) => (
        <span className="text-muted-foreground">
          {pkg.studentsPerCrew != null ? `${pkg.studentsPerCrew} hs/thợ` : '—'}
        </span>
      ),
    },
    {
      key: 'costumes',
      header: 'Trang phục',
      render: (pkg) => (
        <span className="text-muted-foreground">
          {pkg.costumes && pkg.costumes.length > 0
            ? pkg.costumes.map((c) => c.name).join(', ')
            : '—'}
        </span>
      ),
    },
    {
      key: 'editingScope',
      header: 'Chỉnh sửa',
      render: (pkg) => (
        <span className="text-muted-foreground">
          {pkg.editingScope ? editingScopeLabel[pkg.editingScope] : '—'}
        </span>
      ),
    },
    {
      key: 'deliveryDays',
      header: 'Trả file tối đa (ngày)',
      render: (pkg) => (
        <span className="text-muted-foreground">
          {pkg.deliveryDays != null ? `tối đa ${pkg.deliveryDays} ngày` : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      className: 'whitespace-nowrap',
      render: (pkg) => (
        <span className="staff-row-actions">
          <Button asChild variant="link" size="sm" className="staff-row-action">
            <Link to={`/settings/packages/${pkg._id}`} aria-label={`Chỉnh sửa gói ${pkg.name}`}>
              Chỉnh sửa
            </Link>
          </Button>
          <Button
            variant="link"
            size="sm"
            className="staff-row-action text-destructive"
            aria-label={`Xoá gói ${pkg.name}`}
            onClick={() => setConfirmId(pkg._id)}
          >
            Xoá
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="staff-packages">
      <PageHeader
        as="h1"
        title="Quản lý gói chụp kỷ yếu"
        description="Thêm, chỉnh sửa, xoá thông tin gói, nội dung chi tiết, giá, thời lượng, ekip, trang phục của các gói chụp kỷ yếu."
        action={
          <Button asChild variant="gradient">
            <Link to="/settings/packages/new">
              <Plus />
              Thêm gói
            </Link>
          </Button>
        }
      />

      <div className="mb-4 max-w-md">
        <SearchInput
          value={search}
          onChange={setSearch}
          onSearch={() => {}}
          onClear={() => setSearch('')}
          placeholder="Tìm theo tên hoặc mô tả gói…"
          aria-label="Tìm kiếm gói chụp kỷ yếu"
        />
      </div>

      {error && (
        <div role="alert" className="rounded-lg border bg-card p-4 mb-4">
          <p>Không tải được gói chụp.</p>
          <Button className="mt-3" variant="outline" onClick={() => dispatch(fetchPackages())}>
            Thử lại
          </Button>
        </div>
      )}

      {loading ? (
        <TableSkeleton cols={8} />
      ) : (
        <>
          <div className="min-w-0">
            <DataTable<Package>
              aria-label="Gói chụp"
              className="staff-packages-table"
              data={filteredPackages}
              keyExtractor={(pkg) => pkg._id}
              emptyTitle={
                search.trim() ? 'Không tìm thấy gói chụp phù hợp' : 'Chưa có gói chụp nào'
              }
              columns={columns}
            />
          </div>
        </>
      )}

      <ConfirmDialog
        open={!!confirmId}
        onOpenChange={(o) => !o && setConfirmId(null)}
        title="Xác nhận xoá"
        message={`Bạn có chắc muốn xoá gói chụp "${confirmPackage?.name ?? ''}"?`}
        onConfirm={doDelete}
      />
    </div>
  );
};

export default PackagesPage;
