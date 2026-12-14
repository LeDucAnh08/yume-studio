import { useCallback, useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { Eye, EyeOff, ImageIcon, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { toast } from 'react-toastify';
import {
  Badge,
  Button,
  Checkbox,
  ConfirmDialog,
  FormField,
  Input,
  Label,
  Modal,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@/components/ui';
import {
  printApiError,
  printService,
  type PrintCatalogData,
  type PrintCatalogKind,
  type PrintCatalogOption,
  type PrintProductOption,
} from '@/services/printService';

const TAB_META: Array<{ kind: PrintCatalogKind; label: string; itemLabel: string }> = [
  { kind: 'materials', label: 'Chất liệu in', itemLabel: 'chất liệu in' },
  { kind: 'sizes', label: 'Kích thước', itemLabel: 'kích thước' },
  { kind: 'frames', label: 'Viền / khung', itemLabel: 'viền/khung' },
  { kind: 'glasses', label: 'Lớp kính ép', itemLabel: 'lớp kính ép' },
  { kind: 'products', label: 'Sản phẩm in', itemLabel: 'sản phẩm in' },
];

const money = (value: number) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;
const EMPTY_SELECT = '__none__';

interface CatalogFormState {
  id?: string;
  name: string;
  description: string;
  imageUrl: string;
  price: number;
  widthCm: string;
  heightCm: string;
  defaultMaterial: string;
  defaultSize: string;
  defaultFrame: string;
  defaultGlass: string;
  displayOrder: number;
  active: boolean;
}

const emptyForm = (): CatalogFormState => ({
  name: '',
  description: '',
  imageUrl: '',
  price: 0,
  widthCm: '',
  heightCm: '',
  defaultMaterial: '',
  defaultSize: '',
  defaultFrame: '',
  defaultGlass: '',
  displayOrder: 0,
  active: true,
});

export default function AdminPrintCatalogPage() {
  const [kind, setKind] = useState<PrintCatalogKind>('materials');
  const [catalog, setCatalog] = useState<PrintCatalogData>({
    materials: [],
    sizes: [],
    frames: [],
    glasses: [],
    products: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<CatalogFormState>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: PrintCatalogKind;
    id: string;
    name: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await printService.getCatalog(true);
      setCatalog(data);
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tải danh mục sản phẩm in.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const currentMeta = TAB_META.find((t) => t.kind === kind) || TAB_META[0];
  const currentList = catalog[kind] || [];

  const openCreate = () => {
    setForm({
      ...emptyForm(),
      displayOrder: (currentList.length + 1) * 10,
    });
    setModalOpen(true);
  };

  const openEditOption = (item: PrintCatalogOption) => {
    setForm({
      id: item._id,
      name: item.name,
      description: '',
      imageUrl: item.imageUrl || '',
      price: item.extraPrice ?? 0,
      widthCm: item.widthCm !== undefined ? String(item.widthCm) : '',
      heightCm: item.heightCm !== undefined ? String(item.heightCm) : '',
      defaultMaterial: '',
      defaultSize: '',
      defaultFrame: '',
      defaultGlass: '',
      displayOrder: item.displayOrder ?? 0,
      active: item.active !== false,
    });
    setModalOpen(true);
  };

  const openEditProduct = (item: PrintProductOption) => {
    setForm({
      id: item._id,
      name: item.name,
      description: item.description || '',
      imageUrl: item.imageUrl || '',
      price: item.basePrice ?? 0,
      widthCm: '',
      heightCm: '',
      defaultMaterial: item.defaultMaterial || '',
      defaultSize: item.defaultSize || '',
      defaultFrame: item.defaultFrame || '',
      defaultGlass: item.defaultGlass || '',
      displayOrder: item.displayOrder ?? 0,
      active: item.active !== false,
    });
    setModalOpen(true);
  };

  const handleImageUpload = async (file?: File) => {
    if (!file) return;
    setUploadingImage(true);
    try {
      const res = await printService.uploadCatalogImage(file);
      setForm((prev) => ({ ...prev, imageUrl: res.url }));
      toast.success('Đã tải ảnh minh họa.');
    } catch (err) {
      toast.error(printApiError(err, 'Không thể tải ảnh minh họa.'));
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name.trim()) {
      toast.error('Vui lòng nhập tên lựa chọn.');
      return;
    }
    if (!Number.isFinite(Number(form.price)) || Number(form.price) < 0) {
      toast.error('Giá cộng thêm không hợp lệ.');
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> =
        kind === 'products'
          ? {
              name: form.name.trim(),
              description: form.description.trim(),
              imageUrl: form.imageUrl.trim(),
              basePrice: Math.round(Number(form.price)),
              defaultMaterial: form.defaultMaterial || null,
              defaultSize: form.defaultSize || null,
              defaultFrame: form.defaultFrame || null,
              defaultGlass: form.defaultGlass || null,
              displayOrder: Number(form.displayOrder) || 0,
              active: form.active,
            }
          : {
              name: form.name.trim(),
              imageUrl: form.imageUrl.trim(),
              extraPrice: Math.round(Number(form.price)),
              displayOrder: Number(form.displayOrder) || 0,
              active: form.active,
              ...(kind === 'sizes'
                ? {
                    widthCm: form.widthCm ? Number(form.widthCm) : undefined,
                    heightCm: form.heightCm ? Number(form.heightCm) : undefined,
                  }
                : {}),
            };

      if (form.id) {
        await printService.updateCatalogItem(kind, form.id, body);
        toast.success(`Đã cập nhật ${currentMeta.itemLabel}.`);
      } else {
        await printService.createCatalogItem(kind, body);
        toast.success(`Đã thêm ${currentMeta.itemLabel}.`);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể lưu lựa chọn in ảnh.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (item: PrintCatalogOption | PrintProductOption) => {
    try {
      await printService.updateCatalogItem(kind, item._id, { active: !item.active });
      toast.success(!item.active ? 'Đã bật hiển thị lựa chọn.' : 'Đã ẩn lựa chọn.');
      await load();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể đổi trạng thái hiển thị.'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await printService.deleteCatalogItem(deleteTarget.kind, deleteTarget.id);
      toast.success('Đã xóa mềm lựa chọn khỏi danh mục.');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(printApiError(err, 'Không thể xóa lựa chọn.'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        as="h1"
        title="Danh mục sản phẩm in ảnh"
        description="Quản lý chất liệu in, kích thước, viền/khung, lớp kính ép và sản phẩm mẫu"
        action={
          <Button variant="gradient" onClick={openCreate}>
            <Plus size={16} aria-hidden="true" /> Thêm {currentMeta.itemLabel}
          </Button>
        }
      />

      <Tabs.Root value={kind} onValueChange={(v) => setKind(v as PrintCatalogKind)}>
        <Tabs.List
          aria-label="Nhóm cấu hình in ảnh"
          className="flex flex-wrap gap-2 border-b border-border pb-3"
        >
          {TAB_META.map((tab) => (
            <Tabs.Trigger
              key={tab.kind}
              value={tab.kind}
              className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                kind === tab.kind
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-muted/60 text-muted-foreground hover:bg-muted'
              }`}
            >
              {tab.label} ({catalog[tab.kind]?.length || 0})
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <div className="mt-4">
          {loading ? (
            <p className="text-sm text-muted-foreground">Đang tải danh mục in ảnh…</p>
          ) : currentList.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              Chưa có {currentMeta.itemLabel} nào. Nhấn &ldquo;Thêm {currentMeta.itemLabel}&rdquo;
              để tạo mới.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-left text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Hình minh họa</th>
                    <th className="px-4 py-3">Tên lựa chọn</th>
                    {kind === 'sizes' && <th className="px-4 py-3">Kích thước (cm)</th>}
                    {kind === 'products' && <th className="px-4 py-3">Mô tả</th>}
                    <th className="px-4 py-3">
                      {kind === 'products' ? 'Giá cơ bản' : 'Giá cộng thêm'}
                    </th>
                    <th className="px-4 py-3">Thứ tự</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {currentList.map((item) => {
                    const optionItem = item as PrintCatalogOption;
                    const productItem = item as PrintProductOption;
                    const price =
                      kind === 'products' ? productItem.basePrice : optionItem.extraPrice;
                    return (
                      <tr key={item._id} className="hover:bg-muted/20">
                        <td className="px-4 py-3">
                          <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-lg border bg-muted">
                            {item.imageUrl ? (
                              <img
                                src={item.imageUrl}
                                alt={item.name}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <ImageIcon size={18} className="text-muted-foreground" />
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-medium">{item.name}</td>
                        {kind === 'sizes' && (
                          <td className="px-4 py-3 text-muted-foreground">
                            {optionItem.widthCm && optionItem.heightCm
                              ? `${optionItem.widthCm} × ${optionItem.heightCm} cm`
                              : '—'}
                          </td>
                        )}
                        {kind === 'products' && (
                          <td className="max-w-xs truncate px-4 py-3 text-muted-foreground">
                            {productItem.description || '—'}
                          </td>
                        )}
                        <td className="px-4 py-3 font-medium text-emerald-700">{money(price)}</td>
                        <td className="px-4 py-3">{item.displayOrder}</td>
                        <td className="px-4 py-3">
                          <Badge variant={item.active ? 'default' : 'secondary'}>
                            {item.active ? 'Đang sử dụng' : 'Ngừng sử dụng'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                kind === 'products'
                                  ? openEditProduct(productItem)
                                  : openEditOption(optionItem)
                              }
                            >
                              <Pencil size={14} /> Sửa
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void toggleActive(item)}
                            >
                              {item.active ? (
                                <>
                                  <EyeOff size={14} /> Ẩn
                                </>
                              ) : (
                                <>
                                  <Eye size={14} /> Hiện
                                </>
                              )}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              onClick={() =>
                                setDeleteTarget({ kind, id: item._id, name: item.name })
                              }
                            >
                              <Trash2 size={14} /> Xóa
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Tabs.Root>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={`${form.id ? 'Cập nhật' : 'Thêm'} ${currentMeta.itemLabel}`}
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <FormField label="Tên lựa chọn *" htmlFor="print-opt-name">
            <Input
              id="print-opt-name"
              required
              value={form.name}
              onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="VD: Ảnh giấy lụa, 13x18, Khung gỗ..."
            />
          </FormField>

          {kind === 'products' && (
            <FormField label="Mô tả sản phẩm in" htmlFor="print-opt-desc">
              <Textarea
                id="print-opt-desc"
                rows={2}
                value={form.description}
                onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
              />
            </FormField>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              label={kind === 'products' ? 'Giá cơ bản (VNĐ)' : 'Giá cộng thêm (VNĐ)'}
              htmlFor="print-opt-price"
            >
              <Input
                id="print-opt-price"
                type="number"
                min={0}
                step={1000}
                value={form.price}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, price: Number(e.target.value) || 0 }))
                }
              />
            </FormField>

            <FormField label="Thứ tự hiển thị" htmlFor="print-opt-order">
              <Input
                id="print-opt-order"
                type="number"
                value={form.displayOrder}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, displayOrder: Number(e.target.value) || 0 }))
                }
              />
            </FormField>
          </div>

          {kind === 'sizes' && (
            <div className="grid grid-cols-2 gap-4">
              <FormField label="Chiều rộng (cm)" htmlFor="print-size-w">
                <Input
                  id="print-size-w"
                  type="number"
                  min={1}
                  step="0.5"
                  value={form.widthCm}
                  onChange={(e) => setForm((prev) => ({ ...prev, widthCm: e.target.value }))}
                />
              </FormField>
              <FormField label="Chiều cao (cm)" htmlFor="print-size-h">
                <Input
                  id="print-size-h"
                  type="number"
                  min={1}
                  step="0.5"
                  value={form.heightCm}
                  onChange={(e) => setForm((prev) => ({ ...prev, heightCm: e.target.value }))}
                />
              </FormField>
            </div>
          )}

          {kind === 'products' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Chất liệu mặc định" htmlFor="prod-mat">
                <Select
                  value={form.defaultMaterial || EMPTY_SELECT}
                  onValueChange={(v) =>
                    setForm((prev) => ({ ...prev, defaultMaterial: v === EMPTY_SELECT ? '' : v }))
                  }
                >
                  <SelectTrigger id="prod-mat">
                    <SelectValue placeholder="Không cố định" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT}>Không cố định</SelectItem>
                    {catalog.materials.map((m) => (
                      <SelectItem key={m._id} value={m._id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Kích thước mặc định" htmlFor="prod-size">
                <Select
                  value={form.defaultSize || EMPTY_SELECT}
                  onValueChange={(v) =>
                    setForm((prev) => ({ ...prev, defaultSize: v === EMPTY_SELECT ? '' : v }))
                  }
                >
                  <SelectTrigger id="prod-size">
                    <SelectValue placeholder="Không cố định" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT}>Không cố định</SelectItem>
                    {catalog.sizes.map((s) => (
                      <SelectItem key={s._id} value={s._id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Khung mặc định" htmlFor="prod-frame">
                <Select
                  value={form.defaultFrame || EMPTY_SELECT}
                  onValueChange={(v) =>
                    setForm((prev) => ({ ...prev, defaultFrame: v === EMPTY_SELECT ? '' : v }))
                  }
                >
                  <SelectTrigger id="prod-frame">
                    <SelectValue placeholder="Không cố định" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT}>Không cố định</SelectItem>
                    {catalog.frames.map((f) => (
                      <SelectItem key={f._id} value={f._id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label="Kính ép mặc định" htmlFor="prod-glass">
                <Select
                  value={form.defaultGlass || EMPTY_SELECT}
                  onValueChange={(v) =>
                    setForm((prev) => ({ ...prev, defaultGlass: v === EMPTY_SELECT ? '' : v }))
                  }
                >
                  <SelectTrigger id="prod-glass">
                    <SelectValue placeholder="Không cố định" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT}>Không cố định</SelectItem>
                    {catalog.glasses.map((g) => (
                      <SelectItem key={g._id} value={g._id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
            </div>
          )}

          <FormField label="Hình ảnh minh họa" htmlFor="print-opt-image">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="print-opt-image"
                value={form.imageUrl}
                onChange={(e) => setForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                placeholder="/api/media/print-catalog/..."
                className="flex-1"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                <Upload size={14} />
                <span>{uploadingImage ? 'Đang tải…' : 'Tải ảnh'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingImage}
                  onChange={(e) => void handleImageUpload(e.target.files?.[0])}
                />
              </label>
            </div>
          </FormField>

          <label className="flex cursor-pointer items-center gap-2">
            <Checkbox
              checked={form.active}
              onCheckedChange={(v) => setForm((prev) => ({ ...prev, active: !!v }))}
            />
            <Label className="cursor-pointer">Đang sử dụng (hiển thị cho khách chọn)</Label>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" variant="gradient" disabled={saving}>
              {saving ? 'Đang lưu…' : 'Lưu thay đổi'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Xác nhận xóa mềm"
        message={`Bạn có chắc muốn xóa mềm lựa chọn "${deleteTarget?.name || ''}"? Các đơn in cũ vẫn giữ nguyên snapshot tên và giá đã đặt.`}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
