import { useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, LoaderCircle, Upload } from 'lucide-react';
import { Button, FormField, Input, PageHeader, Textarea } from './ui';
import type { BookingDraft } from '../services/bookingDraft';
import type { Package } from '../types';
import { formatCurrency } from '../utils/format';
import { stopSalePreparation } from '../services/saleProposalService';

interface Props {
  backTo: string;
  clientName: string;
  editing: boolean;
  draft: BookingDraft;
  packages: Package[];
  selectedPackage?: Package;
  loadingPackages: boolean;
  packageError: string;
  errors: Record<string, string | undefined>;
  submitError: string;
  submitting: boolean;
  shootingHours?: number;
  minimumTime: string;
  minimumShootDay: string;
  packageAccepted: boolean;
  onPackageAccepted: (accepted: boolean) => void;
  updateDraft: (patch: Partial<BookingDraft>) => void;
  onStartChange: (value: string) => void;
  onSubmit: () => void;
  onReloadPackages: () => void;
  studentTable: ReactNode;
  excelBusy: boolean;
  excelError: string;
  excelStatus: string;
  onImportStudents: (file: File) => void;
  onDownloadTemplate: () => void;
}

export default function AdminYearbookOrderForm({
  backTo,
  clientName,
  editing,
  draft,
  packages,
  selectedPackage,
  loadingPackages,
  packageError,
  errors,
  submitError,
  submitting,
  shootingHours,
  minimumTime,
  minimumShootDay,
  packageAccepted,
  onPackageAccepted,
  updateDraft,
  onStartChange,
  onSubmit,
  onReloadPackages,
  studentTable,
  excelBusy,
  excelError,
  excelStatus,
  onImportStudents,
  onDownloadTemplate,
}: Props) {
  const fileInput = useRef<HTMLInputElement>(null);
  const members = Number(draft.members);
  const total =
    selectedPackage && Number.isInteger(members) && members >= 1 && members <= 1000
      ? selectedPackage.pricePerMember * members
      : null;
  const depositPercent = selectedPackage?.depositPercent ?? 30;
  const fields = [
    { key: 'className', label: 'Lớp / nhóm', required: true, maxLength: 120 },
    { key: 'school', label: 'Trường', required: false, maxLength: 160 },
    { key: 'contactName', label: 'Họ tên người liên hệ', required: true, maxLength: 100 },
    { key: 'phone', label: 'Số điện thoại', required: true, maxLength: 25, type: 'tel' },
    { key: 'members', label: 'Số thành viên dự kiến', required: true, maxLength: 4 },
  ] as const;
  const selectClass =
    'min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <section className="min-w-0 space-y-5">
      <Link
        to={backTo}
        onClick={stopSalePreparation}
        className="app-back-link inline-flex items-center gap-2 text-sm text-muted-foreground"
      >
        <ArrowLeft size={16} aria-hidden="true" />{' '}
        {editing ? 'Quay lại yêu cầu' : 'Quay lại đơn chụp ảnh'}
      </Link>
      <PageHeader
        as="h1"
        title={editing ? 'Chỉnh sửa yêu cầu chụp kỉ yếu' : 'Tạo đơn chụp kỉ yếu'}
        description={`Soạn yêu cầu cho khách hàng ${clientName}.`}
      />
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <fieldset
          disabled={submitting}
          className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_320px]"
        >
          <legend className="sr-only">Thông tin đơn chụp kỉ yếu</legend>
          <div className="min-w-0 space-y-5">
            <section
              className="space-y-4 rounded-xl border bg-card p-5"
              aria-labelledby="admin-package-title"
            >
              <h2 id="admin-package-title" className="font-semibold">
                Gói chụp
              </h2>
              {packageError && (
                <div role="alert" className="space-y-2 text-sm text-destructive">
                  <p>{packageError}</p>
                  <Button type="button" variant="outline" onClick={onReloadPackages}>
                    Tải lại gói chụp
                  </Button>
                </div>
              )}
              <FormField label="Gói dịch vụ" htmlFor="packageId" required error={errors.packageId}>
                <select
                  id="packageId"
                  className={selectClass}
                  value={draft.packageId}
                  disabled={loadingPackages}
                  onChange={(event) => updateDraft({ packageId: event.target.value })}
                >
                  <option value="">
                    {loadingPackages ? 'Đang tải gói chụp…' : 'Chọn gói chụp kỉ yếu'}
                  </option>
                  {packages.map((item) => (
                    <option key={item._id} value={item._id}>
                      {item.name} · {formatCurrency(item.pricePerMember)}/người
                    </option>
                  ))}
                </select>
              </FormField>
              {selectedPackage && (
                <div className="space-y-2 text-sm text-muted-foreground">
                  {selectedPackage.description && <p>{selectedPackage.description}</p>}
                  {shootingHours && <p>Thời lượng {shootingHours} giờ.</p>}
                  {!!selectedPackage.costumes?.length && (
                    <p>
                      Trang phục đi kèm ·{' '}
                      {selectedPackage.costumes.map((item) => item.name).join(', ')}
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer font-medium text-foreground">
                      Giá và điều kiện dịch vụ
                    </summary>
                    <div className="mt-3 space-y-2 whitespace-pre-wrap">
                      {selectedPackage.details?.priceNotes && (
                        <p>{selectedPackage.details.priceNotes}</p>
                      )}
                      <p>
                        {selectedPackage.details?.depositPolicy ||
                          `Cọc ${depositPercent}%, hạn cọc ${selectedPackage.depositHoldHours ?? 24} giờ sau khi studio duyệt, tối đa đến giờ chụp.`}
                      </p>
                      {selectedPackage.details?.cancellationPolicy && (
                        <p>{selectedPackage.details.cancellationPolicy}</p>
                      )}
                      {selectedPackage.details?.exclusions?.map((item, index) => (
                        <p key={index}>{item}</p>
                      ))}
                    </div>
                  </details>
                </div>
              )}
            </section>
            <section
              className="space-y-4 rounded-xl border bg-card p-5"
              aria-labelledby="admin-class-title"
            >
              <h2 id="admin-class-title" className="font-semibold">
                Lớp và người liên hệ
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                {fields.map(({ key, label, required, maxLength, ...field }) => (
                  <FormField
                    key={key}
                    label={label}
                    htmlFor={key}
                    required={required}
                    error={errors[key]}
                  >
                    <Input
                      id={key}
                      required={required}
                      maxLength={maxLength}
                      {...field}
                      value={draft[key]}
                      inputMode={
                        key === 'members' ? 'numeric' : key === 'phone' ? 'tel' : undefined
                      }
                      onChange={(event) => updateDraft({ [key]: event.target.value })}
                    />
                  </FormField>
                ))}
              </div>
            </section>
            <section
              className="space-y-4 rounded-xl border bg-card p-5"
              aria-labelledby="admin-schedule-title"
            >
              <h2 id="admin-schedule-title" className="font-semibold">
                Lịch chụp dự kiến
              </h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label={shootingHours ? 'Ngày chụp' : 'Ngày và giờ bắt đầu'}
                  htmlFor="startAt"
                  required
                  error={errors.startAt}
                >
                  <Input
                    id="startAt"
                    required
                    type={shootingHours ? 'date' : 'datetime-local'}
                    min={shootingHours ? minimumShootDay : minimumTime}
                    value={shootingHours ? draft.startAt.slice(0, 10) : draft.startAt}
                    onChange={(event) => onStartChange(event.target.value)}
                  />
                </FormField>
                <FormField
                  label="Ngày và giờ kết thúc"
                  htmlFor="endAt"
                  required
                  error={errors.endAt}
                >
                  <Input
                    id="endAt"
                    required
                    type="datetime-local"
                    min={draft.startAt || minimumTime}
                    readOnly={!!shootingHours}
                    value={draft.endAt}
                    onChange={(event) => updateDraft({ endAt: event.target.value })}
                  />
                </FormField>
              </div>
              {shootingHours && (
                <p className="text-sm text-muted-foreground">
                  Bắt đầu lúc 07:00 theo giờ Việt Nam. Giờ kết thúc được tính theo gói chụp.
                </p>
              )}
              <FormField label="Địa điểm chụp" htmlFor="location" required error={errors.location}>
                <Input
                  id="location"
                  required
                  maxLength={300}
                  value={draft.location}
                  onChange={(event) => updateDraft({ location: event.target.value })}
                />
              </FormField>
              <FormField label="Ghi chú" htmlFor="note" error={errors.note}>
                <Textarea
                  id="note"
                  maxLength={2000}
                  rows={3}
                  value={draft.note}
                  onChange={(event) => updateDraft({ note: event.target.value })}
                />
              </FormField>
            </section>
            <details
              className="min-w-0 rounded-xl border bg-card p-5"
              open={Object.keys(errors).some((key) => key.startsWith('student-')) || undefined}
            >
              <summary className="cursor-pointer font-semibold">Danh sách học sinh</summary>
              <div className="mt-4 min-w-0 space-y-4">
                <p className="text-sm text-muted-foreground">
                  Có thể bổ sung sau. Bấm Lưu yêu cầu để lưu các hàng đã nhập.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={excelBusy}
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload aria-hidden="true" /> Nhập Excel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={excelBusy}
                    onClick={onDownloadTemplate}
                  >
                    <Download aria-hidden="true" /> Tải file mẫu
                  </Button>
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".xlsx"
                    hidden
                    aria-label="Chọn file Excel học sinh"
                    disabled={excelBusy}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (file) onImportStudents(file);
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  File .xlsx tối đa 5 MB, dùng trang tính đầu tiên và các cột trong file mẫu. Dữ
                  liệu được điền vào hàng trống.
                </p>
                {excelError && (
                  <p role="alert" className="text-sm text-destructive">
                    {excelError}
                  </p>
                )}
                {excelStatus && (
                  <p role="status" className="text-sm text-muted-foreground">
                    {excelStatus}
                  </p>
                )}
                {studentTable}
              </div>
            </details>
          </div>
          <aside
            className="space-y-4 self-start rounded-xl border bg-card p-5 xl:sticky xl:top-5"
            aria-labelledby="admin-order-summary-title"
          >
            <h2 id="admin-order-summary-title" className="font-semibold">
              Thông tin yêu cầu
            </h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-muted-foreground">Tài khoản khách hàng</dt>
                <dd className="mt-1 font-medium">{clientName}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Gói chụp</dt>
                <dd className="mt-1">{selectedPackage?.name || 'Chưa chọn'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Đơn giá / người</dt>
                <dd>{selectedPackage ? formatCurrency(selectedPackage.pricePerMember) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3 border-t pt-3 font-semibold">
                <dt>Tổng phí</dt>
                <dd>{total !== null ? formatCurrency(total) : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Cọc {depositPercent}%</dt>
                <dd>
                  {total !== null ? formatCurrency(Math.ceil((total * depositPercent) / 100)) : '—'}
                </dd>
              </div>
            </dl>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 shrink-0 accent-primary"
                checked={packageAccepted}
                onChange={(event) => onPackageAccepted(event.target.checked)}
              />
              <span>Đã kiểm tra giá gói, tiền cọc và điều kiện để tạo đơn đặt hộ.</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Lưu yêu cầu để kiểm tra thông tin và tạo đơn chính thức trong màn chi tiết.
            </p>
            {submitError && (
              <p role="alert" className="text-sm text-destructive">
                {submitError}
              </p>
            )}
            <Button
              type="submit"
              className="w-full"
              disabled={loadingPackages || excelBusy || submitting}
            >
              {submitting && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {submitting ? 'Đang lưu…' : 'Lưu yêu cầu'}
            </Button>
          </aside>
        </fieldset>
      </form>
    </section>
  );
}
