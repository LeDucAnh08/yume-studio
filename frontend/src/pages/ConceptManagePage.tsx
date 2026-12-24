import { useEffect, useMemo, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { ImageIcon, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  Modal,
  PageHeader,
  SearchInput,
  TableSkeleton,
} from '@/components/ui';
import type { Column } from '@/components/ui';
import { usePortfolioUnsavedChanges } from '../hooks/usePortfolioUnsavedChanges';
import { ImageCropDialog } from '../components/ImageCropDialog';
import { DEFAULT_PRINT_GIFT, PrintGiftFields } from '../components/PrintGiftFields';
import { Concept, conceptError, conceptService, money } from '../services/conceptService';
import { MAX_UPLOAD_BYTES, shrinkImage } from '../utils/shrinkImage';
import '../styles/concept-manage.css';

type ConceptForm = Omit<Concept, '_id'> & { id?: string };

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SOURCE_BYTES = 30 * 1024 * 1024;

/** Kiểm tra ảnh chọn từ máy, tự thu nhỏ nếu nặng hơn 5 MB rồi tải lên; trả về URL công khai. */
async function uploadConceptImage(file: File): Promise<string> {
  if (!IMAGE_TYPES.includes(file.type)) throw new Error('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Mỗi ảnh tối đa 30 MB.');
  const prepared = file.size > MAX_UPLOAD_BYTES ? await shrinkImage(file) : file;
  try {
    return await conceptService.uploadImage(prepared);
  } catch (error) {
    throw new Error(conceptError(error));
  }
}
/** Tỉ lệ khung ảnh bìa trên trang khách (gần khung ảnh ở trang chi tiết gói). */
const COVER_ASPECT = 1.6;
const serviceFields = [
  ['price', 'Giá concept (VND)', 1000, 100000000],
  ['durationMinutes', 'Thời lượng (phút)', 30, 600],
  ['minPeople', 'Số người tối thiểu', 1, 100],
  ['maxPeople', 'Số người tối đa', 1, 100],
  ['retouchQuota', 'Số ảnh chỉnh sửa', 1, 500],
  ['extraPhotoPrice', 'Giá mỗi ảnh thêm (VND)', 1, 100000000],
  ['costumeCount', 'Số bộ trang phục đi kèm', 0, 100],
] as const;
const emptyForm = (): ConceptForm => ({
  name: '',
  description: '',
  coverUrl: '',
  active: true,
  story: '',
  styleSummary: '',
  audience: '',
  setting: '',
  wardrobeGuidance: '',
  preparation: '',
  gallery: [],
  price: 0,
  durationMinutes: 60,
  minPeople: 1,
  maxPeople: 1,
  retouchQuota: 10,
  extraPhotoPrice: 0,
  costumeCount: 0,
  costumeTypes: [],
  printGift: { ...DEFAULT_PRINT_GIFT },
});
const editForm = ({ _id, ...value }: Concept): ConceptForm => ({
  ...emptyForm(),
  ...value,
  printGift: { ...DEFAULT_PRINT_GIFT, ...(value.printGift || {}) },
  id: _id,
});
const sections = [
  ['general', 'Thông tin chung'],
  ['introduction', 'Nội dung giới thiệu'],
  ['gallery', 'Ảnh tham khảo'],
  ['preparation', 'Hướng dẫn chuẩn bị'],
] as const;

function ConceptImage({ src, className = '' }: { src: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return (
    <div className={`concept-manage-image ${className}`}>
      {src && !failed ? (
        <img src={src} alt="" onError={() => setFailed(true)} />
      ) : (
        <ImageIcon aria-label={src ? 'Không tải được ảnh' : 'Chưa có ảnh'} />
      )}
    </div>
  );
}

export default function ConceptManagePage() {
  const [concepts, setConcepts] = useState<Concept[] | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [form, setForm] = useState<ConceptForm>(emptyForm);
  const [baseline, setBaseline] = useState<ConceptForm>(emptyForm);
  const [search, setSearch] = useState('');
  const [section, setSection] = useState('general');
  const [uploading, setUploading] = useState(false);
  const [coverError, setCoverError] = useState('');
  const [galleryError, setGalleryError] = useState('');
  const coverInput = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [inlineServices, setInlineServices] = useState(false);
  const [costumeTypes, setCostumeTypes] = useState<{ _id: string; name: string }[]>([]);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const receipt = useRef<{ signature: string; key: string } | null>(null);
  const saving = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const dirty = editorOpen && JSON.stringify(form) !== JSON.stringify(baseline);
  usePortfolioUnsavedChanges(dirty);

  const load = async () => {
    const data = await conceptService.manage();
    setConcepts(data.concepts);
    setInlineServices(data.capabilities?.conceptServicesInline === true);
    setCostumeTypes(data.costumeTypes || []);
    return data;
  };

  useEffect(() => {
    let active = true;
    conceptService
      .manage()
      .then((data) => {
        if (!active) return;
        setConcepts(data.concepts);
        setInlineServices(data.capabilities?.conceptServicesInline === true);
        setCostumeTypes(data.costumeTypes || []);
      })
      .catch((e) => {
        if (active) setLoadError(conceptError(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openEditor = (next: ConceptForm) => {
    setForm(next);
    setBaseline(next);
    setSection('general');
    setCoverError('');
    setGalleryError('');
    setError('');
    setMessage('');
    setEditorOpen(true);
  };
  const closeEditor = () => {
    setEditorOpen(false);
    setError('');
    const reset = emptyForm();
    setForm(reset);
    setBaseline(reset);
  };
  const requestClose = () => {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else closeEditor();
  };
  const change = <K extends keyof ConceptForm>(key: K, value: ConceptForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };
  const pickCover = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setCoverError('');
    if (!IMAGE_TYPES.includes(file.type)) {
      setCoverError('Chỉ nhận ảnh JPEG, PNG hoặc WebP.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setCoverError('Mỗi ảnh tối đa 30 MB.');
      return;
    }
    setCropFile(file);
  };
  const uploadCover = async (file: File) => {
    setCropFile(null);
    setCoverError('');
    setUploading(true);
    try {
      change('coverUrl', await uploadConceptImage(file));
    } catch (failure) {
      setCoverError(failure instanceof Error ? failure.message : 'Không tải được ảnh.');
    } finally {
      setUploading(false);
    }
  };
  const addGalleryImages = async (files: FileList | null) => {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    const room = 24 - (form.gallery?.length || 0);
    if (selected.length > room) {
      setGalleryError(`Chỉ thêm được tối đa ${room} ảnh nữa (tối đa 24 ảnh).`);
      return;
    }
    setGalleryError('');
    setUploading(true);
    try {
      const urls: string[] = [];
      for (const file of selected) urls.push(await uploadConceptImage(file));
      setForm((current) => ({
        ...current,
        gallery: [...(current.gallery || []), ...urls.map((url) => ({ url, caption: '' }))],
      }));
    } catch (failure) {
      setGalleryError(failure instanceof Error ? failure.message : 'Không tải được ảnh.');
    } finally {
      setUploading(false);
    }
  };
  const save = async () => {
    if (saving.current) return;
    if (!form.name.trim()) {
      setError('Vui lòng nhập tên concept.');
      setSection('general');
      requestAnimationFrame(() => nameInput.current?.focus());
      return;
    }
    if (inlineServices) {
      for (const [key, label, min, max] of serviceFields) {
        const value = form[key];
        if (
          typeof value !== 'number' ||
          !Number.isSafeInteger(value) ||
          value < min ||
          value > max
        ) {
          setError(`${label} phải là số nguyên từ ${min} đến ${max}.`);
          setSection('general');
          return;
        }
      }
      if (
        (form.minPeople ?? 1) > (form.maxPeople ?? 1)
      ) {
        setError('Số người tối thiểu không được lớn hơn số người tối đa.');
        setSection('general');
        return;
      }
      const couple = form.name.normalize('NFKC').toLocaleLowerCase('vi').includes('cặp đôi');
      if (couple && (form.minPeople !== 2 || form.maxPeople !== 2)) {
        setError('Gói Cặp đôi phải có số người tối thiểu và tối đa đều là 2.');
        setSection('general');
        return;
      }
    }
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      const signature = JSON.stringify(form);
      if (receipt.current?.signature !== signature)
        receipt.current = { signature, key: crypto.randomUUID() };
      await conceptService.save('concept', form, receipt.current.key);
      await load();
      receipt.current = null;
      closeEditor();
      setMessage('Đã lưu concept.');
    } catch (e) {
      // Preserve the key even if the refresh fails after a successful creation.
      setError(conceptError(e));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const keyword = search.trim().toLocaleLowerCase('vi');
    if (!concepts) return [];
    if (!keyword) return concepts;
    return concepts.filter((item) => item.name.toLocaleLowerCase('vi').includes(keyword));
  }, [concepts, search]);
  const selected = concepts?.find((item) => item._id === form.id);

  const columns: Column<Concept>[] = [
    {
      key: 'cover',
      header: 'Ảnh bìa',
      className: 'w-[88px]',
      render: (item) => <ConceptImage src={item.coverUrl} className="concept-manage-thumb" />,
    },
    {
      key: 'name',
      header: 'Tên concept',
      render: (item) => (
        <div className="concept-manage-cell-name">
          <span className="font-medium">{item.name}</span>
          {item.description && <span className="concept-manage-cell-desc">{item.description}</span>}
        </div>
      ),
    },
    ...(inlineServices
      ? ([
          {
            key: 'price',
            header: 'Giá',
            align: 'right',
            className: 'whitespace-nowrap tabular-nums',
            render: (item) => (item.price != null ? money(item.price) : '—'),
          },
          {
            key: 'duration',
            header: 'Thời lượng',
            className: 'whitespace-nowrap',
            render: (item) => (item.durationMinutes ? `${item.durationMinutes} phút` : '—'),
          },
          {
            key: 'people',
            header: 'Số người',
            align: 'center',
            render: (item) =>
              item.minPeople && item.maxPeople && item.minPeople !== item.maxPeople
                ? `${item.minPeople}-${item.maxPeople}`
                : (item.maxPeople ?? item.minPeople ?? '—'),
          },
          {
            key: 'retouch',
            header: 'Ảnh chỉnh sửa',
            align: 'center',
            render: (item) => item.retouchQuota ?? '—',
          },
        ] as Column<Concept>[])
      : []),
    {
      key: 'gallery',
      header: 'Ảnh tham khảo',
      align: 'center',
      render: (item) => item.gallery?.length || 0,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (item) => (
        <Badge variant={item.active ? 'success' : 'secondary'}>
          {item.active ? 'Đang mở' : 'Đang ẩn'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      className: 'whitespace-nowrap',
      render: (item) => (
        <span className="staff-row-actions">
          <Button
            variant="link"
            size="sm"
            className="staff-row-action"
            aria-label={`Sửa concept ${item.name}`}
            onClick={() => openEditor(editForm(item))}
          >
            Sửa
          </Button>
        </span>
      ),
    },
  ];

  const textFields = (
    fields: readonly (readonly [
      keyof Pick<
        ConceptForm,
        'story' | 'styleSummary' | 'audience' | 'setting' | 'wardrobeGuidance' | 'preparation'
      >,
      string,
      number,
    ])[],
  ) =>
    fields.map(([key, label, maxLength]) => (
      <label className="concept-manage-field" key={key}>
        {label}
        <textarea
          value={form[key] || ''}
          maxLength={maxLength}
          rows={key === 'story' || key === 'preparation' ? 6 : 3}
          onChange={(event) => change(key, event.target.value)}
        />
      </label>
    ));

  return (
    <div className="concept-manage">
      <PageHeader
        as="h1"
        title="Quản lý concept"
        description="Quản lý nội dung, hình ảnh và trạng thái hiển thị của concept."
        action={
          <Button variant="gradient" disabled={!concepts} onClick={() => openEditor(emptyForm())}>
            <Plus />
            Thêm concept
          </Button>
        }
      />

      <div className="mb-4 max-w-md">
        <SearchInput
          value={search}
          onChange={setSearch}
          onSearch={() => {}}
          onClear={() => setSearch('')}
          placeholder="Tìm theo tên concept…"
          aria-label="Tìm concept"
        />
      </div>

      {message && (
        <div className="concept-manage-notice is-success" role="status">
          {message}
        </div>
      )}
      {loadError && (
        <div role="alert" className="rounded-lg border bg-card p-4 mb-4">
          <p>{loadError}</p>
          <Button className="mt-3" variant="outline" onClick={() => window.location.reload()}>
            Thử tải lại
          </Button>
        </div>
      )}

      {loading ? (
        <TableSkeleton cols={inlineServices ? 9 : 5} />
      ) : (
        concepts && (
          <div className="min-w-0">
            <DataTable<Concept>
              aria-label="Danh sách concept"
              className="concept-manage-table"
              data={filtered}
              keyExtractor={(item) => item._id}
              emptyTitle={
                concepts.length
                  ? 'Không tìm thấy concept phù hợp.'
                  : 'Chưa có concept. Thêm concept đầu tiên để bắt đầu.'
              }
              columns={columns}
              pagination={{ pageSize: 10 }}
            />
          </div>
        )
      )}

      <Modal
        open={editorOpen}
        onOpenChange={(open) => {
          if (!open) requestClose();
        }}
        size="xl"
        title={
          <span className="concept-manage-modal-title">
            {form.id ? `Sửa concept: ${selected?.name || form.name}` : 'Thêm concept mới'}
            {selected && (
              <Badge variant={selected.active ? 'success' : 'secondary'}>
                {selected.active ? 'Đang mở' : 'Đang ẩn'}
              </Badge>
            )}
          </span>
        }
        description="Trạng thái hiển thị và nội dung chỉ áp dụng sau khi lưu."
        contentClassName="concept-manage-modal"
        className="concept-manage concept-manage-dialog"
      >
        <form
          className="concept-manage-editor"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          {error && (
            <div className="concept-manage-notice is-error" role="alert">
              {error}
            </div>
          )}
          <fieldset className="concept-manage-fields" disabled={busy}>
            <legend className="sr-only">Nội dung concept</legend>
            <Tabs.Root
              className="concept-manage-tab-layout"
              value={section}
              onValueChange={setSection}
            >
              <Tabs.List className="concept-manage-tabs" aria-label="Nội dung concept">
                {sections.map(([key, label]) => (
                  <Tabs.Trigger key={key} value={key} type="button">
                    {label}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>
              <Tabs.Content value="general" className="concept-manage-panel">
                <div className="concept-manage-general">
                  <div className="concept-manage-cover">
                    <ConceptImage src={form.coverUrl} />
                    <input
                      ref={coverInput}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      aria-label="Chọn ảnh bìa từ máy tính"
                      tabIndex={-1}
                      onChange={(event) => {
                        pickCover(event.target.files);
                        event.target.value = '';
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={uploading}
                      onClick={() => coverInput.current?.click()}
                    >
                      <ImageIcon size={16} aria-hidden="true" />
                      {uploading ? 'Đang tải…' : form.coverUrl ? 'Thay ảnh' : 'Tải ảnh lên'}
                    </Button>
                    <small>
                      JPEG, PNG hoặc WebP. Sau khi chọn, bạn có thể cắt ảnh cho vừa khung hiển thị
                      trên web.
                    </small>
                    {coverError && (
                      <p role="alert" className="concept-manage-image-error">
                        {coverError}
                      </p>
                    )}
                  </div>
                  <div className="concept-manage-summary">
                    <label className="concept-manage-field">
                      Tên concept <span className="concept-manage-required">*</span>
                      <input
                        ref={nameInput}
                        required
                        maxLength={120}
                        value={form.name}
                        onChange={(event) => {
                          const name = event.target.value;
                          const couple = name.normalize('NFKC').toLocaleLowerCase('vi').includes('cặp đôi');
                          setForm((current) =>
                            couple
                              ? { ...current, name, minPeople: 2, maxPeople: 2 }
                              : { ...current, name },
                          );
                        }}
                      />
                    </label>
                    <label className="concept-manage-field">
                      Mô tả ngắn
                      <textarea
                        maxLength={4000}
                        rows={4}
                        value={form.description}
                        onChange={(event) => change('description', event.target.value)}
                      />
                    </label>
                  </div>
                </div>
                {inlineServices && (
                  <div className="concept-manage-services">
                    {serviceFields.map(([key, label, min, max]) => (
                      <label className="concept-manage-field" key={key}>
                        {label}
                        <input
                          type="number"
                          min={min}
                          max={max}
                          step={1}
                          value={Number.isFinite(form[key]) ? form[key] : ''}
                          onChange={(event) =>
                            change(
                              key,
                              event.target.value === '' ? undefined : Number(event.target.value),
                            )
                          }
                        />
                      </label>
                    ))}
                    <fieldset className="concept-manage-costume-types">
                      <legend>Loại trang phục đi kèm</legend>
                      {costumeTypes.map((type) => (
                        <label className="flex items-center gap-2" key={type._id}>
                          <input
                            type="checkbox"
                            checked={form.costumeTypes?.includes(type._id) || false}
                            onChange={(event) =>
                              change(
                                'costumeTypes',
                                event.target.checked
                                  ? [...(form.costumeTypes || []), type._id]
                                  : (form.costumeTypes || []).filter((id) => id !== type._id),
                              )
                            }
                          />
                          {type.name}
                        </label>
                      ))}
                    </fieldset>
                  </div>
                )}
                <div className="concept-manage-visibility">
                  <div>
                    <label htmlFor="concept-visible">Hiển thị concept</label>
                    <p>Cho phép khách hàng xem concept này trên trang khách.</p>
                  </div>
                  <input
                    id="concept-visible"
                    type="checkbox"
                    role="switch"
                    checked={form.active}
                    onChange={(event) => change('active', event.target.checked)}
                  />
                </div>
                {inlineServices && (
                  <PrintGiftFields
                    value={form.printGift}
                    disabled={busy}
                    onChange={(next) => change('printGift', next)}
                  />
                )}
              </Tabs.Content>
              <Tabs.Content value="introduction" className="concept-manage-panel">
                {textFields([
                  ['styleSummary', 'Tóm tắt phong cách', 300],
                  ['story', 'Câu chuyện và phong cách', 6000],
                  ['audience', 'Phù hợp với', 1000],
                  ['setting', 'Không gian chụp', 1000],
                ])}
              </Tabs.Content>
              <Tabs.Content value="gallery" className="concept-manage-panel">
                <div className="concept-manage-section-heading">
                  <div>
                    <h3>Ảnh tham khảo</h3>
                    <p>Hình ảnh giúp khách hàng hình dung phong cách concept. Tối đa 24 ảnh.</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploading || (form.gallery?.length || 0) >= 24}
                    onClick={() => galleryInput.current?.click()}
                  >
                    <Plus size={16} aria-hidden="true" />
                    {uploading ? 'Đang tải…' : 'Thêm ảnh'}
                  </Button>
                  <input
                    ref={galleryInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="sr-only"
                    aria-label="Chọn ảnh tham khảo từ máy tính"
                    tabIndex={-1}
                    onChange={(event) => {
                      void addGalleryImages(event.target.files);
                      event.target.value = '';
                    }}
                  />
                </div>
                {galleryError && (
                  <p role="alert" className="concept-manage-image-error">
                    {galleryError}
                  </p>
                )}
                {!form.gallery?.length && (
                  <p className="concept-manage-empty">
                    Chưa có ảnh tham khảo. Thêm ảnh để giới thiệu concept.
                  </p>
                )}
                {form.gallery?.map((image, index) => (
                  <div className="concept-manage-gallery-item" key={index}>
                    <ConceptImage src={image.url} />
                    <div>
                      <label className="concept-manage-field">
                        Chú thích ảnh {index + 1}
                        <input
                          maxLength={200}
                          value={image.caption}
                          onChange={(event) =>
                            change(
                              'gallery',
                              form.gallery?.map((item, at) =>
                                at === index ? { ...item, caption: event.target.value } : item,
                              ),
                            )
                          }
                        />
                      </label>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Xóa ảnh ${index + 1}`}
                      onClick={() =>
                        change(
                          'gallery',
                          form.gallery?.filter((_, at) => at !== index),
                        )
                      }
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </Tabs.Content>
              <Tabs.Content value="preparation" className="concept-manage-panel">
                {textFields([
                  ['wardrobeGuidance', 'Gợi ý trang phục', 1000],
                  ['preparation', 'Chuẩn bị trước buổi chụp', 2000],
                ])}
              </Tabs.Content>
            </Tabs.Root>
          </fieldset>
          <footer className="concept-manage-actions staff-modal-footer">
            <span>{dirty ? 'Có thay đổi chưa lưu' : 'Thay đổi được áp dụng sau khi lưu.'}</span>
            <div>
              <Button type="button" variant="outline" disabled={busy} onClick={requestClose}>
                Hủy thay đổi
              </Button>
              <Button
                type="submit"
                variant="gradient"
                disabled={busy || uploading || (!dirty && !!form.id)}
              >
                {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
              </Button>
            </div>
          </footer>
        </form>
      </Modal>
      <ImageCropDialog
        file={cropFile}
        aspect={COVER_ASPECT}
        onCancel={() => setCropFile(null)}
        onConfirm={(cropped) => void uploadCover(cropped)}
      />

      <ConfirmDialog
        open={confirmDiscard}
        onOpenChange={(open) => {
          if (!open) setConfirmDiscard(false);
        }}
        title="Bỏ thay đổi chưa lưu?"
        message="Các thay đổi chưa lưu của concept hiện tại sẽ bị bỏ."
        cancelLabel="Tiếp tục chỉnh sửa"
        confirmLabel="Bỏ thay đổi"
        destructive={false}
        onConfirm={() => {
          setConfirmDiscard(false);
          closeEditor();
        }}
      />
    </div>
  );
}
