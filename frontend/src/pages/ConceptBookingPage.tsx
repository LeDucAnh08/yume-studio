import {
  getSalePreparation,
  savePreparedProposal,
  stopSalePreparation,
} from '../services/saleProposalService';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CalendarDays, Clock3, Coins, UserRound } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import PublicSiteLayout from '../components/Layout/PublicSiteLayout';
import {
  CustomerInput,
  CustomerTextarea,
  CustomerSelect,
} from '../components/customer/CustomerFields';
import {
  normalizePhone,
  validatePhone,
  validateText,
  validateReferences,
  validateCustomerContainer,
} from '../utils/customerValidation';
import { useAuth } from '../context/AuthContext';
import { customerEmailVerificationEnabled } from '../config/features';
import {
  Catalog,
  Slot,
  conceptError,
  conceptService,
  money,
  vnTime,
} from '../services/conceptService';
import '../styles/concept.css';
import ConceptTimePicker from './ConceptTimePicker';
import ConceptPhotographerSelection from './ConceptPhotographerSelection';
import { CustomerImage } from '../components/customer/CustomerImage';
import '../styles/concept-photographer.css';
import '../styles/concept-preparation.css';
import '../styles/concept-review.css';
import '../styles/customer-booking-visual.css';
import {
  studioDay,
  addCalendarDays as addDay,
  calendarMonth,
  calendarDays,
  studioShortDateLabel,
  studioTime,
} from '../services/conceptCalendar';

import {
  CONCEPT_DRAFT_KEY,
  conceptBookingPath,
  conceptScreens,
  readConceptDraft as readDraft,
  writeConceptDraft,
  validWardrobeMeasurements,
  type ConceptDraft as Draft,
} from '../services/conceptDraft';
export { CONCEPT_DRAFT_KEY } from '../services/conceptDraft';
const today = () => studioDay();
export default function ConceptBookingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { packageId, screen } = useParams();
  const screenIndex = conceptScreens.indexOf(
    (screen === 'brief' ? 'costumes' : screen) as (typeof conceptScreens)[number],
  );
  const step = screenIndex < 0 ? 2 : screenIndex + 2;
  const [draft, setDraft] = useState<Draft>(() => {
    const passed = location.state?.conceptDraft as Draft | undefined;
    const saved = readDraft(user?._id || null);
    if (
      passed &&
      passed.ownerId === user?._id &&
      passed.restorationId &&
      saved.restorationId === passed.restorationId
    )
      return saved;
    return passed?.ownerId === (user?._id || null)
      ? {
          ...saved,
          ...passed,
          wardrobeMeasurements: Array.isArray(passed.wardrobeMeasurements)
            ? passed.wardrobeMeasurements
            : [],
        }
      : saved;
  });
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [month, setMonth] = useState(() =>
      Number.isFinite(Date.parse(draft.startAt))
        ? [calendarMonth(studioDay(draft.startAt)), calendarMonth(today())].sort()[1]
        : calendarMonth(today()),
    ),
    [days, setDays] = useState<Record<string, Slot[]>>({}),
    [day, setDay] = useState(() =>
      Number.isFinite(Date.parse(draft.startAt)) ? studioDay(draft.startAt) : today(),
    ),
    [loadingDays, setLoadingDays] = useState(false),
    [availabilityError, setAvailabilityError] = useState(''),
    [availabilityRetry, setAvailabilityRetry] = useState(0);
  const preparationRef = useRef<HTMLFormElement>(null);
  const [accepted, setAccepted] = useState(false);
  const [fallbackPhotographerName, setFallbackPhotographerName] = useState('');
  const loadedMonths = useRef<Record<string, number>>({});
  const pkg = catalog?.packages.find((p) => p._id === draft.packageId);
  const slot = useMemo(() => {
    const live = Object.values(days)
      .flat()
      .find((s) => s.startAt === draft.startAt);
    if (live) return live;
    if (step === 2 || !pkg || !draft.startAt || !Array.isArray(draft.availablePhotographers)) {
      return undefined;
    }
    return {
      startAt: draft.startAt,
      endAt: new Date(Date.parse(draft.startAt) + pkg.durationMinutes * 60000).toISOString(),
      photographers: draft.availablePhotographers,
    };
  }, [days, draft.startAt, draft.availablePhotographers, pkg, step]);
  const photographer = useMemo(() => {
    const fromSlot = slot?.photographers.find((p) => p._id === draft.photographerId);
    if (fromSlot?.name) return fromSlot;
    if (draft.photographerId && (draft.photographerName || fallbackPhotographerName)) {
      return {
        _id: draft.photographerId,
        name: draft.photographerName || fallbackPhotographerName,
      };
    }
    return fromSlot;
  }, [slot, draft.photographerId, draft.photographerName, fallbackPhotographerName]);
  const packageImage =
    catalog?.concepts.find((c) => c._id === pkg?.concept)?.coverUrl || pkg?.imageUrl;
  const validContact =
    !validateText(draft.contactName, 'Họ tên liên hệ', 100) &&
    !validatePhone(draft.phone) &&
    Number.isInteger(draft.people) &&
    draft.people >= (pkg?.minPeople || 1) &&
    draft.people <= (pkg?.maxPeople || 1);
  const update = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch, key: crypto.randomUUID() }));
    setAccepted(false);
    setError('');
  };
  useEffect(() => {
    const abort = new AbortController();
    conceptService
      .catalog(abort.signal)
      .then(setCatalog)
      .catch((e) => {
        if (!abort.signal.aborted) setError(conceptError(e));
      });
    return () => abort.abort();
  }, []);
  useEffect(() => {
    setDraft((current) =>
      current.ownerId === (user?._id || null) ? current : readDraft(user?._id || null),
    );
  }, [user?._id]);
  useEffect(() => {
    const fixedPeople = pkg?.minPeople || 1;
    if (pkg?.maxPeople === fixedPeople) {
      setDraft((current) =>
        current.people === fixedPeople && current.wardrobeMeasurements.length <= fixedPeople
          ? current
          : {
              ...current,
              people: fixedPeople,
              wardrobeMeasurements: current.wardrobeMeasurements.slice(0, fixedPeople),
              key: crypto.randomUUID(),
            },
      );
      return;
    }
    if ((pkg?.minPeople || 1) > draft.people) {
      setDraft((current) => ({
        ...current,
        people: pkg?.minPeople || 1,
        key: crypto.randomUUID(),
      }));
    }
  }, [pkg?.minPeople, pkg?.maxPeople, draft.people]);
  useEffect(() => {
    writeConceptDraft({ ...draft, step });
  }, [draft, step]);
  useEffect(() => {
    if (!pkg || step !== 2) {
      setLoadingDays(false);
      return;
    }
    const cacheKey = pkg._id + ':' + month;
    if (loadedMonths.current[cacheKey] && Date.now() - loadedMonths.current[cacheKey] < 30000) {
      setLoadingDays(false);
      setAvailabilityError('');
      return;
    }
    const abort = new AbortController();
    setLoadingDays(true);
    setAvailabilityError('');
    const pending = calendarDays(month).filter(
      (date) => date >= today() && date <= addDay(today(), catalog?.settings.horizonDays || 90),
    );
    const results: Record<string, Slot[]> = {};
    // Check photographer availability once on the date/time step.
    Promise.all(
      Array.from({ length: Math.min(4, pending.length) }, async () => {
        while (pending.length && !abort.signal.aborted) {
          const date = pending.shift()!;
          results[date] = (
            await conceptService.availability(pkg._id, date, abort.signal)
          ).slots.filter((candidate) => Date.parse(candidate.startAt) > Date.now());
        }
      }),
    )
      .then(() => {
        if (!abort.signal.aborted) {
          setDays((current) => ({ ...current, ...results }));
          loadedMonths.current[cacheKey] = Date.now();
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) setAvailabilityError(conceptError(e));
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoadingDays(false);
      });
    return () => abort.abort();
  }, [pkg, month, step, availabilityRetry, catalog?.settings.horizonDays]);
  useEffect(() => {
    if (step <= 3 || !draft.photographerId || photographer?.name) return;
    const abort = new AbortController();
    conceptService
      .photographer(draft.photographerId, abort.signal)
      .then((profile) => {
        if (!abort.signal.aborted && profile.name) setFallbackPhotographerName(profile.name);
      })
      .catch(() => {});
    return () => abort.abort();
  }, [step, draft.photographerId, photographer?.name]);
  const next = () => {
    if (step === 2 && draft.startAt && Date.parse(draft.startAt) <= Date.now()) {
      update({
        startAt: '',
        photographerId: '',
        photographerName: '',
        availablePhotographers: undefined,
      });
      setError('Khung giờ đã qua. Vui lòng chọn khung giờ khác.');
      loadedMonths.current = {};
      setAvailabilityRetry((value) => value + 1);
      return;
    }
    if (
      !pkg ||
      (step === 2 && (!slot || loadingDays || !!availabilityError)) ||
      (step === 3 && !photographer)
    ) {
      setError('Hoàn tất lựa chọn trước khi tiếp tục.');
      return;
    }
    const preparationValid = step !== 4 || validateCustomerContainer(preparationRef.current);
    if (
      step === 4 &&
      pkg.costumeCount > 0 &&
      !validWardrobeMeasurements(draft.wardrobeMeasurements, draft.people)
    ) {
      setError('Điền size, chiều cao và cân nặng cho từng người.');
      return;
    }
    if (step === 4 && !validContact) {
      setError('Kiểm tra họ tên, số điện thoại và số người.');
      return;
    }
    if (!preparationValid) {
      setError('Vui lòng kiểm tra các trường được đánh dấu trước khi tiếp tục.');
      return;
    }
    const nextStep = Math.min(5, step + 1);
    update({
      step: nextStep,
      ...(step === 2 && slot ? { availablePhotographers: slot.photographers } : {}),
    });
    navigate(conceptBookingPath(draft.packageId, conceptScreens[nextStep - 2]));
  };
  const submit = async () => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    if (
      (customerEmailVerificationEnabled && !user.emailVerifiedAt && !getSalePreparation()) ||
      !pkg
    )
      return;
    if (!accepted) {
      setError('Vui lòng xác nhận đồng ý điều khoản đặt chụp trước khi gửi.');
      return;
    }
    if (!draft.photographerId || Date.parse(draft.startAt) <= Date.now()) {
      setError(
        'Khung giờ hoặc thợ chụp không còn khả dụng. Vui lòng chọn lại thời gian hoặc thợ; các thông tin đã nhập vẫn được giữ.',
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = {
        packageId: pkg._id,
        packageVersion: pkg.version,
        startAt: draft.startAt,
        photographerId: draft.photographerId,
        costumes: [],
        wardrobeMeasurements: pkg.costumeCount > 0 ? draft.wardrobeMeasurements : [],
        contactName: draft.contactName,
        phone: normalizePhone(draft.phone),
        people: draft.people,
        brief: draft.brief,
        references: draft.referencesText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        accepted,
      };
      if (getSalePreparation()) {
        const proposal = await savePreparedProposal('concept', payload);
        sessionStorage.removeItem(CONCEPT_DRAFT_KEY);
        stopSalePreparation();
        navigate(`/sales/order-proposals/${proposal._id}`);
        return;
      }
      const order = await conceptService.checkout(payload, draft.key);
      sessionStorage.removeItem(CONCEPT_DRAFT_KEY);
      navigate(`/account/concept-orders/${order._id}?payment=deposit`, {
        state: { conceptDraft: draft },
      });
    } catch (e) {
      setError(conceptError(e));
    } finally {
      setBusy(false);
    }
  };
  if (catalog && (!pkg || !packageId || draft.packageId !== packageId || screenIndex < 0))
    return (
      <Navigate
        to={packageId ? `/concept-booking/packages/${packageId}` : '/concept-booking'}
        replace
      />
    );
  if (screen === 'brief')
    return <Navigate to={conceptBookingPath(packageId || draft.packageId, 'costumes')} replace />;
  if (catalog && step > 2 && !Number.isFinite(Date.parse(draft.startAt)))
    return <Navigate to={conceptBookingPath(draft.packageId)} replace />;
  if (catalog && step > 3 && !draft.photographerId)
    return <Navigate to={conceptBookingPath(draft.packageId, 'photographer')} replace />;
  if (
    pkg &&
    step > 4 &&
    (!validContact ||
      !!validateReferences(draft.referencesText) ||
      draft.brief.length > 4000 ||
      (pkg.costumeCount > 0 &&
        !validWardrobeMeasurements(draft.wardrobeMeasurements, draft.people)))
  )
    return <Navigate to={conceptBookingPath(draft.packageId, 'costumes')} replace />;
  return (
    <PublicSiteLayout source="concepts">
      <div
        className={
          step === 2
            ? 'concept-time-page'
            : step === 3
              ? 'concept-photographer-selection-page'
              : `concept-workspace concept-booking-flow${step === 4 ? ' concept-preparation-page' : ''}${step === 5 ? ' concept-review-page' : ''}`
        }
      >
        {step > 3 && (
          <header>
            <Link
              className="app-back-link concept-wizard-back"
              to={conceptBookingPath(draft.packageId, conceptScreens[step - 3])}
            >
              <ArrowLeft size={18} aria-hidden="true" />
              {
                (
                  {
                    4: 'Quay lại chọn thợ',
                    5: 'Quay lại thông tin buổi chụp',
                  } as Record<number, string>
                )[step]
              }
            </Link>
            <h1>{step === 4 ? 'Thông tin buổi chụp' : 'Kiểm tra trước khi đặt cọc'}</h1>
            {step === 5 ? (
              <p>Xem lại thông tin buổi chụp trước khi chuyển sang thanh toán cọc.</p>
            ) : (
              <p>Một vài thông tin để studio chuẩn bị buổi chụp phù hợp với bạn.</p>
            )}
          </header>
        )}
        {error && (
          <p role="alert" className="concept-error">
            {error}
          </p>
        )}
        {!catalog && !error && <p role="status">Đang tải gói chụp…</p>}
        {step === 2 && pkg && (
          <ConceptTimePicker
            pkg={pkg}
            image={catalog?.concepts.find((c) => c._id === pkg.concept)?.coverUrl || pkg.imageUrl}
            month={month}
            firstDay={today()}
            lastDay={addDay(today(), catalog?.settings.horizonDays || 90)}
            day={day}
            days={days}
            loading={loadingDays}
            error={availabilityError}
            selected={slot}
            selectionUnavailable={!!draft.startAt && !slot && !loadingDays && !availabilityError}
            onMonth={setMonth}
            onDay={(value) => {
              setDay(value);
              if (!Number.isFinite(Date.parse(draft.startAt)) || studioDay(draft.startAt) !== value)
                update({
                  startAt: '',
                  photographerId: '',
                  photographerName: '',
                  availablePhotographers: undefined,
                  costumes: [],
                });
            }}
            onSlot={(startAt) => {
              const selectedSlot = Object.values(days)
                .flat()
                .find((s) => s.startAt === startAt);
              update({
                startAt,
                photographerId: '',
                photographerName: '',
                availablePhotographers: selectedSlot?.photographers ?? [],
                costumes: [],
              });
            }}
            onRetry={() => {
              loadedMonths.current = {};
              setAvailabilityRetry((value) => value + 1);
            }}
            onNext={next}
          />
        )}
        {step === 3 && pkg && (
          <ConceptPhotographerSelection
            pkg={pkg}
            startAt={draft.startAt}
            slot={slot}
            selectedId={draft.photographerId}
            loading={false}
            error=""
            onRetry={() => navigate(conceptBookingPath(pkg._id, 'date'))}
            onNext={next}
          />
        )}
        {step === 4 && pkg && (
          <form
            ref={preparationRef}
            className="concept-preparation"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              next();
            }}
          >
            <div className="concept-preparation-layout">
              <div className="concept-preparation-fields">
                <section aria-labelledby="preparation-contact">
                  <h2 id="preparation-contact">Thông tin liên hệ</h2>
                  <div className="concept-preparation-contact">
                    <label>
                      Họ tên liên hệ
                      <CustomerInput
                        required
                        autoComplete="name"
                        maxLength={100}
                        value={draft.contactName}
                        onChange={(e) => update({ contactName: e.target.value })}
                      />
                    </label>
                    <label>
                      Số điện thoại
                      <CustomerInput
                        required
                        type="tel"
                        maxLength={25}
                        autoComplete="tel"
                        value={draft.phone}
                        onChange={(e) => update({ phone: e.target.value })}
                      />
                    </label>
                  </div>
                </section>
                <section aria-labelledby="preparation-wardrobe">
                  <h2 id="preparation-wardrobe">Trang phục</h2>
                  <p>
                    {pkg.costumeCount > 0
                      ? `Gói đã bao gồm tối đa ${pkg.costumeCount} bộ trang phục. Studio chuẩn bị theo concept và số đo của bạn.`
                      : 'Gói sử dụng trang phục cá nhân. Bạn chuẩn bị theo gợi ý trong chi tiết gói.'}
                  </p>
                  {(pkg.minPeople || 1) === pkg.maxPeople ? (
                    <p className="concept-preparation-fixed-people">
                      Số người tham gia <strong>{pkg.minPeople || 1} người</strong>
                    </p>
                  ) : (
                    <label className="concept-preparation-people">
                      Số người tham gia
                      <CustomerSelect
                        value={draft.people}
                        onChange={(e) => {
                          const people = Number(e.target.value);
                          update({
                            people,
                            wardrobeMeasurements: Array.from(
                              { length: people },
                              (_, i) =>
                                draft.wardrobeMeasurements[i] || {
                                  size: '',
                                  heightCm: 0,
                                  weightKg: 0,
                                },
                            ),
                          });
                        }}
                      >
                        {Array.from(
                          { length: pkg.maxPeople - (pkg.minPeople || 1) + 1 },
                          (_, i) => (pkg.minPeople || 1) + i,
                        ).map((people) => (
                          <option key={people} value={people}>
                            {people} người
                          </option>
                        ))}
                      </CustomerSelect>
                    </label>
                  )}
                  {pkg.costumeCount > 0 &&
                    Array.from({ length: draft.people }, (_, index) => {
                      const row = draft.wardrobeMeasurements[index] || {
                        size: '',
                        heightCm: 0,
                        weightKg: 0,
                      };
                      const change = (patch: Partial<typeof row>) =>
                        update({
                          wardrobeMeasurements: Array.from({ length: draft.people }, (_, i) => ({
                            ...(draft.wardrobeMeasurements[i] || {
                              size: '',
                              heightCm: 0,
                              weightKg: 0,
                            }),
                            ...(i === index ? patch : {}),
                          })),
                        });
                      return (
                        <fieldset className="concept-preparation-person" key={index}>
                          <legend>Người {index + 1}</legend>
                          <div className="concept-preparation-measurements">
                            <label>
                              Size thường mặc
                              <CustomerInput
                                required
                                aria-label={`Size người ${index + 1}`}
                                maxLength={12}
                                placeholder="Ví dụ: M, L, XL"
                                value={row.size}
                                onChange={(e) => change({ size: e.target.value })}
                              />
                            </label>
                            <label>
                              Chiều cao (cm)
                              <CustomerInput
                                required
                                aria-label={`Chiều cao người ${index + 1}`}
                                type="number"
                                min={30}
                                max={250}
                                step="0.1"
                                inputMode="decimal"
                                placeholder="Ví dụ: 165"
                                value={row.heightCm || ''}
                                onChange={(e) => change({ heightCm: Number(e.target.value) })}
                              />
                            </label>
                            <label>
                              Cân nặng (kg)
                              <CustomerInput
                                required
                                aria-label={`Cân nặng người ${index + 1}`}
                                type="number"
                                min={1}
                                max={350}
                                step="0.1"
                                inputMode="decimal"
                                placeholder="Ví dụ: 55"
                                value={row.weightKg || ''}
                                onChange={(e) => change({ weightKg: Number(e.target.value) })}
                              />
                            </label>
                          </div>
                        </fieldset>
                      );
                    })}
                </section>
                <section aria-labelledby="preparation-ideas">
                  <h2 id="preparation-ideas">Mong muốn cho buổi chụp</h2>
                  <label>
                    Ý tưởng và yêu cầu
                    <CustomerTextarea
                      maxLength={4000}
                      placeholder="Chia sẻ phong cách, cảm xúc hoặc điều bạn muốn lưu lại trong bộ ảnh..."
                      value={draft.brief}
                      onChange={(e) => update({ brief: e.target.value })}
                    />
                  </label>
                  <label>
                    Link ảnh mẫu
                    <span className="concept-preparation-hint">Mỗi dòng một link HTTPS.</span>
                    <CustomerTextarea
                      className="concept-preparation-references"
                      data-validation="https-lines"
                      maxLength={10009}
                      rows={1}
                      placeholder="Ví dụ: https://..."
                      value={draft.referencesText}
                      onChange={(e) => update({ referencesText: e.target.value })}
                    />
                  </label>
                </section>
              </div>
              <aside className="concept-preparation-summary" aria-labelledby="preparation-summary">
                <h2 id="preparation-summary">Thông tin đặt chụp</h2>
                {packageImage && (
                  <CustomerImage
                    src={packageImage}
                    alt={pkg.name}
                    width={640}
                    height={336}
                    priority
                  />
                )}
                <h3>{pkg.name}</h3>
                <p>
                  {pkg.durationMinutes} phút · {pkg.retouchQuota} ảnh chỉnh sửa
                </p>
                <dl>
                  <div>
                    <dt>
                      <CalendarDays size={20} aria-hidden="true" />
                      <span className="sr-only">Ngày chụp</span>
                    </dt>
                    <dd>{studioShortDateLabel(studioDay(draft.startAt))}</dd>
                  </div>
                  <div>
                    <dt>
                      <Clock3 size={20} aria-hidden="true" />
                      <span className="sr-only">Giờ chụp</span>
                    </dt>
                    <dd>
                      {studioTime(draft.startAt)}–
                      {studioTime(
                        new Date(
                          Date.parse(draft.startAt) + pkg.durationMinutes * 60000,
                        ).toISOString(),
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>
                      <UserRound size={20} aria-hidden="true" />
                      <span className="sr-only">Thợ chụp</span>
                    </dt>
                    <dd>{photographer?.name || 'Đang tải thông tin thợ…'}</dd>
                  </div>
                  <div>
                    <dt>
                      <Coins size={20} aria-hidden="true" />
                      <span className="sr-only">Giá gói</span>
                    </dt>
                    <dd>
                      <strong>{money(pkg.price)}</strong>
                    </dd>
                  </div>
                </dl>
              </aside>
            </div>
            <footer className="concept-preparation-footer">
              <div>
                <button type="submit">
                  Tiếp tục <ArrowRight size={19} aria-hidden="true" />
                </button>
                <p>Tiếp theo: kiểm tra &amp; đặt cọc</p>
              </div>
            </footer>
          </form>
        )}
        {step === 5 && pkg && (
          <section className="concept-review">
            <ol className="concept-checkout-progress" aria-label="Tiến trình đặt cọc">
              <li aria-current="step">
                <span>1</span> Kiểm tra thông tin
              </li>
              <li>
                <span>2</span> Thanh toán cọc
              </li>
            </ol>
            <div className="concept-review-layout">
              <div className="concept-review-details">
                <section className="concept-review-block">
                  <h2>Buổi chụp của bạn</h2>
                  <dl className="concept-review-facts">
                    <div>
                      <dt>Gói chụp</dt>
                      <dd>{pkg.name}</dd>
                    </div>
                    <div>
                      <dt>Thời gian</dt>
                      <dd>
                        {vnTime(draft.startAt)} · {pkg.durationMinutes} phút
                      </dd>
                    </div>
                    <div>
                      <dt>Thợ chụp</dt>
                      <dd>{photographer?.name || 'Đang tải thông tin thợ…'}</dd>
                    </div>
                    <div>
                      <dt>Số người</dt>
                      <dd>{draft.people} người</dd>
                    </div>
                  </dl>
                </section>
                <section className="concept-review-block">
                  <h2>Thông tin liên hệ</h2>
                  <dl className="concept-review-facts">
                    <div>
                      <dt>Họ tên</dt>
                      <dd>{draft.contactName}</dd>
                    </div>
                    <div>
                      <dt>Số điện thoại</dt>
                      <dd>{draft.phone}</dd>
                    </div>
                  </dl>
                </section>
                {pkg.costumeCount > 0 && (
                  <section className="concept-review-block">
                    <h2>Thông tin trang phục</h2>
                    <ul>
                      {draft.wardrobeMeasurements.map((row, i) => (
                        <li key={i}>
                          Người {i + 1} · Size {row.size} · {row.heightCm} cm · {row.weightKg} kg
                        </li>
                      ))}
                    </ul>
                    <p className="concept-review-muted">
                      Studio chuẩn bị trang phục theo số đo bạn đã cung cấp.
                    </p>
                  </section>
                )}
                <section className="concept-review-block">
                  <h2>Ý tưởng buổi chụp</h2>
                  <p className="concept-review-brief">{draft.brief || 'Chưa có yêu cầu riêng.'}</p>
                  {draft.referencesText
                    .split('\n')
                    .map((url) => url.trim())
                    .filter(Boolean)
                    .map((url, i) => (
                      <p key={i}>
                        <a
                          href={/^https?:\/\//i.test(url) ? url : undefined}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {url}
                        </a>
                      </p>
                    ))}
                </section>
                <section className="concept-review-block concept-review-policy">
                  <h2>Chính sách đặt lịch</h2>
                  <p>
                    Một lần đổi lịch miễn phí trước 48 giờ. Hủy trước ≥48 giờ hoàn cọc; 24–48 giờ
                    giữ nửa cọc; dưới 24 giờ giữ toàn bộ cọc. Hai vòng feedback miễn phí; ảnh thêm{' '}
                    {money(pkg.extraPhotoPrice)}/ảnh.
                  </p>
                </section>
              </div>
              <aside className="concept-review-summary" aria-label="Chi phí buổi chụp">
                {packageImage && (
                  <CustomerImage src={packageImage} alt={pkg.name} width={640} height={360} />
                )}
                <div className="concept-review-summary-body">
                  <p className="concept-eyebrow">CHI PHÍ BUỔI CHỤP</p>
                  <h2>{pkg.name}</h2>
                  <dl>
                    <div>
                      <dt>Giá gói</dt>
                      <dd>{money(pkg.price)}</dd>
                    </div>
                    <div className="concept-review-deposit">
                      <dt>
                        Đặt cọc hôm nay <small>30% giá gói</small>
                      </dt>
                      <dd>{money(Math.ceil(pkg.price * 0.3))}</dd>
                    </div>
                    <div>
                      <dt>Còn lại sau cọc</dt>
                      <dd>{money(pkg.price - Math.ceil(pkg.price * 0.3))}</dd>
                    </div>
                  </dl>
                  <p className="concept-review-muted">
                    Ở bước tiếp theo, bạn có 15 phút để thanh toán cọc và xác nhận lịch chụp.
                  </p>
                  {!user ? (
                    <button onClick={() => void submit()}>Đăng nhập để tiếp tục</button>
                  ) : customerEmailVerificationEnabled &&
                    !user.emailVerifiedAt &&
                    !getSalePreparation() ? (
                    <p>
                      Xác thực email trước khi đặt cọc.{' '}
                      <Link to="/account/profile">Cập nhật và xác thực email</Link>. Thông tin buổi
                      chụp đã được lưu.
                    </p>
                  ) : (
                    <>
                      <label className="concept-check">
                        <input
                          type="checkbox"
                          checked={accepted}
                          onChange={(e) => setAccepted(e.target.checked)}
                        />
                        Tôi đồng ý giá gói, tiền cọc, phí ảnh thêm và chính sách đổi/hủy.
                      </label>
                      <button
                        className="concept-checkout-next"
                        disabled={busy || !draft.photographerId}
                        onClick={() => void submit()}
                      >
                        {busy ? 'Đang chuyển đến thanh toán…' : 'Tiếp theo'}
                        <ArrowRight size={19} aria-hidden="true" />
                      </button>
                      <p className="concept-review-next-hint">Tiếp theo: thanh toán cọc</p>
                    </>
                  )}
                </div>
              </aside>
            </div>
          </section>
        )}
      </div>
    </PublicSiteLayout>
  );
}
