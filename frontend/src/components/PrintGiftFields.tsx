import { useEffect, useState } from 'react';
import { Input, Label } from '@/components/ui';
import { printService, type PrintCatalogData } from '@/services/printService';
import type { PrintGiftConfig } from '@/types';

export const DEFAULT_PRINT_GIFT: PrintGiftConfig = {
  enabled: false,
  quantity: 0,
  sizeId: undefined,
  sizeName: '',
  materialId: undefined,
  materialName: '',
  includeFrame: false,
  includeGlass: false,
  allowCustomConfig: false,
  extraPrintPrice: 0,
  validDays: null,
};

interface PrintGiftFieldsProps {
  value?: PrintGiftConfig;
  onChange: (next: PrintGiftConfig) => void;
  disabled?: boolean;
}

export function PrintGiftFields({ value, onChange, disabled }: PrintGiftFieldsProps) {
  const current: PrintGiftConfig = { ...DEFAULT_PRINT_GIFT, ...(value || {}) };
  const [catalog, setCatalog] = useState<PrintCatalogData | null>(null);

  useEffect(() => {
    let active = true;
    printService
      .getCatalog(false)
      .then((data) => {
        if (active) setCatalog(data);
      })
      .catch(() => {
        if (active) setCatalog(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const update = (patch: Partial<PrintGiftConfig>) => {
    onChange({ ...current, ...patch });
  };

  return (
    <div className="space-y-3 rounded-lg border border-border/80 bg-muted/20 p-3">
      <label className="inline-flex cursor-pointer items-center gap-2 select-none">
        <input
          type="checkbox"
          className="h-4 w-4 rounded border-input accent-primary"
          checked={current.enabled}
          disabled={disabled}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        <Label className="cursor-pointer font-medium">Tặng ảnh in kèm theo gói chụp</Label>
      </label>

      {current.enabled && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="block font-medium">Số lượng ảnh in tặng</span>
            <Input
              type="number"
              min={0}
              max={500}
              disabled={disabled}
              value={current.quantity}
              onChange={(e) =>
                update({ quantity: Math.max(0, Math.round(Number(e.target.value) || 0)) })
              }
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="block font-medium">
              Phí in vượt quota (VNĐ/ảnh, 0 = theo bảng giá)
            </span>
            <Input
              type="number"
              min={0}
              step={1000}
              disabled={disabled}
              value={current.extraPrintPrice}
              onChange={(e) =>
                update({ extraPrintPrice: Math.max(0, Math.round(Number(e.target.value) || 0)) })
              }
            />
          </label>

          <label className="space-y-1 text-sm">
            <span className="block font-medium">Kích thước ảnh được tặng</span>
            <select
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              disabled={disabled}
              value={current.sizeId || ''}
              onChange={(e) => {
                const selected = catalog?.sizes.find((s) => s._id === e.target.value);
                update({
                  sizeId: e.target.value || undefined,
                  sizeName: selected?.name || '',
                });
              }}
            >
              <option value="">-- Chọn kích thước mặc định --</option>
              {(catalog?.sizes || []).map((size) => (
                <option key={size._id} value={size._id}>
                  {size.name}
                </option>
              ))}
              {current.sizeId &&
                !(catalog?.sizes || []).some((s) => s._id === current.sizeId) &&
                current.sizeName && <option value={current.sizeId}>{current.sizeName}</option>}
            </select>
          </label>

          <label className="space-y-1 text-sm">
            <span className="block font-medium">Chất liệu in được tặng</span>
            <select
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              disabled={disabled}
              value={current.materialId || ''}
              onChange={(e) => {
                const selected = catalog?.materials.find((m) => m._id === e.target.value);
                update({
                  materialId: e.target.value || undefined,
                  materialName: selected?.name || '',
                });
              }}
            >
              <option value="">-- Chọn chất liệu mặc định --</option>
              {(catalog?.materials || []).map((mat) => (
                <option key={mat._id} value={mat._id}>
                  {mat.name}
                </option>
              ))}
              {current.materialId &&
                !(catalog?.materials || []).some((m) => m._id === current.materialId) &&
                current.materialName && (
                  <option value={current.materialId}>{current.materialName}</option>
                )}
            </select>
          </label>

          <label className="space-y-1 text-sm sm:col-span-2">
            <span className="block font-medium">
              Thời hạn dùng quyền lợi (ngày sau khi hoàn tất album, để trống = không giới hạn)
            </span>
            <Input
              type="number"
              min={1}
              max={3650}
              disabled={disabled}
              value={current.validDays ?? ''}
              placeholder="VD: 30"
              onChange={(e) =>
                update({
                  validDays: e.target.value === '' ? null : Math.max(1, Number(e.target.value)),
                })
              }
            />
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input accent-primary"
              checked={current.includeFrame}
              disabled={disabled}
              onChange={(e) => update({ includeFrame: e.target.checked })}
            />
            <span>Bao gồm viền / khung</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input accent-primary"
              checked={current.includeGlass}
              disabled={disabled}
              onChange={(e) => update({ includeGlass: e.target.checked })}
            />
            <span>Bao gồm lớp kính ép</span>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-input accent-primary"
              checked={current.allowCustomConfig}
              disabled={disabled}
              onChange={(e) => update({ allowCustomConfig: e.target.checked })}
            />
            <span>Cho phép khách đổi sang chất liệu / kích thước / khung / kính khác</span>
          </label>
        </div>
      )}
    </div>
  );
}
