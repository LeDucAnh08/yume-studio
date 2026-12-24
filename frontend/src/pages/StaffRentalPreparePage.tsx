import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CirclePlus,
  LoaderCircle,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { Button, FormField, Input, PageHeader, Textarea } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { costumeService } from '../services/costumeService';
import {
  rentalError,
  rentalMoney,
  rentalService,
  type RentalPolicy,
  type RentalRequest,
} from '../services/rentalService';
import {
  getSalePreparation,
  saleProposalService,
  savePreparedProposal,
  stopSalePreparation,
} from '../services/saleProposalService';
import { RENTAL_DRAFT_KEY, clearRentalDraft } from '../services/rentalDraft';
import type { RentalCatalogItem } from '../types';
import { normalizePhone, validatePhone, validateText } from '../utils/customerValidation';
import { rentalDayCount, validateRentalPeriod, vietnamToday } from '../utils/rentalPeriod';
import { availableRentalSizes } from '../utils/rentalSizes';

interface RentalFormLine {
  costumeId: string;
  name?: string;
  size: string;
  quantity: string;
}

interface StaffRentalState {
  contactName: string;
  phone: string;
  note: string;
  receiveDate: string;
  returnDate: string;
  lines: RentalFormLine[];
}

const ITEM_KINDS = [
  { value: 'clothing', label: 'Trang phục', other: 'Trang phục khác' },
  { value: 'accessory', label: 'Phụ kiện', other: 'Phụ kiện khác' },
] as const;

const categoryName = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const categoryKey = (value: string) => categoryName(value).toLocaleLowerCase('vi');

const selectClass =
  'min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60';

function parsePayloadLines(raw: unknown): RentalFormLine[] {
  if (!Array.isArray(raw)) return [];
  const result: RentalFormLine[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const costumeId = typeof row.costumeId === 'string' ? row.costumeId : '';
    if (!costumeId) continue;
    result.push({
      costumeId,
      name: typeof row.name === 'string' ? row.name : undefined,
      size: typeof row.size === 'string' ? row.size : '',
      quantity:
        typeof row.quantity === 'number' || typeof row.quantity === 'string'
          ? String(row.quantity)
          : '1',
    });
  }
  return result;
}

function readInitialEditorState(clientName: string, editing: boolean): StaffRentalState {
  const fallback: StaffRentalState = {
    contactName: clientName,
    phone: '',
    note: '',
    receiveDate: '',
    returnDate: '',
    lines: [],
  };
  if (!editing) {
    clearRentalDraft();
    return fallback;
  }
  try {
    const saved = JSON.parse(sessionStorage.getItem(RENTAL_DRAFT_KEY) || 'null') as Record<
      string,
      unknown
    > | null;
    clearRentalDraft();
    if (!saved || typeof saved !== 'object') return fallback;
    return {
      contactName: typeof saved.contactName === 'string' ? saved.contactName : clientName,
      phone: typeof saved.phone === 'string' ? saved.phone : '',
      note: typeof saved.note === 'string' ? saved.note : '',
      receiveDate: typeof saved.receiveDate === 'string' ? saved.receiveDate : '',
      returnDate: typeof saved.returnDate === 'string' ? saved.returnDate : '',
      lines: parsePayloadLines(saved.lines),
    };
  } catch {
    clearRentalDraft();
    return fallback;
  }
}

export default function StaffRentalPreparePage() {
  const formId = useId();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [preparation] = useState(() => getSalePreparation());
  const editing = Boolean(preparation?.proposalId);
  const backTo = editing ? `/sales/order-proposals/${preparation?.proposalId}` : '/rental-orders';

  const [form, setForm] = useState<StaffRentalState>(() =>
    readInitialEditorState(preparation?.clientName || '', editing),
  );
  const [loadingProposal, setLoadingProposal] = useState(
    () => Boolean(preparation?.proposalId) && !form.receiveDate && form.lines.length === 0,
  );
  const [proposalError, setProposalError] = useState('');

  const [policy, setPolicy] = useState<RentalPolicy | null>(null);
  const [policyError, setPolicyError] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [retry, setRetry] = useState(0);
  const [openedAt] = useState(() => Date.now());

  const [catalog, setCatalog] = useState<RentalCatalogItem[]>([]);
  const [catalogRange, setCatalogRange] = useState('');
  const [catalogError, setCatalogError] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKind, setSelectedKind] = useState<'' | 'clothing' | 'accessory'>('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedSize, setSelectedSize] = useState('');

  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Hydrate from saved proposal payload when editing an existing proposal without editorState
  useEffect(() => {
    const proposalId = preparation?.proposalId;
    if (!proposalId) return;
    let active = true;
    setProposalError('');
    saleProposalService
      .get(proposalId)
      .then((proposal) => {
        if (!active) return;
        const payload = proposal.payload;
        if (payload && typeof payload === 'object') {
          setForm((current) => {
            if (current.receiveDate || current.lines.length > 0) return current;
            return {
              contactName:
                typeof payload.contactName === 'string'
                  ? payload.contactName
                  : preparation.clientName || '',
              phone: typeof payload.phone === 'string' ? payload.phone : '',
              note: typeof payload.note === 'string' ? payload.note : '',
              receiveDate: typeof payload.receiveDate === 'string' ? payload.receiveDate : '',
              returnDate: typeof payload.returnDate === 'string' ? payload.returnDate : '',
              lines: parsePayloadLines(payload.lines),
            };
          });
        }
      })
      .catch((err) => {
        if (active) setProposalError(rentalError(err));
      })
      .finally(() => {
        if (active) setLoadingProposal(false);
      });
    return () => {
      active = false;
    };
  }, [preparation?.proposalId, preparation?.clientName]);

  // Load rental policy
  useEffect(() => {
    let active = true;
    setPolicyError('');
    rentalService
      .policy()
      .then((value) => {
        if (active) setPolicy(value);
      })
      .catch(() => {
        if (active) setPolicyError('Chưa tải được điều khoản thuê. Vui lòng thử lại.');
      });
    return () => {
      active = false;
    };
  }, [retry]);

  const periodError = validateRentalPeriod(form.receiveDate, form.returnDate);
  const days = rentalDayCount(form.receiveDate, form.returnDate);
  const range = `${form.receiveDate}:${form.returnDate}`;
  const catalogReady = !periodError && catalogRange === range && !loadingCatalog && !catalogError;

  // Load available catalog for chosen rental period
  useEffect(() => {
    let active = true;
    setCatalogRange('');
    setCatalogError('');
    if (periodError) {
      setCatalog([]);
      setLoadingCatalog(false);
      return;
    }
    setLoadingCatalog(true);
    costumeService
      .getPublicCatalog({ receiveDate: form.receiveDate, returnDate: form.returnDate })
      .then((items) => {
        if (active) {
          setCatalog(items);
          setCatalogRange(range);
        }
      })
      .catch((err) => {
        if (active) setCatalogError(rentalError(err));
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => {
      active = false;
    };
  }, [form.receiveDate, form.returnDate, periodError, range, retry]);

  // Sync display names from catalog
  useEffect(() => {
    if (!catalogReady) return;
    setForm((current) => {
      let changed = false;
      const lines = current.lines.map((row) => {
        const item = catalog.find((entry) => entry._id === row.costumeId);
        if (!item || row.name === item.name) return row;
        changed = true;
        return { ...row, name: item.name };
      });
      return changed ? { ...current, lines } : current;
    });
  }, [catalog, catalogReady]);

  // Category groups (keeping clothing and accessory categories separate even if names match)
  const categoryOptions = useMemo(() => {
    const result: Array<{
      value: string;
      kind: 'clothing' | 'accessory';
      kindLabel: string;
      name: string;
      items: RentalCatalogItem[];
    }> = [];
    for (const kind of ITEM_KINDS) {
      if (selectedKind && selectedKind !== kind.value) continue;
      const grouped = new Map<string, { name: string; items: RentalCatalogItem[] }>();
      for (const item of catalog) {
        if (item.itemKind !== kind.value) continue;
        const name = categoryName(item.category || '') || kind.other;
        const key = categoryKey(name);
        const existing = grouped.get(key);
        if (existing) existing.items.push(item);
        else grouped.set(key, { name, items: [item] });
      }
      const sorted = [...grouped.entries()].sort(([keyA, a], [keyB, b]) =>
        keyA === categoryKey(kind.other)
          ? 1
          : keyB === categoryKey(kind.other)
            ? -1
            : a.name.localeCompare(b.name, 'vi'),
      );
      for (const [key, entry] of sorted) {
        result.push({
          value: `${kind.value}::${key}`,
          kind: kind.value,
          kindLabel: kind.label,
          name: entry.name,
          items: entry.items,
        });
      }
    }
    return result;
  }, [catalog, selectedKind]);

  const activeCategoryGroup = useMemo(
    () => categoryOptions.find((option) => option.value === selectedCategory) || null,
    [categoryOptions, selectedCategory],
  );

  // Sizes derived ONLY from the selected category's available sizes for this period
  const filterSizeOptions = useMemo(
    () => (activeCategoryGroup ? availableRentalSizes(activeCategoryGroup.items) : []),
    [activeCategoryGroup],
  );

  const filteredCatalog = useMemo(() => {
    const keyword = searchQuery.trim().toLocaleLowerCase('vi');
    return catalog.filter((item) => {
      if (selectedKind && item.itemKind !== selectedKind) return false;
      if (activeCategoryGroup) {
        const kindMeta = ITEM_KINDS.find((k) => k.value === item.itemKind);
        const name = categoryName(item.category || '') || kindMeta?.other || '';
        const key = `${item.itemKind}::${categoryKey(name)}`;
        if (key !== activeCategoryGroup.value) return false;
      }
      if (activeCategoryGroup && selectedSize) {
        if ((item.availableBySize?.[selectedSize] ?? 0) <= 0) return false;
      }
      if (keyword) {
        const haystack = `${item.name} ${item.category || ''}`.toLocaleLowerCase('vi');
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    });
  }, [catalog, selectedKind, activeCategoryGroup, selectedSize, searchQuery]);

  const patchForm = (value: Partial<StaffRentalState>) => {
    setError('');
    if ('lines' in value || 'receiveDate' in value || 'returnDate' in value) {
      setTermsAccepted(false);
    }
    setForm((current) => ({ ...current, ...value }));
  };

  const patchRow = (index: number, value: Partial<RentalFormLine>) => {
    patchForm({
      lines: form.lines.map((row, position) => (position === index ? { ...row, ...value } : row)),
    });
  };

  const removeRow = (index: number) => {
    patchForm({
      lines: form.lines.filter((_, position) => position !== index),
    });
  };

  const addCatalogItem = (item: RentalCatalogItem) => {
    if (form.lines.some((row) => row.costumeId === item._id)) return;
    if (form.lines.length >= 30) {
      setError('Yêu cầu thuê tối đa 30 dòng. Hãy bỏ bớt một món trước khi chọn thêm mẫu.');
      return;
    }
    const sizes = availableRentalSizes([item]);
    const defaultSize =
      selectedSize && (item.availableBySize?.[selectedSize] ?? 0) > 0
        ? selectedSize
        : sizes.length === 1
          ? sizes[0]
          : '';
    patchForm({
      lines: [
        ...form.lines,
        {
          costumeId: item._id,
          name: item.name,
          size: defaultSize,
          quantity: '1',
        },
      ],
    });
  };

  // Group selected lines by costumeId (fixed product identity)
  const lineGroups = useMemo(() => {
    const grouped = new Map<string, { costumeId: string; indexes: number[] }>();
    form.lines.forEach((row, index) => {
      const key = row.costumeId || `empty-${index}`;
      const existing = grouped.get(key);
      if (existing) existing.indexes.push(index);
      else grouped.set(key, { costumeId: row.costumeId, indexes: [index] });
    });
    return [...grouped.values()];
  }, [form.lines]);

  const selectedCostumeIds = useMemo(
    () => new Set(form.lines.map((row) => row.costumeId)),
    [form.lines],
  );

  const groupName = (group: (typeof lineGroups)[number]) =>
    catalog.find((item) => item._id === group.costumeId)?.name ||
    form.lines[group.indexes[0]]?.name ||
    'Mẫu đã chọn không còn trống trong kỳ thuê';

  const unusedSizes = (group: (typeof lineGroups)[number]) => {
    const item = catalog.find((entry) => entry._id === group.costumeId);
    const chosen = new Set(group.indexes.map((index) => form.lines[index].size));
    return item ? availableRentalSizes([item]).filter((size) => !chosen.has(size)) : [];
  };

  const addSizeToGroup = (group: (typeof lineGroups)[number]) => {
    if (
      !catalogReady ||
      form.lines.length >= 30 ||
      !unusedSizes(group).length ||
      group.indexes.some((index) => !form.lines[index].size)
    ) {
      return;
    }
    const insertAt = group.indexes[group.indexes.length - 1] + 1;
    patchForm({
      lines: [
        ...form.lines.slice(0, insertAt),
        { costumeId: group.costumeId, name: groupName(group), size: '', quantity: '1' },
        ...form.lines.slice(insertAt),
      ],
    });
  };

  const rowAvailability = (row: RentalFormLine, index: number) => {
    const item = catalog.find((entry) => entry._id === row.costumeId);
    const available = item?.availableBySize?.[row.size] ?? 0;
    const inOtherRows = form.lines.reduce(
      (sum, other, position) =>
        position !== index && other.costumeId === row.costumeId && other.size === row.size
          ? sum + (Number(other.quantity) || 0)
          : sum,
      0,
    );
    return Math.max(0, available - inOtherRows);
  };

  const lineEstimate = (row: RentalFormLine) => {
    const rate = catalog.find((item) => item._id === row.costumeId)?.rentalDailyPrice;
    const quantity = Number(row.quantity);
    return typeof rate === 'number' &&
      rate > 0 &&
      Number.isSafeInteger(quantity) &&
      quantity > 0 &&
      days
      ? rate * quantity * days
      : null;
  };

  const totalQuantity = form.lines.reduce((sum, row) => {
    const qty = Number(row.quantity);
    return sum + (Number.isSafeInteger(qty) && qty > 0 ? qty : 0);
  }, 0);

  const selectionError = !catalogReady
    ? periodError || 'Đang kiểm tra trang phục còn trống cho kỳ thuê.'
    : form.lines.length === 0
      ? 'Hãy chọn ít nhất một trang phục từ danh sách.'
      : form.lines.some((row, index) => {
            const quantity = Number(row.quantity);
            return (
              !row.costumeId ||
              !row.size ||
              !Number.isSafeInteger(quantity) ||
              quantity < 1 ||
              quantity > rowAvailability(row, index)
            );
          })
        ? 'Kiểm tra lại mẫu, kích cỡ và số lượng còn trống trong kỳ thuê đã chọn.'
        : '';

  const estimate =
    catalogReady &&
    days &&
    form.lines.length > 0 &&
    form.lines.every((row) => lineEstimate(row) !== null)
      ? form.lines.reduce((sum, row) => sum + (lineEstimate(row) ?? 0), 0)
      : null;

  const deposit =
    estimate !== null && policy && Number.isFinite(policy.depositPercent)
      ? Math.ceil((estimate * policy.depositPercent) / 100)
      : null;

  const serviceDateError =
    policy && !periodError
      ? new Date(
          `${form.receiveDate}T${String(policy.openHour).padStart(2, '0')}:00:00+07:00`,
        ).getTime() <
        openedAt + policy.leadHours * 3600000
        ? `Cần đặt trước tối thiểu ${policy.leadHours} giờ so với giờ nhận.`
        : [form.receiveDate, form.returnDate].some((day) =>
              policy.closedWeekdays.includes(new Date(`${day}T00:00:00Z`).getUTCDay()),
            )
          ? 'Ngày nhận/trả rơi vào ngày studio không phục vụ.'
          : ''
      : '';

  const checkoutError =
    selectionError ||
    serviceDateError ||
    policyError ||
    (!policy ? 'Đang tải điều khoản thuê…' : '') ||
    (estimate === null || deposit === null
      ? 'Mẫu chưa cấu hình giá thuê/ngày. Vui lòng kiểm tra lại danh mục.'
      : '');

  const handleSubmit = async () => {
    const currentPreparation = getSalePreparation();
    if (
      !user ||
      currentPreparation?.serviceType !== 'rental' ||
      currentPreparation.actorId !== user._id
    ) {
      setError('Phiên soạn yêu cầu đã thay đổi. Vui lòng quay lại chọn khách hàng.');
      return;
    }

    const contactError =
      validateText(form.contactName, 'Người liên hệ', 120) ||
      validatePhone(form.phone) ||
      validateText(form.note, 'Ghi chú', 2000, false);
    if (contactError) {
      setError(contactError);
      return;
    }

    if (checkoutError || !termsAccepted) {
      setError(checkoutError || 'Vui lòng xác nhận điều khoản thuê trang phục.');
      return;
    }

    const payload: RentalRequest = {
      termsAccepted,
      policyVersion: policy?.version,
      contactName: form.contactName.trim(),
      phone: normalizePhone(form.phone),
      note: form.note.trim(),
      receiveDate: form.receiveDate,
      returnDate: form.returnDate,
      lines: form.lines.map((row) => ({
        costumeId: row.costumeId,
        size: row.size,
        quantity: Number(row.quantity),
      })),
    };

    setSubmitting(true);
    setError('');
    try {
      const proposal = await savePreparedProposal('rental', payload);
      clearRentalDraft();
      stopSalePreparation();
      navigate(`/sales/order-proposals/${proposal._id}`);
    } catch (err) {
      setError(rentalError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="min-w-0 space-y-5">
      <Link
        to={backTo}
        onClick={stopSalePreparation}
        className="app-back-link inline-flex items-center gap-2 text-sm text-muted-foreground"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {editing ? 'Quay lại yêu cầu' : 'Quay lại đơn thuê trang phục'}
      </Link>

      <PageHeader
        as="h1"
        title={editing ? 'Chỉnh sửa yêu cầu thuê trang phục' : 'Tạo đơn thuê trang phục'}
        description={`Soạn yêu cầu cho khách hàng ${preparation?.clientName || 'đã chọn'}. Thoát trang sẽ bỏ thông tin chưa lưu.`}
      />

      {proposalError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {proposalError}
        </div>
      )}

      {loadingProposal ? (
        <div className="flex items-center gap-2 rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          <LoaderCircle className="h-4 w-4 animate-spin" />
          Đang tải thông tin yêu cầu đã lưu…
        </div>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void handleSubmit();
          }}
        >
          <fieldset
            disabled={submitting}
            className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_340px]"
          >
            <legend className="sr-only">Thông tin đơn thuê trang phục</legend>

            <div className="min-w-0 space-y-5">
              {/* 1. Rental period */}
              <section
                className="space-y-4 rounded-xl border bg-card p-5"
                aria-labelledby={`${formId}-period`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id={`${formId}-period`} className="flex items-center gap-2 font-semibold">
                    <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    Thời gian thuê
                  </h2>
                  {days ? (
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
                      {days} ngày thuê
                    </span>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Ngày nhận đồ" htmlFor={`${formId}-receive`} required>
                    <Input
                      id={`${formId}-receive`}
                      type="date"
                      min={vietnamToday()}
                      value={form.receiveDate}
                      onChange={(event) => patchForm({ receiveDate: event.target.value })}
                    />
                  </FormField>
                  <FormField label="Ngày trả đồ" htmlFor={`${formId}-return`} required>
                    <Input
                      id={`${formId}-return`}
                      type="date"
                      min={form.receiveDate || vietnamToday()}
                      value={form.returnDate}
                      onChange={(event) => patchForm({ returnDate: event.target.value })}
                    />
                  </FormField>
                </div>

                {(periodError || serviceDateError) && (form.receiveDate || form.returnDate) && (
                  <p role="alert" className="text-sm text-destructive">
                    {periodError || serviceDateError}
                  </p>
                )}
              </section>

              {/* 2. Inline costume catalog picker */}
              <section
                className="space-y-4 rounded-xl border bg-card p-5"
                aria-labelledby={`${formId}-catalog`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id={`${formId}-catalog`} className="font-semibold">
                    Chọn trang phục còn trống
                  </h2>
                  {catalogReady && (
                    <span className="text-xs text-muted-foreground">
                      Hiển thị {filteredCatalog.length} / {catalog.length} mẫu
                    </span>
                  )}
                </div>

                {periodError ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Chọn ngày nhận và ngày trả hợp lệ để kiểm tra tồn kho và chọn trang phục.
                  </p>
                ) : catalogError ? (
                  <div role="alert" className="space-y-2 text-sm text-destructive">
                    <p>{catalogError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRetry((value) => value + 1)}
                    >
                      Tải lại danh mục
                    </Button>
                  </div>
                ) : loadingCatalog ? (
                  <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                    Đang kiểm tra trang phục còn trống…
                  </div>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="relative">
                        <Search
                          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <Input
                          aria-label="Tìm trang phục"
                          placeholder="Tìm theo tên…"
                          className="pl-9"
                          value={searchQuery}
                          onChange={(event) => setSearchQuery(event.target.value)}
                        />
                      </div>

                      <select
                        aria-label="Loại sản phẩm"
                        className={selectClass}
                        value={selectedKind}
                        onChange={(event) => {
                          setSelectedKind(event.target.value as '' | 'clothing' | 'accessory');
                          setSelectedCategory('');
                          setSelectedSize('');
                        }}
                      >
                        <option value="">Tất cả loại</option>
                        {ITEM_KINDS.map((kind) => (
                          <option key={kind.value} value={kind.value}>
                            {kind.label}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Danh mục"
                        className={selectClass}
                        value={selectedCategory}
                        onChange={(event) => {
                          setSelectedCategory(event.target.value);
                          setSelectedSize('');
                        }}
                      >
                        <option value="">Tất cả danh mục</option>
                        {categoryOptions.map((option) => (
                          <option key={option.value} value={option.value}>
                            {selectedKind ? option.name : `${option.kindLabel} · ${option.name}`}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Lọc theo kích cỡ"
                        className={selectClass}
                        value={selectedSize}
                        disabled={!activeCategoryGroup || filterSizeOptions.length === 0}
                        onChange={(event) => setSelectedSize(event.target.value)}
                      >
                        <option value="">
                          {activeCategoryGroup
                            ? filterSizeOptions.length
                              ? 'Tất cả kích cỡ'
                              : 'Không có kích cỡ trống'
                            : 'Chọn danh mục trước'}
                        </option>
                        {filterSizeOptions.map((size) => (
                          <option key={size} value={size}>
                            Size {size}
                          </option>
                        ))}
                      </select>
                    </div>

                    {filteredCatalog.length === 0 ? (
                      <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                        Không có mẫu phù hợp với bộ lọc trong kỳ thuê này.
                      </p>
                    ) : (
                      <div className="grid max-h-96 gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
                        {filteredCatalog.map((item) => {
                          const sizes = availableRentalSizes([item]);
                          const alreadyAdded = selectedCostumeIds.has(item._id);
                          return (
                            <div
                              key={item._id}
                              className="flex items-start justify-between gap-3 rounded-lg border bg-background p-3"
                            >
                              <div className="flex min-w-0 gap-3">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    className="h-14 w-14 shrink-0 rounded-md border object-cover"
                                  />
                                ) : null}
                                <div className="min-w-0 space-y-1">
                                  <p className="truncate text-sm font-medium">{item.name}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {item.category ||
                                      (item.itemKind === 'accessory' ? 'Phụ kiện' : 'Trang phục')}
                                    {typeof item.rentalDailyPrice === 'number' &&
                                    item.rentalDailyPrice > 0
                                      ? ` · ${rentalMoney(item.rentalDailyPrice)}/ngày`
                                      : ' · Chưa có giá'}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {sizes.length
                                      ? `Còn: ${sizes
                                          .map(
                                            (size) =>
                                              `${size} (${item.availableBySize?.[size] ?? 0})`,
                                          )
                                          .join(', ')}`
                                      : 'Hết hàng trong kỳ thuê'}
                                  </p>
                                </div>
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                variant={alreadyAdded ? 'outline' : 'secondary'}
                                disabled={alreadyAdded || sizes.length === 0}
                                onClick={() => addCatalogItem(item)}
                                className="shrink-0"
                              >
                                {alreadyAdded ? (
                                  <>
                                    <Check className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                    Đã chọn
                                  </>
                                ) : (
                                  <>
                                    <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                                    Thêm
                                  </>
                                )}
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </section>

              {/* 3. Selected costumes grouped by costumeId */}
              <section
                className="space-y-4 rounded-xl border bg-card p-5"
                aria-labelledby={`${formId}-selected`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 id={`${formId}-selected`} className="font-semibold">
                    Trang phục đã chọn ({lineGroups.length} mẫu · {totalQuantity} món)
                  </h2>
                  <span className="text-xs text-muted-foreground">{form.lines.length}/30 dòng</span>
                </div>

                {lineGroups.length === 0 ? (
                  <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
                    Chưa có trang phục nào trong đơn. Hãy nhấn “Thêm” ở danh sách phía trên.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {lineGroups.map((group) => {
                      const item = catalog.find((entry) => entry._id === group.costumeId);
                      const remainingSizes = unusedSizes(group);
                      const canAddSize =
                        catalogReady &&
                        form.lines.length < 30 &&
                        remainingSizes.length > 0 &&
                        group.indexes.every((index) => Boolean(form.lines[index].size));

                      return (
                        <div
                          key={group.costumeId}
                          className="space-y-3 rounded-lg border bg-background p-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-medium">{groupName(group)}</p>
                              {item &&
                              typeof item.rentalDailyPrice === 'number' &&
                              item.rentalDailyPrice > 0 ? (
                                <p className="text-xs text-muted-foreground">
                                  {rentalMoney(item.rentalDailyPrice)}/ngày
                                </p>
                              ) : catalogReady ? (
                                <p className="text-xs text-destructive">
                                  Mẫu này không còn trống hoặc chưa có giá trong kỳ thuê đã chọn.
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="space-y-2">
                            {group.indexes.map((index) => {
                              const row = form.lines[index];
                              const otherChosen = new Set(
                                group.indexes
                                  .filter((pos) => pos !== index)
                                  .map((pos) => form.lines[pos].size)
                                  .filter(Boolean),
                              );
                              const sizeChoices = item
                                ? availableRentalSizes([item]).filter(
                                    (size) => !otherChosen.has(size) || size === row.size,
                                  )
                                : row.size
                                  ? [row.size]
                                  : [];
                              const available = row.size ? rowAvailability(row, index) : 0;
                              const subtotal = lineEstimate(row);

                              return (
                                <div
                                  key={`${group.costumeId}-${index}`}
                                  className="grid items-end gap-3 sm:grid-cols-[1fr_120px_auto_auto]"
                                >
                                  <FormField
                                    label="Kích cỡ"
                                    htmlFor={`${formId}-size-${index}`}
                                    required
                                  >
                                    <select
                                      id={`${formId}-size-${index}`}
                                      className={selectClass}
                                      value={row.size}
                                      disabled={!catalogReady}
                                      onChange={(event) =>
                                        patchRow(index, { size: event.target.value })
                                      }
                                    >
                                      <option value="">Chọn size</option>
                                      {sizeChoices.map((size) => (
                                        <option key={size} value={size}>
                                          {size}
                                          {item?.availableBySize?.[size] !== undefined
                                            ? ` (còn ${item.availableBySize[size]})`
                                            : ''}
                                        </option>
                                      ))}
                                    </select>
                                  </FormField>

                                  <FormField
                                    label={
                                      row.size && catalogReady
                                        ? `SL (còn ${available})`
                                        : 'Số lượng'
                                    }
                                    htmlFor={`${formId}-qty-${index}`}
                                    required
                                  >
                                    <Input
                                      id={`${formId}-qty-${index}`}
                                      type="number"
                                      min={1}
                                      max={available || undefined}
                                      value={row.quantity}
                                      onChange={(event) =>
                                        patchRow(index, { quantity: event.target.value })
                                      }
                                    />
                                  </FormField>

                                  <div className="min-w-[100px] pb-2 text-right text-sm font-medium">
                                    {subtotal !== null ? rentalMoney(subtotal) : '—'}
                                  </div>

                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    aria-label={`Xóa dòng ${groupName(group)}`}
                                    onClick={() => removeRow(index)}
                                  >
                                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                                  </Button>
                                </div>
                              );
                            })}
                          </div>

                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!canAddSize}
                            onClick={() => addSizeToGroup(group)}
                          >
                            <CirclePlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                            Thêm size và số lượng
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 4. Contact & notes */}
              <section
                className="space-y-4 rounded-xl border bg-card p-5"
                aria-labelledby={`${formId}-contact`}
              >
                <h2 id={`${formId}-contact`} className="font-semibold">
                  Thông tin liên hệ
                </h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField label="Người liên hệ" htmlFor={`${formId}-contact-name`} required>
                    <Input
                      id={`${formId}-contact-name`}
                      maxLength={120}
                      value={form.contactName}
                      onChange={(event) => patchForm({ contactName: event.target.value })}
                    />
                  </FormField>
                  <FormField label="Số điện thoại" htmlFor={`${formId}-phone`} required>
                    <Input
                      id={`${formId}-phone`}
                      type="tel"
                      maxLength={25}
                      value={form.phone}
                      onChange={(event) => patchForm({ phone: event.target.value })}
                    />
                  </FormField>
                </div>
                <FormField label="Ghi chú" htmlFor={`${formId}-note`}>
                  <Textarea
                    id={`${formId}-note`}
                    rows={3}
                    maxLength={2000}
                    placeholder="Ghi chú thêm về nhận/trả đồ, chỉnh sửa số đo…"
                    value={form.note}
                    onChange={(event) => patchForm({ note: event.target.value })}
                  />
                </FormField>
              </section>
            </div>

            {/* Right column: summary & submit */}
            <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
              <div className="space-y-4 rounded-xl border bg-card p-5">
                <h2 className="font-semibold">Tóm tắt đơn thuê</h2>

                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Khách hàng</dt>
                    <dd className="font-medium text-right">{preparation?.clientName || '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Thời gian thuê</dt>
                    <dd className="text-right">
                      {form.receiveDate && form.returnDate
                        ? `${form.receiveDate} → ${form.returnDate}`
                        : 'Chưa chọn'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Số ngày</dt>
                    <dd>{days ? `${days} ngày` : '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Trang phục</dt>
                    <dd>
                      {lineGroups.length} mẫu · {totalQuantity} món
                    </dd>
                  </div>
                </dl>

                <div className="space-y-2 border-t pt-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Tiền thuê dự kiến</span>
                    <span className="font-semibold">
                      {estimate !== null ? rentalMoney(estimate) : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">
                      Cọc trước ({policy?.depositPercent ?? 30}%)
                    </span>
                    <span className="font-semibold text-primary">
                      {deposit !== null ? rentalMoney(deposit) : '—'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Giá/ngày × số lượng × số ngày thuê. Tiền cọc được trừ vào tổng tiền thuê.
                  </p>
                </div>

                {policyError ? (
                  <div role="alert" className="space-y-2 text-xs text-destructive">
                    <p>{policyError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setRetry((value) => value + 1)}
                    >
                      Tải lại điều khoản
                    </Button>
                  </div>
                ) : policy?.terms?.length ? (
                  <div className="space-y-2 border-t pt-3">
                    <p className="text-xs font-medium text-muted-foreground">Điều khoản thuê</p>
                    <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
                      {policy.terms.map((term) => (
                        <li key={term}>{term}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 rounded border-input"
                    checked={termsAccepted}
                    onChange={(event) => {
                      setError('');
                      setTermsAccepted(event.target.checked);
                    }}
                  />
                  <span>Xác nhận khách hàng đồng ý điều khoản thuê trang phục.</span>
                </label>

                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}

                <div className="space-y-2 pt-1">
                  <Button type="submit" className="w-full" disabled={submitting}>
                    {submitting
                      ? 'Đang lưu…'
                      : editing
                        ? 'Lưu chỉnh sửa yêu cầu'
                        : 'Lưu yêu cầu thuê'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => {
                      stopSalePreparation();
                      navigate(backTo);
                    }}
                  >
                    Hủy và thoát
                  </Button>
                </div>
              </div>
            </aside>
          </fieldset>
        </form>
      )}
    </section>
  );
}
