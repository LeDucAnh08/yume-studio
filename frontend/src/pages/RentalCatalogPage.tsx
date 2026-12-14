import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { ChevronDown, RotateCw, SlidersHorizontal } from 'lucide-react';
import { CustomerButton } from '@/components/customer/CustomerButton';
import {
  CustomerFormField,
  CustomerInput,
  CustomerSelect,
} from '@/components/customer/CustomerFields';
import { CustomerSurface } from '@/components/customer/CustomerSurface';
import { CustomerStatusBadge } from '@/components/customer/CustomerStatusBadge';
import { CustomerContainer } from '@/components/customer/CustomerContainer';
import { CustomerCatalogCard } from '@/components/customer/CustomerCatalogCard';
import { costumeService } from '../services/costumeService';
import PublicSiteLayout from '../components/Layout/PublicSiteLayout';
import type { RentalCatalogFilters, RentalCatalogItem } from '../types';
import { rentalDayCount, validateRentalPeriod, vietnamToday } from '../utils/rentalPeriod';
import { availableRentalSizes } from '../utils/rentalSizes';

const ITEM_KINDS = [
  { value: 'clothing', label: 'Trang phục', other: 'Trang phục khác' },
  { value: 'accessory', label: 'Phụ kiện', other: 'Phụ kiện khác' },
] as const;
const categoryName = (value: string) => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const categoryKey = (value: string) => categoryName(value).toLocaleLowerCase('vi');

export default function RentalCatalogPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const addingToRental = searchParams.get('add') === '1';
  const receiveDate = searchParams.get('receiveDate') || '';
  const returnDate = searchParams.get('returnDate') || '';
  const periodError = validateRentalPeriod(receiveDate, returnDate);
  const periodValid = !periodError;
  const days = rentalDayCount(receiveDate, returnDate);
  const periodKey = JSON.stringify({ receiveDate, returnDate });
  const choicesCache = useRef<{ key: string; items: RentalCatalogItem[] } | null>(null);
  const [catalog, setCatalog] = useState({
    key: '',
    items: [] as RentalCatalogItem[],
    choicesKey: '',
    choices: [] as RentalCatalogItem[],
    error: '',
  });
  const requestId = useRef(0);
  const itemKind = ITEM_KINDS.some((kind) => kind.value === searchParams.get('kind'))
    ? searchParams.get('kind')!
    : '';
  const selectedCategory = categoryKey(searchParams.get('category') || '');
  const groupKey = JSON.stringify([itemKind, selectedCategory]);
  const [sizeSelection, setSizeSelection] = useState({ group: '', value: '' });
  const size = sizeSelection.group === groupKey ? sizeSelection.value : '';
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [filterSelection, setFilterSelection] = useState({
    group: '',
    filters: {} as RentalCatalogFilters,
  });
  const appliedFilters = useMemo(() => {
    if (!filterSelection.filters.size || filterSelection.group === groupKey)
      return filterSelection.filters;
    const filters = { ...filterSelection.filters };
    delete filters.size;
    return filters;
  }, [filterSelection, groupKey]);
  const [filterError, setFilterError] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 744px)').matches,
  );
  const appliedFilterCount = Object.keys(appliedFilters).length;
  const requestFilters = { ...appliedFilters, receiveDate, returnDate };
  const requestKey = JSON.stringify(requestFilters);
  const loading = periodValid && catalog.key !== requestKey;
  const items = periodValid && catalog.key === requestKey ? catalog.items : [];
  const categoryItems = periodValid && catalog.choicesKey === periodKey ? catalog.choices : [];
  const error = catalog.key === requestKey ? catalog.error : '';
  const groups = ITEM_KINDS.map((kind) => {
    const grouped = new Map<string, { key: string; name: string; items: RentalCatalogItem[] }>();
    const kindItems = categoryItems.filter((item) => item.itemKind === kind.value);
    for (const item of kindItems) {
      const name = categoryName(item.category || '') || kind.other;
      const key = categoryKey(name);
      const group = grouped.get(key);
      if (group) group.items.push(item);
      else grouped.set(key, { key, name, items: [item] });
    }
    return {
      ...kind,
      count: kindItems.length,
      categories: [...grouped.values()].sort((a, b) =>
        a.key === categoryKey(kind.other)
          ? 1
          : b.key === categoryKey(kind.other)
            ? -1
            : a.name.localeCompare(b.name, 'vi'),
      ),
    };
  });
  const selectedGroup = groups
    .find((kind) => kind.value === itemKind)
    ?.categories.find((category) => category.key === selectedCategory);
  const sizes = availableRentalSizes(selectedGroup?.items || []);
  const resultItems = new Map(items.map((item) => [item._id, item]));
  const visibleGroups = groups
    .filter((kind) => !itemKind || kind.value === itemKind)
    .map((kind) => ({
      ...kind,
      categories: kind.categories
        .filter((category) => !selectedCategory || category.key === selectedCategory)
        .map((category) => ({
          ...category,
          items: category.items.flatMap((item) => {
            const result = resultItems.get(item._id);
            return result ? [result] : [];
          }),
        }))
        .filter((category) => category.items.length > 0),
    }))
    .filter((kind) => kind.categories.length > 0);
  const visibleCount = visibleGroups.reduce(
    (sum, kind) =>
      sum + kind.categories.reduce((count, category) => count + category.items.length, 0),
    0,
  );
  const selectedCategoryName = groups
    .flatMap((kind) => kind.categories)
    .find((category) => category.key === selectedCategory)?.name;
  const priceCeiling = Math.max(
    500_000,
    ...items.map((item) => item.rentalDailyPrice || 0),
    Number(minPrice) || 0,
    Number(maxPrice) || 0,
  );

  const clearSize = () => {
    setSizeSelection({ group: '', value: '' });
    setFilterSelection((previous) => {
      if (!previous.filters.size) return previous;
      const filters = { ...previous.filters };
      delete filters.size;
      return { group: '', filters };
    });
  };
  const chooseGroup = (kind = '', category = '') => {
    if (kind !== itemKind || category !== selectedCategory) clearSize();
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (kind) next.set('kind', kind);
      else next.delete('kind');
      if (category) next.set('category', category);
      else next.delete('category');
      return next;
    });
  };

  const loadCatalog = useCallback(
    async (filters: RentalCatalogFilters, key: string) => {
      const currentRequest = ++requestId.current;
      setCatalog((previous) => ({ ...previous, key: '', items: [], error: '' }));
      try {
        const period = { receiveDate: filters.receiveDate, returnDate: filters.returnDate };
        const choicesKey = JSON.stringify(period);
        const filtered =
          filters.size || filters.minPrice !== undefined || filters.maxPrice !== undefined;
        const result = costumeService.getPublicCatalog(filters);
        // Keep category/size choices independent of the currently applied filters.
        const choices = !filtered
          ? result
          : choicesCache.current?.key === choicesKey
            ? Promise.resolve(choicesCache.current.items)
            : costumeService.getPublicCatalog(period);
        const [nextItems, nextChoices] = await Promise.all([result, choices]);
        if (currentRequest === requestId.current) {
          choicesCache.current = { key: choicesKey, items: nextChoices };
          setCatalog({ key, items: nextItems, choicesKey, choices: nextChoices, error: '' });
        }
      } catch (requestError) {
        const message = isAxiosError<{ message?: string }>(requestError)
          ? requestError.response?.data?.message
          : undefined;
        if (currentRequest === requestId.current)
          setCatalog((previous) => ({
            ...previous,
            key,
            items: [],
            error: message || 'Không tải được danh mục. Vui lòng thử lại sau.',
          }));
      }
    },
    [setCatalog],
  );

  useEffect(() => {
    if (periodValid) void loadCatalog({ ...appliedFilters, receiveDate, returnDate }, requestKey);
    return () => {
      requestId.current += 1;
    };
  }, [appliedFilters, receiveDate, returnDate, periodValid, requestKey, loadCatalog]);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1128px)');
    const update = () => setFiltersOpen(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const changeDate = (name: 'receiveDate' | 'returnDate', value: string) => {
    if (addingToRental) return;
    clearSize();
    requestId.current += 1;
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(name, value);
      else next.delete(name);
      return next;
    });
  };

  const currentFilters = (): RentalCatalogFilters => {
    const filters: RentalCatalogFilters = {};
    if (selectedGroup && sizes.includes(size)) filters.size = size;
    if (minPrice.trim()) filters.minPrice = Number(minPrice);
    if (maxPrice.trim()) filters.maxPrice = Number(maxPrice);
    return filters;
  };

  const submitFilters = (event: FormEvent) => {
    event.preventDefault();
    const filters = currentFilters();
    if (
      [filters.minPrice, filters.maxPrice].some(
        (price) => price !== undefined && (!Number.isSafeInteger(price) || price < 0),
      ) ||
      (filters.minPrice !== undefined &&
        filters.maxPrice !== undefined &&
        filters.minPrice > filters.maxPrice)
    ) {
      setFilterError('Nhập khoảng giá là số nguyên không âm; giá từ không được lớn hơn giá đến.');
      setFiltersOpen(true);
      return;
    }
    setFilterError('');
    setFilterSelection({ group: groupKey, filters });
  };

  const clearFilters = () => {
    chooseGroup();
    setSizeSelection({ group: '', value: '' });
    setMinPrice('');
    setMaxPrice('');
    setFilterSelection({ group: '', filters: {} });
    setFilterError('');
  };

  return (
    <PublicSiteLayout source="costumes">
      <CustomerContainer as="section" width="listing" className="customer-catalog">
        <header className="customer-catalog__intro">
          <h1>Trang phục & phụ kiện</h1>
          <p className="customer-copy">
            {addingToRental
              ? 'Chọn thêm mẫu cho yêu cầu thuê hiện tại. Các món đã chọn được giữ nguyên.'
              : 'Chọn mẫu phù hợp, xem giá và số lượng còn trống theo kỳ thuê.'}
          </p>
          {addingToRental && (
            <Link
              className="customer-back-link"
              to={`/rental/start?${new URLSearchParams({ receiveDate, returnDate })}`}
            >
              Quay lại yêu cầu thuê
            </Link>
          )}
        </header>
        <section className="customer-catalog__period" aria-label="Kỳ thuê">
          <div className="customer-catalog__period-fields">
            <CustomerFormField label="Ngày nhận" htmlFor="catalog-receive-date" required>
              <CustomerInput
                id="catalog-receive-date"
                type="date"
                min={vietnamToday()}
                required
                value={receiveDate}
                readOnly={addingToRental}
                aria-describedby={addingToRental ? 'catalog-locked-period' : undefined}
                onChange={(event) => changeDate('receiveDate', event.target.value)}
              />
            </CustomerFormField>
            <CustomerFormField label="Ngày trả" htmlFor="catalog-return-date" required>
              <CustomerInput
                id="catalog-return-date"
                type="date"
                min={receiveDate || vietnamToday()}
                required
                value={returnDate}
                readOnly={addingToRental}
                aria-describedby={addingToRental ? 'catalog-locked-period' : undefined}
                onChange={(event) => changeDate('returnDate', event.target.value)}
              />
            </CustomerFormField>
          </div>
          <p
            className={`customer-catalog__period-count${periodError && receiveDate && returnDate ? ' customer-error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {periodError || (
              <>
                <strong>{days} ngày thuê</strong>
                <span>
                  Từ {receiveDate.split('-').reverse().join('/')} đến{' '}
                  {returnDate.split('-').reverse().join('/')}
                </span>
                <span className="sr-only">Tính cả ngày nhận và ngày trả.</span>
              </>
            )}
          </p>
          <CustomerButton type="submit" form="catalog-filters" disabled={loading || !periodValid}>
            {loading ? 'Đang kiểm tra…' : 'Xem mẫu còn trống'}
          </CustomerButton>
        </section>
        {addingToRental && (
          <p id="catalog-locked-period" className="customer-caption">
            Ngày nhận và ngày trả được giữ cố định khi thêm món. Quay lại yêu cầu thuê nếu cần đổi
            ngày.
          </p>
        )}
        <div className="customer-catalog__workspace">
          <aside className="customer-catalog__sidebar" aria-label="Bộ lọc trang phục">
            <h2 className="customer-catalog__sidebar-title">Danh mục</h2>
            {categoryItems.length > 0 && (
              <div className="customer-catalog__browse">
                <h2 className="sr-only">Chọn nhóm hàng</h2>
                <div role="group" aria-label="Nhóm hàng" className="customer-catalog__kind-options">
                  <CustomerButton
                    type="button"
                    variant="pill"
                    className="customer-catalog__choice"
                    aria-pressed={!itemKind}
                    onClick={() => chooseGroup()}
                  >
                    Tất cả{' '}
                    <span>
                      {categoryItems.length}
                      <span className="sr-only"> mẫu</span>
                    </span>
                  </CustomerButton>
                  {groups.map((kind) => (
                    <CustomerButton
                      key={kind.value}
                      type="button"
                      variant="pill"
                      className="customer-catalog__choice"
                      aria-pressed={itemKind === kind.value}
                      onClick={() => chooseGroup(kind.value)}
                    >
                      {kind.label}{' '}
                      <span>
                        {kind.count}
                        <span className="sr-only"> mẫu</span>
                      </span>
                    </CustomerButton>
                  ))}
                </div>
                <div className="customer-catalog__category-options">
                  <CustomerButton
                    type="button"
                    variant="text"
                    aria-pressed={!selectedCategory}
                    onClick={() => chooseGroup(itemKind)}
                  >
                    Tất cả danh mục
                  </CustomerButton>
                  {groups
                    .filter((kind) => (!itemKind || itemKind === kind.value) && kind.count > 0)
                    .map((kind) => (
                      <div key={kind.value} className="customer-catalog__category-row">
                        <p className={itemKind ? 'sr-only' : 'customer-caption'}>{kind.label}</p>
                        <div
                          role="group"
                          aria-label={`Danh mục ${kind.label.toLocaleLowerCase('vi')}`}
                          className="customer-catalog__category-chips"
                        >
                          {kind.categories.map((category) => (
                            <CustomerButton
                              key={category.key}
                              type="button"
                              variant="pill"
                              className="customer-catalog__choice"
                              aria-pressed={
                                itemKind === kind.value && selectedCategory === category.key
                              }
                              onClick={() => chooseGroup(kind.value, category.key)}
                            >
                              {category.name}{' '}
                              <span>
                                {category.items.length}
                                <span className="sr-only"> mẫu</span>
                              </span>
                            </CustomerButton>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}
            <details
              open={filtersOpen}
              onToggle={(event) => setFiltersOpen(event.currentTarget.open)}
              className="customer-catalog__filters"
            >
              <summary>
                <span>
                  <SlidersHorizontal aria-hidden="true" />
                  <span>Tìm theo nhu cầu</span>
                  <CustomerStatusBadge>
                    {appliedFilterCount ? `${appliedFilterCount} đang dùng` : 'Tuỳ chọn'}
                  </CustomerStatusBadge>
                </span>
                <ChevronDown aria-hidden="true" />
              </summary>
              <form
                id="catalog-filters"
                onSubmit={submitFilters}
                className="customer-catalog__filter-form"
              >
                <CustomerFormField
                  label="Kích cỡ"
                  htmlFor="catalog-size"
                  hint={
                    !selectedGroup
                      ? 'Chọn một danh mục để xem kích cỡ phù hợp.'
                      : sizes.length === 0
                        ? 'Danh mục này chưa có kích cỡ còn trống trong kỳ thuê.'
                        : `Kích cỡ còn trống trong danh mục ${selectedGroup.name}.`
                  }
                >
                  <CustomerSelect
                    id="catalog-size"
                    value={sizes.includes(size) ? size : ''}
                    disabled={!selectedGroup || loading || sizes.length === 0}
                    onChange={(event) =>
                      setSizeSelection({ group: groupKey, value: event.target.value })
                    }
                  >
                    <option value="">
                      {selectedGroup ? 'Tất cả size' : 'Chọn danh mục trước'}
                    </option>
                    {sizes.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </CustomerSelect>
                </CustomerFormField>
                <fieldset className="customer-catalog__price-range">
                  <legend>
                    Khoảng giá <span>(đ/ngày)</span>
                  </legend>
                  <div className="customer-catalog__price-inputs">
                    <CustomerFormField
                      label="Giá/ngày từ (đ)"
                      htmlFor="catalog-min-price"
                      className="customer-catalog__price-field"
                    >
                      <CustomerInput
                        id="catalog-min-price"
                        type="number"
                        min="0"
                        step="1"
                        placeholder="Từ"
                        value={minPrice}
                        onChange={(event) => setMinPrice(event.target.value)}
                      />
                    </CustomerFormField>
                    <CustomerFormField
                      label="Giá/ngày đến (đ)"
                      htmlFor="catalog-max-price"
                      className="customer-catalog__price-field"
                    >
                      <CustomerInput
                        id="catalog-max-price"
                        type="number"
                        min="0"
                        step="1"
                        placeholder="Đến"
                        value={maxPrice}
                        onChange={(event) => setMaxPrice(event.target.value)}
                      />
                    </CustomerFormField>
                  </div>
                  <div className="customer-catalog__range-controls">
                    <input
                      type="range"
                      aria-label="Giá tối thiểu"
                      min={0}
                      max={priceCeiling}
                      step={5000}
                      value={Number(minPrice) || 0}
                      onChange={(event) =>
                        setMinPrice(
                          String(
                            Math.min(
                              Number(event.target.value),
                              maxPrice ? Number(maxPrice) : priceCeiling,
                            ),
                          ),
                        )
                      }
                    />
                    <input
                      type="range"
                      aria-label="Giá tối đa"
                      min={0}
                      max={priceCeiling}
                      step={5000}
                      value={maxPrice ? Number(maxPrice) : priceCeiling}
                      onChange={(event) =>
                        setMaxPrice(
                          String(Math.max(Number(event.target.value), Number(minPrice) || 0)),
                        )
                      }
                    />
                  </div>
                  <div className="customer-catalog__range-labels" aria-hidden="true">
                    <span>0 ₫</span>
                    <span>{priceCeiling.toLocaleString('vi-VN')} ₫+</span>
                  </div>
                  {filterError && (
                    <p role="alert" className="customer-error">
                      {filterError}
                    </p>
                  )}
                </fieldset>
                <div className="customer-catalog__actions">
                  <CustomerButton
                    type="submit"
                    className="customer-catalog__filter-apply"
                    disabled={loading || !periodValid}
                  >
                    Tìm sản phẩm
                  </CustomerButton>
                  <CustomerButton type="button" variant="text" onClick={clearFilters}>
                    Xoá lọc
                  </CustomerButton>
                </div>
              </form>
            </details>
          </aside>
          <div className="customer-catalog__results">
            {periodValid && !loading && !error && visibleCount > 0 && (
              <header className="customer-catalog__results-heading">
                <div>
                  <h2>
                    {selectedCategoryName ||
                      groups.find((kind) => kind.value === itemKind)?.label ||
                      'Tất cả mẫu'}
                  </h2>
                  <p className="customer-catalog__count" role="status" aria-live="polite">
                    {visibleCount} mẫu còn trống
                  </p>
                </div>
                <p className="customer-caption">Số lượng hiển thị theo kỳ thuê đã chọn.</p>
              </header>
            )}
            {!periodValid ? (
              <CustomerSurface className="customer-catalog__empty">
                <h2 className="customer-section-title">Chọn thời gian thuê để bắt đầu</h2>
                <p className="customer-copy">
                  Danh mục sẽ hiển thị các mẫu và kích cỡ còn trống trong khoảng ngày bạn chọn.
                </p>
              </CustomerSurface>
            ) : error ? (
              <CustomerSurface role="alert" className="customer-catalog__error">
                <h2 className="customer-section-title customer-error">Không thể tải danh mục</h2>
                <p className="customer-copy">{error}</p>
                <div className="customer-catalog__actions">
                  <CustomerButton
                    type="button"
                    variant="secondary"
                    onClick={() => void loadCatalog(requestFilters, requestKey)}
                  >
                    <RotateCw aria-hidden="true" /> Thử lại
                  </CustomerButton>
                  {appliedFilterCount > 0 && (
                    <CustomerButton type="button" variant="text" onClick={clearFilters}>
                      Xoá lọc
                    </CustomerButton>
                  )}
                </div>
              </CustomerSurface>
            ) : loading ? (
              <div role="status" aria-live="polite" aria-label="Đang tải danh mục">
                <div className="customer-catalog__grid">
                  {Array.from({ length: 6 }, (_, index) => (
                    <div key={index} className="customer-catalog-card" aria-hidden="true">
                      <div className="customer-catalog-card__illustration" />
                      <div className="customer-catalog-card__meta">
                        <div className="customer-catalog__skeleton-line customer-catalog__skeleton-line--short" />
                        <div className="customer-catalog__skeleton-line" />
                        <div className="customer-catalog__skeleton-body" />
                        <div className="customer-catalog__skeleton-line" />
                        <div className="customer-catalog__skeleton-body" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : visibleCount === 0 ? (
              <CustomerSurface className="customer-catalog__empty">
                <h2 className="customer-section-title">
                  {items.length > 0
                    ? 'Danh mục đã chọn chưa có mặt hàng phù hợp'
                    : appliedFilterCount
                      ? 'Chưa tìm thấy mặt hàng phù hợp'
                      : 'Chưa có mặt hàng còn trống trong thời gian này'}
                </h2>
                <p className="customer-copy">
                  {items.length > 0
                    ? 'Hãy chọn nhóm khác hoặc xem tất cả danh mục trong khoảng thuê này.'
                    : appliedFilterCount
                      ? 'Hãy xoá bớt điều kiện lọc hoặc liên hệ studio để được tư vấn lựa chọn khác.'
                      : 'Hãy chọn khoảng ngày khác hoặc liên hệ studio để được tư vấn.'}
                </p>
                {items.length > 0 ? (
                  <CustomerButton type="button" variant="secondary" onClick={() => chooseGroup()}>
                    Xem tất cả danh mục
                  </CustomerButton>
                ) : appliedFilterCount > 0 ? (
                  <CustomerButton type="button" variant="secondary" onClick={clearFilters}>
                    Xoá bộ lọc
                  </CustomerButton>
                ) : null}
              </CustomerSurface>
            ) : (
              <>
                <div className="customer-catalog__groups">
                  {visibleGroups.map((kind) => (
                    <section
                      key={kind.value}
                      aria-labelledby={`catalog-${kind.value}-title`}
                      className="customer-catalog__kind-section"
                    >
                      <header
                        className={
                          itemKind || selectedCategory
                            ? 'sr-only'
                            : 'customer-catalog__kind-heading'
                        }
                      >
                        <h2 id={`catalog-${kind.value}-title`} className="customer-section-title">
                          {kind.label}
                        </h2>
                      </header>
                      {kind.categories.map((category, index) => (
                        <section
                          key={category.key}
                          aria-labelledby={`catalog-${kind.value}-${index}-title`}
                          className="customer-catalog__category-section"
                        >
                          <header
                            className={
                              selectedCategory ? 'sr-only' : 'customer-catalog__category-heading'
                            }
                          >
                            <h3 id={`catalog-${kind.value}-${index}-title`}>{category.name}</h3>
                            <CustomerStatusBadge>{category.items.length} mẫu</CustomerStatusBadge>
                          </header>
                          <div className="customer-catalog__grid">
                            {category.items.map((item) => (
                              <CustomerCatalogCard
                                key={item._id}
                                item={item}
                                receiveDate={receiveDate}
                                returnDate={returnDate}
                                addingToRental={addingToRental}
                              />
                            ))}
                          </div>
                        </section>
                      ))}
                    </section>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        <p className="customer-caption customer-catalog__note">
          Hàng được giữ sau khi bạn xác nhận thuê và studio ghi nhận đủ tiền cọc.
        </p>
      </CustomerContainer>
    </PublicSiteLayout>
  );
}
