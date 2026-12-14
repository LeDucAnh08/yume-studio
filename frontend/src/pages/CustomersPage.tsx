import { useAuth } from '../context/AuthContext';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { FileSpreadsheet, Kanban, List, UserCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { customerService } from '../services/customerService';
import { CLASS_PIPELINE_LABELS, CLASS_PIPELINE_STEPS } from '../utils/classCrmConstants';
import { userService } from '../services/userService';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchCustomers } from '../store/slices/customersSlice';
import { formatDate } from '../utils/format';
import type { ClassPipelineStage, Customer, User } from '../types';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
  FormField,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  TableSkeleton,
  Textarea,
} from '@/components/ui';
import type { Column } from '@/components/ui';

type FormValues = Omit<Customer, '_id' | 'createdAt' | 'assignedSale'> & {
  assignedSale?: string;
};

const classDescription = (customer: Customer) =>
  [customer.className, customer.school].filter(Boolean).join(', ');

const STAGE_BADGE_CLASSES: Record<ClassPipelineStage, string> = {
  not_started: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  contacting: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  contacted: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  deposited: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  not_shot: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  shot: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  printing_pending: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  completed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  lost: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
  deposit_cancelled: 'bg-red-500/15 text-red-700 dark:text-red-300',
};

const CustomersPage = () => {
  const { user } = useAuth();
  const canCreateEdit = !!user?.roles.some((role) => [0, 1, 7].includes(role));
  const canDelete = !!user?.roles.some((role) => [0, 1].includes(role));
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const {
    list: customers,
    total,
    stageCounts = {},
    schools = [],
    loading,
    error,
  } = useAppSelector((s) => s.customers);

  const [params, setParams] = useSearchParams();
  const appliedSearch = params.get('search') || '';
  const stageFilter = (params.get('stage') || '') as ClassPipelineStage | '';
  const schoolFilter = params.get('school') || '';
  const saleFilter = params.get('assignedSale') || '';
  const mineFilter = params.get('mine') === 'true';
  const viewMode = params.get('view') === 'board' ? 'board' : 'list';

  const [search, setSearch] = useState(appliedSearch);
  useEffect(() => setSearch(appliedSearch), [appliedSearch]);

  const requestedPage = Number(params.get('page') || 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedSize = Number(params.get('limit') || 20);
  const pageSize = [10, 20, 50, 100].includes(requestedSize) ? requestedSize : 20;

  const [coordinators, setCoordinators] = useState<User[]>([]);

  useEffect(() => {
    userService
      ?.getCoordinators?.()
      .then((res) => setCoordinators(res || []))
      .catch(() => setCoordinators([]));
  }, []);

  const updateParam = (key: string, value: string, resetPage = false) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value);
      else next.delete(key);
      if (resetPage) next.delete('page');
      return next;
    });

  const setPage = (value: number) => updateParam('page', String(value));
  const setAppliedSearch = (value: string) => updateParam('search', value, true);

  const detailState = {
    classListReturnTo: '/customers' + (params.size ? '?' + params.toString() : ''),
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { isSubmitting, errors },
  } = useForm<FormValues>();

  const buildParams = useCallback(
    (s: string, p: number, l: number): Record<string, string | number> => {
      const next: Record<string, string | number> = {
        page: viewMode === 'board' ? 1 : p,
        limit: viewMode === 'board' ? 500 : l,
      };
      if (s) next.search = s;
      if (stageFilter) next.stage = stageFilter;
      if (schoolFilter) next.school = schoolFilter;
      if (saleFilter) next.assignedSale = saleFilter;
      if (mineFilter) next.mine = 'true';
      return next;
    },
    [viewMode, stageFilter, schoolFilter, saleFilter, mineFilter],
  );

  useEffect(() => {
    dispatch(fetchCustomers(buildParams(appliedSearch, page, pageSize)));
  }, [dispatch, appliedSearch, page, pageSize, buildParams]);

  const openCreate = () => {
    setEditing(null);
    reset({
      className: '',
      school: '',
      contactName: '',
      contactPhone: '',
      contactAddress: '',
      total: 0,
      totalMale: 0,
      totalFemale: 0,
      customerSource: '',
      assignedSale: '',
      expectedShootDate: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    reset({
      ...c,
      assignedSale: c.assignedSale?._id || undefined,
      expectedShootDate: c.expectedShootDate ? c.expectedShootDate.slice(0, 10) : undefined,
    });
    setModalOpen(true);
  };

  const onSubmit = async (data: FormValues) => {
    try {
      const payload: Record<string, unknown> = { ...data };
      if (!data.assignedSale) {
        if (editing?.assignedSale) payload.assignedSale = null;
        else delete payload.assignedSale;
      }
      if (!data.expectedShootDate) {
        if (editing?.expectedShootDate) payload.expectedShootDate = null;
        else delete payload.expectedShootDate;
      }
      if (!data.customerSource && editing && !('customerSource' in editing)) {
        delete payload.customerSource;
      }
      if (editing) {
        await customerService.update(editing._id, payload);
        toast.success('Cập nhật lớp thành công!');
      } else {
        await customerService.create(payload);
        toast.success('Thêm lớp thành công!');
      }
      setModalOpen(false);
      dispatch(fetchCustomers(buildParams(appliedSearch, page, pageSize)));
    } catch {
      toast.error('Có lỗi xảy ra, vui lòng thử lại.');
    }
  };

  const doDelete = async () => {
    if (!confirmId) return;
    try {
      await customerService.remove(confirmId);
      toast.success('Đã xoá lớp.');
      dispatch(fetchCustomers(buildParams(appliedSearch, page, pageSize)));
    } catch {
      toast.error('Xoá thất bại, vui lòng thử lại.');
    }
    setConfirmId(null);
  };

  const handleExportExcel = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Danh sách lớp học');
      sheet.columns = [
        { header: 'Tên lớp', key: 'className', width: 18 },
        { header: 'Trường', key: 'school', width: 28 },
        { header: 'Trạng thái', key: 'stage', width: 20 },
        { header: 'Sĩ số', key: 'total', width: 10 },
        { header: 'Nam', key: 'totalMale', width: 10 },
        { header: 'Nữ', key: 'totalFemale', width: 10 },
        { header: 'Người liên hệ', key: 'contactName', width: 22 },
        { header: 'SĐT', key: 'contactPhone', width: 16 },
        { header: 'Địa chỉ', key: 'contactAddress', width: 28 },
        { header: 'Sale phụ trách', key: 'sale', width: 20 },
        { header: 'Tiền cọc', key: 'deposit', width: 15 },
        { header: 'Ngày dự kiến chụp', key: 'expectedDate', width: 18 },
      ];
      for (const c of customers) {
        sheet.addRow({
          className: c.className,
          school: c.school || '',
          stage: CLASS_PIPELINE_LABELS[c.pipelineStage || 'not_started'],
          total: c.total,
          totalMale: c.totalMale ?? 0,
          totalFemale: c.totalFemale ?? 0,
          contactName: c.contactName,
          contactPhone: c.contactPhone,
          contactAddress: c.contactAddress,
          sale: c.assignedSale?.name || c.assignedSale?.username || '',
          deposit: c.depositAmount || 0,
          expectedDate: c.expectedShootDate ? formatDate(c.expectedShootDate) : '',
        });
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `danh-sach-lop-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Không thể xuất Excel.');
    }
  };

  const runSearch = () => setAppliedSearch(search);

  const pagination = {
    page,
    pageSize,
    total,
    onPageChange: setPage,
    onPageSizeChange: (size: number) => {
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set('limit', String(size));
        next.delete('page');
        return next;
      });
    },
  };

  return (
    <div className="staff-customers space-y-4">
      <PageHeader
        as="h1"
        title="Danh sách lớp học"
        description={`${total} lớp · Theo dõi quy trình chăm sóc, lịch chụp, hợp đồng và danh sách học sinh.`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border bg-card p-0.5">
              <button
                type="button"
                onClick={() => updateParam('view', 'board')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === 'board'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Kanban size={14} /> Bảng
              </button>
              <button
                type="button"
                onClick={() => updateParam('view', '')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition ${
                  viewMode === 'list'
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <List size={14} /> Danh sách
              </button>
            </div>
            <Button variant="outline" size="sm" onClick={() => void handleExportExcel()}>
              <FileSpreadsheet size={15} /> Xuất Excel
            </Button>
            {canCreateEdit && <Button onClick={openCreate}>+ Thêm lớp</Button>}
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-[240px] flex-1 max-w-sm">
          <SearchInput
            aria-label="Tìm kiếm lớp hoặc trường"
            placeholder="Tìm lớp, trường…"
            value={search}
            onChange={setSearch}
            onSearch={runSearch}
            onClear={() => {
              setSearch('');
              setAppliedSearch('');
            }}
          />
        </div>

        <select
          aria-label="Lọc theo trường"
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={schoolFilter}
          onChange={(e) => updateParam('school', e.target.value, true)}
        >
          <option value="">Tất cả trường</option>
          {schools.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <select
          aria-label="Lọc theo Sale phụ trách"
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={saleFilter}
          onChange={(e) => updateParam('assignedSale', e.target.value, true)}
        >
          <option value="">Tất cả Sale phụ trách</option>
          {coordinators.map((u) => (
            <option key={u._id} value={u._id}>
              {u.name || u.username}
            </option>
          ))}
        </select>

        <Button
          type="button"
          size="sm"
          variant={mineFilter ? 'default' : 'outline'}
          onClick={() => updateParam('mine', mineFilter ? '' : 'true', true)}
        >
          <UserCheck size={14} /> Lớp của tôi
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Bộ lọc quy trình chăm sóc">
        <button
          type="button"
          onClick={() => updateParam('stage', '', true)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            !stageFilter
              ? 'border-primary bg-primary text-primary-foreground'
              : 'bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          Tất cả
        </button>
        {CLASS_PIPELINE_STEPS.map((step) => (
          <button
            key={step.key}
            type="button"
            onClick={() => updateParam('stage', stageFilter === step.key ? '' : step.key, true)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
              stageFilter === step.key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <span>
              {step.order}. {step.label}
            </span>
            <span className="rounded-full bg-black/10 dark:bg-white/10 px-1.5 py-0.5 text-[11px] tabular-nums">
              {stageCounts[step.key] ?? 0}
            </span>
          </button>
        ))}
      </div>

      {loading ? (
        <div role="status" aria-label="Đang tải danh sách lớp">
          <TableSkeleton cols={6} />
        </div>
      ) : error ? (
        <div className="rounded-lg border bg-card p-6" role="alert">
          <p className="font-medium">Không tải được danh sách lớp.</p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => dispatch(fetchCustomers(buildParams(appliedSearch, page, pageSize)))}
          >
            Thử lại
          </Button>
        </div>
      ) : viewMode === 'board' ? (
        <div className="flex gap-3 overflow-x-auto pb-4">
          {CLASS_PIPELINE_STEPS.map((step) => {
            const colItems = customers.filter(
              (c) => (c.pipelineStage || 'not_started') === step.key,
            );
            return (
              <div
                key={step.key}
                className="flex w-[270px] shrink-0 flex-col rounded-xl border bg-muted/30 p-3"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {step.order}. {step.label}
                  </span>
                  <span className="rounded-full bg-background px-2 py-0.5 text-xs font-medium tabular-nums border">
                    {colItems.length}
                  </span>
                </div>
                <div className="space-y-2.5">
                  {colItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed py-6 text-center text-xs text-muted-foreground">
                      Chưa có lớp
                    </div>
                  ) : (
                    colItems.map((c) => (
                      <Link
                        key={c._id}
                        to={`/customers/${c._id}`}
                        state={detailState}
                        className="block rounded-lg border bg-card p-3 transition hover:border-primary/60 hover:shadow-sm"
                      >
                        <p className="font-semibold text-sm">{c.className}</p>
                        {c.school && (
                          <p className="mt-0.5 text-xs uppercase text-muted-foreground truncate">
                            {c.school}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span>{c.total} HS</span>
                          {c.expectedShootDate && <span>{formatDate(c.expectedShootDate)}</span>}
                          {(c.depositAmount || 0) > 0 && (
                            <span className="font-medium text-amber-600 dark:text-amber-400">
                              {Number(c.depositAmount).toLocaleString('vi-VN')} đ
                            </span>
                          )}
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                          <span className="truncate">
                            {c.contactName} · {c.contactPhone}
                          </span>
                          {(c.assignedSale?.name || c.assignedSale?.username) && (
                            <span className="shrink-0 font-medium text-foreground">
                              {c.assignedSale.name || c.assignedSale.username}
                            </span>
                          )}
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="min-w-0">
          <DataTable<Customer>
            data={customers}
            aria-label="Danh sách lớp học"
            className="staff-customers-table"
            keyExtractor={(c) => c._id}
            emptyTitle={appliedSearch ? 'Không tìm thấy lớp' : 'Chưa có dữ liệu'}
            emptyDescription={appliedSearch ? 'Thử từ khóa khác hoặc xóa tìm kiếm.' : undefined}
            onRowClick={(c) => navigate(`/customers/${c._id}`, { state: detailState })}
            pagination={{
              serverSide: true,
              ...pagination,
            }}
            columns={[
              {
                key: 'className',
                header: 'Tên lớp',
                render: (c) => (
                  <Link
                    to={`/customers/${c._id}`}
                    state={detailState}
                    className="font-medium text-primary hover:underline"
                  >
                    {c.className}
                  </Link>
                ),
              },
              {
                key: 'school',
                header: 'Trường',
                render: (c) => <span>{c.school}</span>,
              },
              {
                key: 'stage',
                header: 'Quy trình',
                render: (c) => {
                  const stage = (c.pipelineStage || 'not_started') as ClassPipelineStage;
                  return (
                    <Badge
                      variant="outline"
                      className={`border-transparent ${STAGE_BADGE_CLASSES[stage]}`}
                    >
                      {CLASS_PIPELINE_LABELS[stage]}
                    </Badge>
                  );
                },
              },
              {
                key: 'contactName',
                header: 'Liên hệ',
                render: (c) => <span>{c.contactName}</span>,
              },
              {
                key: 'contactPhone',
                header: 'SĐT',
                className: 'whitespace-nowrap',
                render: (c) => <span>{c.contactPhone}</span>,
              },
              {
                key: 'contactAddress',
                header: 'Địa chỉ',
                render: (c) => <span>{c.contactAddress}</span>,
              },
              {
                key: 'total',
                header: 'Sĩ số',
                align: 'right',
                render: (c) => <span>{c.total}</span>,
              },
              {
                key: 'gender',
                header: 'Nam / Nữ',
                align: 'right',
                render: (c) => (
                  <span>
                    {c.totalMale ?? 0} / {c.totalFemale ?? 0}
                  </span>
                ),
              },
              {
                key: 'notes',
                header: 'Ghi chú',
                render: (c) => (
                  <span className="block text-muted-foreground">{c.notes || '-'}</span>
                ),
              },
              {
                key: 'actions',
                header: 'Thao tác',
                align: 'right',
                className: 'whitespace-nowrap',
                render: (c) => (
                  <span className="staff-row-actions">
                    <Link
                      to={`/customers/${c._id}`}
                      state={detailState}
                      className="staff-row-action font-medium text-primary hover:underline"
                      aria-label={`Chi tiết lớp ${classDescription(c)}`}
                    >
                      Chi tiết
                    </Link>
                    <Button
                      variant="link"
                      size="sm"
                      className="staff-row-action"
                      aria-label={`Sửa lớp ${classDescription(c)}`}
                      disabled={!canCreateEdit}
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(c);
                      }}
                    >
                      Sửa
                    </Button>
                    <Button
                      variant="link"
                      size="sm"
                      className="staff-row-action text-destructive"
                      aria-label={`Xoá lớp ${classDescription(c)}`}
                      disabled={!canDelete}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmId(c._id);
                      }}
                    >
                      Xoá
                    </Button>
                  </span>
                ),
              } satisfies Column<Customer>,
            ]}
          />
        </div>
      )}

      <ConfirmDialog
        open={!!confirmId}
        onOpenChange={(o) => !o && setConfirmId(null)}
        title="Xác nhận xoá"
        message="Bạn có chắc muốn xoá lớp này?"
        onConfirm={doDelete}
      />

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Sửa lớp' : 'Thêm lớp mới'}
        description="Nhập thông tin lớp và người liên hệ. Các trường có dấu * là bắt buộc."
      >
        <form
          onSubmit={handleSubmit(onSubmit)}
          aria-busy={isSubmitting}
          className="staff-customer-form space-y-4"
        >
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-4">
            <FormField
              label="Tên lớp"
              required
              htmlFor="className"
              error={errors.className?.message}
              className="col-span-2"
            >
              <Input
                id="className"
                {...register('className', { required: 'Vui lòng nhập tên lớp' })}
              />
            </FormField>
            <FormField
              label="Trường"
              required
              htmlFor="school"
              error={errors.school?.message}
              className="col-span-2 sm:col-span-4"
            >
              <Input
                id="school"
                list="school-options"
                {...register('school', { required: 'Vui lòng nhập trường' })}
              />
              <datalist id="school-options">
                {schools.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </FormField>
            <FormField
              label="Sĩ số"
              required
              htmlFor="total"
              error={errors.total?.message}
              className="col-span-2"
            >
              <Input
                id="total"
                type="number"
                {...register('total', { valueAsNumber: true, required: 'Vui lòng nhập sĩ số' })}
              />
            </FormField>
            <FormField
              label="Số nam"
              required
              htmlFor="totalMale"
              error={errors.totalMale?.message}
              className="sm:col-span-2"
            >
              <Input
                id="totalMale"
                type="number"
                min={0}
                {...register('totalMale', {
                  valueAsNumber: true,
                  required: 'Vui lòng nhập số nam',
                })}
              />
            </FormField>
            <FormField
              label="Số nữ"
              required
              htmlFor="totalFemale"
              error={errors.totalFemale?.message}
              className="sm:col-span-2"
            >
              <Input
                id="totalFemale"
                type="number"
                min={0}
                {...register('totalFemale', {
                  valueAsNumber: true,
                  required: 'Vui lòng nhập số nữ',
                })}
              />
            </FormField>
            <FormField
              label="Người liên hệ"
              required
              htmlFor="contactName"
              error={errors.contactName?.message}
              className="col-span-2 sm:col-span-3"
            >
              <Input
                id="contactName"
                {...register('contactName', { required: 'Vui lòng nhập người liên hệ' })}
              />
            </FormField>
            <FormField
              label="Số điện thoại (người liên hệ)"
              required
              htmlFor="contactPhone"
              error={errors.contactPhone?.message}
              className="col-span-2 sm:col-span-3"
            >
              <Input
                id="contactPhone"
                {...register('contactPhone', {
                  required: 'Vui lòng nhập số điện thoại',
                  pattern: {
                    value: /^[0-9+\-\s()]{8,}$/,
                    message: 'Số điện thoại không hợp lệ',
                  },
                })}
              />
            </FormField>
            <FormField
              label="Địa chỉ (người liên hệ)"
              required
              htmlFor="contactAddress"
              error={errors.contactAddress?.message}
              className="col-span-2 sm:col-span-6"
            >
              <Input
                id="contactAddress"
                {...register('contactAddress', { required: 'Vui lòng nhập địa chỉ' })}
              />
            </FormField>
            <FormField
              label="Nguồn khách"
              htmlFor="customerSource"
              className="col-span-2 sm:col-span-3"
            >
              <Input
                id="customerSource"
                placeholder="VD: Facebook, giới thiệu, khách cũ..."
                {...register('customerSource')}
              />
            </FormField>
            <FormField
              label="Sale phụ trách"
              htmlFor="assignedSale"
              className="col-span-2 sm:col-span-3"
            >
              <select
                id="assignedSale"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                {...register('assignedSale')}
              >
                <option value="">Chưa có</option>
                {coordinators.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name || u.username}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField
              label="Ngày dự kiến chụp"
              htmlFor="expectedShootDate"
              className="col-span-2 sm:col-span-6"
            >
              <Controller
                name="expectedShootDate"
                control={control}
                render={({ field }) => (
                  <DatePicker
                    id="expectedShootDate"
                    value={field.value || ''}
                    onChange={field.onChange}
                    placeholder="Chọn ngày dự kiến chụp..."
                  />
                )}
              />
            </FormField>
            <FormField label="Ghi chú" htmlFor="notes" className="col-span-2 sm:col-span-6">
              <Textarea id="notes" rows={2} {...register('notes')} />
            </FormField>
          </div>
          <div className="staff-modal-footer flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Đang lưu…' : 'Lưu'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default CustomersPage;
