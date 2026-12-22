import { Controller } from 'react-hook-form';
import type { Control, FieldErrors, UseFormRegister } from 'react-hook-form';
import type { CostumeType, PrintGiftConfig } from '../types';
import { PrintGiftFields } from './PrintGiftFields';
import type { PackageFormValues } from './packageFormValues';
import {
  Checkbox,
  FormField,
  Input,
  Label,
  MultiSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui';

const NO_DURATION = '__none__';

const parseOptionalNumber = (value: unknown) => {
  if (value === '' || value === null || value === undefined) return undefined;
  const num = Number(value);
  return Number.isNaN(num) ? Number.NaN : num;
};

interface PackageInfoFieldsProps {
  register: UseFormRegister<PackageFormValues>;
  control: Control<PackageFormValues>;
  errors: FieldErrors<PackageFormValues>;
  allCostumes: CostumeType[];
  selectedCostumes: string[];
  onCostumesChange: (value: string[]) => void;
  printGift: PrintGiftConfig;
  onPrintGiftChange: (value: PrintGiftConfig) => void;
  disabled?: boolean;
}

/** Các trường thông tin chung của gói kỷ yếu (giá, cọc, thời lượng, ekip, trang phục, quà in). */
export function PackageInfoFields({
  register,
  control,
  errors,
  allCostumes,
  selectedCostumes,
  onCostumesChange,
  printGift,
  onPrintGiftChange,
  disabled,
}: PackageInfoFieldsProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <FormField
        label="Tên gói"
        required
        htmlFor="pkgName"
        error={errors.name ? 'Vui lòng nhập tên gói.' : undefined}
        className="sm:col-span-2"
      >
        <Input
          id="pkgName"
          placeholder="VD: Gói cơ bản, Gói nâng cao..."
          {...register('name', { required: true, validate: (v) => v.trim().length > 0 })}
        />
      </FormField>
      <FormField
        label="Giá/thành viên (₫)"
        required
        htmlFor="price"
        error={errors.pricePerMember ? 'Vui lòng nhập giá/thành viên hợp lệ.' : undefined}
      >
        <Input
          id="price"
          type="number"
          min={0}
          placeholder="VD: 150000"
          {...register('pricePerMember', {
            required: true,
            valueAsNumber: true,
            min: 0,
            validate: (v) => Number.isFinite(v) && v >= 0,
          })}
        />
      </FormField>
      <FormField
        label="Tiền cọc (%)"
        htmlFor="package-deposit-percent"
        hint="Tính theo tổng giá gói khi khách đặt."
        error={errors.depositPercent ? 'Tiền cọc phải là số nguyên từ 1 đến 100%.' : undefined}
      >
        <Input
          id="package-deposit-percent"
          type="number"
          min={1}
          max={100}
          step={1}
          {...register('depositPercent', {
            required: true,
            valueAsNumber: true,
            min: 1,
            max: 100,
            validate: Number.isSafeInteger,
          })}
        />
      </FormField>
      <FormField
        label="Giữ lịch chờ cọc (giờ)"
        htmlFor="package-hold-hours"
        hint="Tính từ lúc duyệt; hết hạn chưa đủ cọc sẽ tự hủy."
        error={
          errors.depositHoldHours
            ? 'Thời gian giữ lịch phải là số nguyên từ 1 đến 168 giờ.'
            : undefined
        }
      >
        <Input
          id="package-hold-hours"
          type="number"
          min={1}
          max={168}
          step={1}
          {...register('depositHoldHours', {
            required: true,
            valueAsNumber: true,
            min: 1,
            max: 168,
            validate: Number.isSafeInteger,
          })}
        />
      </FormField>
      <FormField label="Thời gian" htmlFor="package-duration">
        <Controller
          name="duration"
          control={control}
          render={({ field }) => (
            <Select
              value={field.value || NO_DURATION}
              onValueChange={(v) => field.onChange(v === NO_DURATION ? undefined : v)}
            >
              <SelectTrigger id="package-duration">
                <SelectValue placeholder="-- Không xác định --" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_DURATION}>-- Không xác định --</SelectItem>
                <SelectItem value="half_day">1/2 ngày</SelectItem>
                <SelectItem value="two_thirds_day">2/3 ngày</SelectItem>
                <SelectItem value="full_day">1 ngày</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
      <FormField
        label="Ekip (số học sinh / 1 thợ)"
        htmlFor="studentsPerCrew"
        error={
          errors.studentsPerCrew
            ? 'Số học sinh / 1 thợ phải là số nguyên từ 1 đến 1000.'
            : undefined
        }
      >
        <Input
          id="studentsPerCrew"
          type="number"
          min={1}
          max={1000}
          step={1}
          placeholder="Ví dụ: 20"
          {...register('studentsPerCrew', {
            setValueAs: parseOptionalNumber,
            validate: (v) => v === undefined || (Number.isSafeInteger(v) && v >= 1 && v <= 1000),
          })}
        />
      </FormField>
      <FormField label="Trang phục" htmlFor="package-costumes">
        <MultiSelect
          id="package-costumes"
          options={allCostumes.map((c) => ({
            value: c._id,
            label: c.name + (c.description ? ` — ${c.description}` : ''),
          }))}
          value={selectedCostumes}
          onChange={onCostumesChange}
          placeholder={
            allCostumes.length === 0 ? 'Chưa có loại trang phục nào' : 'Chọn loại trang phục...'
          }
          disabled={allCostumes.length === 0}
        />
      </FormField>
      <FormField label="Chỉnh sửa ảnh" htmlFor="package-editing">
        <Controller
          name="editingScope"
          control={control}
          render={({ field }) => (
            <Select value={field.value ?? 'full'} onValueChange={field.onChange}>
              <SelectTrigger id="package-editing">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full">Toàn bộ file</SelectItem>
                <SelectItem value="partial">Một phần</SelectItem>
              </SelectContent>
            </Select>
          )}
        />
      </FormField>
      <FormField
        label="Trả file sau tối đa (ngày)"
        htmlFor="deliveryDays"
        error={errors.deliveryDays ? 'Số ngày trả file phải là số nguyên từ 0 đến 365.' : undefined}
      >
        <Input
          id="deliveryDays"
          type="number"
          min={0}
          max={365}
          step={1}
          placeholder="VD: 7"
          {...register('deliveryDays', {
            setValueAs: parseOptionalNumber,
            validate: (v) => v === undefined || (Number.isSafeInteger(v) && v >= 0 && v <= 365),
          })}
        />
      </FormField>
      <FormField label="Mô tả thêm" htmlFor="pkgDesc" className="sm:col-span-2">
        <Textarea
          id="pkgDesc"
          rows={2}
          placeholder="Thông tin bổ sung..."
          {...register('description')}
        />
      </FormField>
      <div className="sm:col-span-2">
        <PrintGiftFields value={printGift} onChange={onPrintGiftChange} disabled={disabled} />
      </div>
      <div className="sm:col-span-2">
        <Controller
          name="isPopular"
          control={control}
          render={({ field }) => (
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <Checkbox checked={!!field.value} onCheckedChange={(v) => field.onChange(!!v)} />
              <Label className="cursor-pointer">
                Đánh dấu là gói <strong>phổ biến</strong> (hiển thị nổi bật trên trang giới thiệu)
              </Label>
            </label>
          )}
        />
      </div>
    </div>
  );
}
