import { studioDay } from '../services/conceptCalendar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { DepositCheckout } from '../components/customer/DepositCheckout';
import {
  conceptBookingPath,
  conceptDraftFromOrder,
  writeConceptDraft,
  type ConceptDraft,
} from '../services/conceptDraft';
import '../styles/concept-review.css';
import { useAuth } from '../context/AuthContext';
import { isPersonalPhotographer } from '../utils/staffRole';
import { PhotographerOrder } from '../components/PhotographerOrder';
import {
  ConceptOrder,
  Photographer,
  Slot,
  conceptError,
  conceptService,
  conceptStatus,
  conceptOrderStageLabels,
  money,
  vnTime,
} from '../services/conceptService';
import { paymentService } from '../services/paymentService';
import ConceptAlbumPanel from './ConceptAlbumPanel';
import { ConceptDeliveryWorkspace } from '../components/ConceptDeliveryWorkspace';
import '../styles/concept.css';
import { PaymentCountdown } from '../components/customer/PaymentCountdown';
import { usePaymentClock } from '../components/customer/usePaymentClock';
import { useCustomerAppearance } from '../components/customer/CustomerAppearance';
import { CustomerOrderProfile } from '../components/customer/CustomerOrderProfile';
import { ConceptOrderProgress } from '../components/customer/ConceptOrderProgress';
import { CustomerPriceBreakdown } from '../components/customer/CustomerPriceBreakdown';
import { CustomerPrice } from '../components/customer/CustomerPrice';
import {
  OrderButton as Button,
  OrderInput as Input,
  OrderMoneyInput as MoneyInput,
  OrderSelect as Select,
  OrderTextarea as Textarea,
} from '../components/customer/CustomerOrderControls';
import '../styles/customer-orders.css';
import '../styles/concept-order-detail.css';
import { AdminConceptOrder } from '../components/AdminConceptOrder';
import { OrderDeadlineBanner } from '../components/OrderDeadlineBanner';
import { getConceptDeadline } from '../utils/orderDeadline';

export default function ConceptOrderPage() {
  const customer = useCustomerAppearance();
  const { id = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const ordersReturnTo = location.state?.ordersReturnTo;
  const ordersPath =
    typeof ordersReturnTo === 'string' &&
    (ordersReturnTo === '/account/orders' || ordersReturnTo.startsWith('/account/orders?'))
      ? ordersReturnTo
      : '/account/orders?tab=concepts';
  const depositOnly = new URLSearchParams(location.search).get('payment') === 'deposit';
  const { user } = useAuth();
  const staffReturnTo = location.state?.bookingOrdersReturnTo;
  const staffOrdersPath =
    typeof staffReturnTo === 'string' &&
    (staffReturnTo === '/' ||
      staffReturnTo.startsWith('/?') ||
      staffReturnTo === '/schedules' ||
      staffReturnTo === '/workflow-bookings' ||
      staffReturnTo.startsWith('/workflow-bookings?'))
      ? staffReturnTo
      : '/workflow-bookings?service=concept';
  const now = usePaymentClock();
  const [order, setOrder] = useState<ConceptOrder | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [adminTab, setAdminTab] = useState({ orderId: '', value: 'overview' });
  const [staff, setStaff] = useState<Photographer[]>([]),
    [editor, setEditor] = useState(''),
    [refund, setRefund] = useState(''),
    [reference, setReference] = useState('');
  const [receiptId, setReceiptId] = useState(''),
    [paymentId, setPaymentId] = useState(''),
    [reconcileNote, setReconcileNote] = useState('');
  const [exceptionNote, setExceptionNote] = useState(''),
    [exceptionRefund, setExceptionRefund] = useState('');
  const [day, setDay] = useState(''),
    [slots, setSlots] = useState<Slot[]>([]),
    [newTime, setNewTime] = useState(''),
    [cancel, setCancel] = useState(false);
  const [replacementPhotographerId, setReplacementPhotographerId] = useState(''),
    [confirmEmergencyRefund, setConfirmEmergencyRefund] = useState(false);
  const retry = useRef<{ signature: string; key: string } | null>(null);
  const load = useCallback(async () => {
    const result = await conceptService.order(id);
    setOrder(result);
  }, [id]);
  useEffect(() => {
    let active = true;
    conceptService
      .order(id)
      .then((r) => {
        if (active) setOrder(r);
      })
      .catch((e) => {
        if (active) setError(conceptError(e));
      });
    return () => {
      active = false;
    };
  }, [id, user?._id]);
  const pending = order?.paymentRequests.some((p) => p.status === 'pending');
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) load().catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [pending, load, busy]);
  useEffect(() => {
    if (!order?.canManage) return;
    let active = true;
    conceptService
      .staff()
      .then((r) => {
        if (active) setStaff(r);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [order?.canManage]);
  const packageId = order?.package,
    photographerId = order?.photographer;
  useEffect(() => {
    if (!day || !packageId) return;
    const abort = new AbortController();
    setNewTime('');
    conceptService
      .availability(packageId, day, abort.signal)
      .then((r) =>
        setSlots(r.slots.filter((s) => s.photographers.some((p) => p._id === photographerId))),
      )
      .catch((e) => {
        if (!abort.signal.aborted) setError(conceptError(e));
      });
    return () => abort.abort();
  }, [day, packageId, photographerId]);
  const command = async (op: string, body: Record<string, unknown> = {}) => {
    if (!order) return;
    if (
      op === 'reschedule' &&
      (typeof body.startAt !== 'string' ||
        !Number.isFinite(Date.parse(body.startAt)) ||
        Date.parse(body.startAt) <= Date.now() ||
        !slots.some((slot) => slot.startAt === body.startAt))
    ) {
      setError('Vui lòng chọn ngày và khung giờ mới còn trống trong tương lai.');
      return;
    }
    setBusy(true);
    setError('');
    const payload = { ...body, expectedVersion: order.version };
    const signature = JSON.stringify({ op, ...payload });
    if (retry.current?.signature !== signature)
      retry.current = { signature, key: crypto.randomUUID() };
    try {
      const updated = await conceptService.command(id, op, payload, retry.current.key);
      setOrder({
        ...updated,
        photographerName:
          updated.photographerName ??
          (updated.photographer === order.photographer ? order.photographerName : undefined),
        editorName:
          updated.editorName ?? (updated.editor === order.editor ? order.editorName : undefined),
      });
      retry.current = null;
      setCancel(false);
      setReplacementPhotographerId('');
      setConfirmEmergencyRefund(false);
    } catch (e) {
      setError(conceptError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!order)
    return (
      <div className={customer ? 'customer-orders customer-orders--detail' : 'admin-concept-page'}>
        <p role={error ? 'alert' : 'status'}>{error || 'Đang tải hồ sơ…'}</p>
      </div>
    );
  const previewHours =
    (Math.min(Date.parse(order.startAt), Date.parse(order.originalStartAt)) - now) / 3600000;
  const retained =
    order.status === 'awaiting_deposit'
      ? 0
      : previewHours >= 48
        ? 0
        : previewHours >= 24
          ? Math.ceil(order.snapshot.deposit / 2)
          : order.snapshot.deposit;
  const isAdminStaff = !customer && !!user?.roles?.some((r) => r === 0 || r === 1);
  const visiblePaymentRequests = order.paymentRequests.filter((p) => {
    if ((depositOnly && p.kind !== 'deposit') || (order.isOwner && p.kind === 'deposit'))
      return false;
    const isInactive =
      p.status === 'expired' ||
      p.status === 'void' ||
      (p.status === 'pending' && Date.parse(p.expiresAt) <= now);
    if (isInactive) {
      const hasNewerActiveOrPaid = order.paymentRequests.some(
        (other) =>
          other.id !== p.id &&
          other.kind === p.kind &&
          (other.status === 'paid' ||
            (other.status === 'pending' && Date.parse(other.expiresAt) > now)),
      );
      if (hasNewerActiveOrPaid) return false;
    }
    return true;
  });
  const paymentCards = (
    <div className="concept-payments">
      {visiblePaymentRequests.map((p) => (
        <article
          className={
            customer && !depositOnly ? 'customer-order-inset concept-payment-card' : 'concept-card'
          }
          key={p.id}
        >
          <h3 className={customer ? 'font-semibold' : undefined}>
            {
              (
                {
                  deposit: 'Cọc 30%',
                  balance: 'Phần còn lại',
                  extra: 'Ảnh retouch thêm',
                  revision: 'Yêu cầu chỉnh thêm',
                } as Record<string, string>
              )[p.kind]
            }
          </h3>
          <p>
            {money(p.amount)} còn thiếu ·{' '}
            {p.status === 'paid'
              ? 'Đã thanh toán'
              : p.status === 'pending' && Date.parse(p.expiresAt) > now
                ? 'Chờ thanh toán'
                : 'Không còn hiệu lực'}
          </p>
          {p.status === 'pending' &&
            (p.kind !== 'deposit' || order.status === 'awaiting_deposit') && (
              <PaymentCountdown expiresAt={p.expiresAt} now={now} />
            )}
          {p.qrUrl &&
            p.status === 'pending' &&
            Date.parse(p.expiresAt) > now &&
            (p.kind !== 'deposit' || order.status === 'awaiting_deposit') && (
              <>
                <img
                  className="concept-qr"
                  src={p.qrUrl}
                  alt={`QR thanh toán ${money(p.amount)}`}
                />
                <p>
                  {p.bankName} · {p.accountNumber}
                  <br />
                  {p.accountName}
                </p>
                <p>
                  Nội dung: <strong>{p.reference}</strong>
                </p>
                <p>Hạn: {vnTime(p.expiresAt)}</p>
                {p.demoSimulation && (
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      if (Date.parse(p.expiresAt) <= Date.now()) return;
                      setBusy(true);
                      try {
                        await paymentService.simulateDeposit(p.reference, `concept_${p.id}`);
                        await load();
                      } catch (e) {
                        setError(conceptError(e));
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Giả lập thanh toán
                  </Button>
                )}
                {isAdminStaff && p.kind !== 'deposit' && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      void command('manual-payment', { paymentId: p.id, method: 'cash' })
                    }
                  >
                    Ghi nhận thu tiền mặt
                  </Button>
                )}
              </>
            )}
          {(p.status === 'expired' || (p.status === 'pending' && Date.parse(p.expiresAt) <= now)) &&
            p.kind !== 'deposit' && (
              <Button
                disabled={busy}
                onClick={() => void command('renew-payment', { paymentId: p.id })}
              >
                Tạo QR mới cho số còn thiếu
              </Button>
            )}
        </article>
      ))}
    </div>
  );
  if (depositOnly && order.isOwner) {
    const deposit =
      order.paymentRequests.find((p) => p.kind === 'deposit' && p.status === 'pending') ||
      order.paymentRequests.find((p) => p.kind === 'deposit');
    const paid = ['confirmed', 'shot', 'completed'].includes(order.status);
    const previousDraft = location.state?.conceptDraft as ConceptDraft | undefined;
    return (
      <DepositCheckout
        service="concept"
        orderId={order._id}
        title={order.snapshot.name}
        description={`${order.snapshot.conceptName} · ${order.people} người`}
        fields={[
          ['Thời gian chụp', vnTime(order.startAt)],
          ['Người liên hệ', order.contactName],
          ['Điện thoại', order.phone],
        ]}
        total={order.snapshot.price}
        totalLabel="Giá gói"
        deposit={order.snapshot.deposit}
        depositNote="Cọc trước 30% · Được trừ vào giá gói"
        remaining={Math.max(0, order.snapshot.price - order.snapshot.deposit)}
        remainingNote="Thanh toán theo tiến độ trong hồ sơ đơn."
        confirmation={
          paid
            ? 'Lịch chụp của bạn đã được xác nhận.'
            : 'Lịch chụp được xác nhận khi hệ thống nhận đủ cọc trong hạn.'
        }
        payment={
          deposit
            ? {
                ...deposit,
                provider: 'sepay',
                mode: deposit.demoSimulation ? 'sandbox' : 'live',
                depositRequired: order.snapshot.deposit,
                status:
                  deposit.status === 'paid'
                    ? 'paid'
                    : deposit.status === 'pending'
                      ? 'pending'
                      : deposit.status === 'expired'
                        ? 'expired'
                        : 'unavailable',
                downloadUrl: deposit.qrUrl,
              }
            : null
        }
        deadline={order.reservation?.expiresAt}
        state={
          order.status === 'payment_review'
            ? 'review'
            : ['cancelled', 'rejected'].includes(order.status)
              ? 'cancelled'
              : paid
                ? 'paid'
                : order.status === 'expired'
                  ? 'expired'
                  : undefined
        }
        backTo={
          previousDraft
            ? conceptBookingPath(order.package, 'review')
            : `/account/concept-orders/${id}`
        }
        backLabel={previousDraft ? 'Quay lại kiểm tra thông tin' : 'Quay lại thông tin đơn'}
        backState={previousDraft ? { conceptDraft: previousDraft } : { ordersReturnTo: ordersPath }}
        profileTo={`/account/concept-orders/${id}`}
        profileState={{ ordersReturnTo: ordersPath }}
        restartTo={conceptBookingPath(order.package)}
        onRestart={
          user
            ? () => {
                const conceptDraft = conceptDraftFromOrder(order, user._id);
                writeConceptDraft(conceptDraft);
                navigate(conceptBookingPath(order.package, 'review'), { state: { conceptDraft } });
              }
            : undefined
        }
        error={error}
        loading={busy}
        onReload={() => void load().catch((e) => setError(conceptError(e)))}
      />
    );
  }

  const wardrobeLabel =
    (
      {
        pending: 'Chờ chuẩn bị',
        prepared: 'Đã chuẩn bị',
        returned: 'Đã thu hồi',
      } as Record<string, string>
    )[order.wardrobe] || '—';
  const staffShootDetails = (
    <section className="concept-card shoot-card" aria-labelledby="shoot-card-title">
      <div className="shoot-card__head">
        <h2 id="shoot-card-title">Buổi chụp</h2>
        <span className="shoot-card__badge" data-state={order.wardrobe}>
          Trang phục: {wardrobeLabel}
        </span>
      </div>
      <dl className="shoot-card__facts">
        <div>
          <dt>Người liên hệ</dt>
          <dd>{order.contactName || '—'}</dd>
        </div>
        <div>
          <dt>Điện thoại</dt>
          <dd>{order.phone ? <a href={`tel:${order.phone}`}>{order.phone}</a> : '—'}</dd>
        </div>
        <div>
          <dt>Số người</dt>
          <dd>{order.people} người</dd>
        </div>
      </dl>
      <div className="shoot-card__block">
        <h3>Yêu cầu của khách</h3>
        <p className="shoot-card__brief">{order.brief || 'Chưa có yêu cầu riêng.'}</p>
        {!!order.references.length && (
          <ul className="shoot-card__links" aria-label="Ảnh mẫu tham khảo">
            {order.references.map((url, i) => (
              <li key={url}>
                <a href={url} target="_blank" rel="noreferrer">
                  Ảnh mẫu tham khảo{order.references.length > 1 ? ` ${i + 1}` : ''}
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
      {!!order.wardrobeMeasurements?.length && (
        <div className="shoot-card__block" aria-label="Số đo chuẩn bị trang phục" role="group">
          <h3>Số đo chuẩn bị trang phục</h3>
          <div className="shoot-card__table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Người</th>
                  <th scope="col">Size</th>
                  <th scope="col">Chiều cao</th>
                  <th scope="col">Cân nặng</th>
                </tr>
              </thead>
              <tbody>
                {order.wardrobeMeasurements.map((row, i) => (
                  <tr key={i}>
                    <th scope="row">Người {i + 1}</th>
                    <td>{row.size}</td>
                    <td>{row.heightCm} cm</td>
                    <td>{row.weightKg} kg</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {!!order.costumes.length && (
        <div className="shoot-card__block">
          <h3>Trang phục đã chọn</h3>
          <ul className="shoot-card__chips">
            {order.costumes.map((c) => (
              <li key={`${c.costumeId}:${c.size}`}>
                {c.name} · size {c.size} × {c.quantity}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
  const shootDetails = !customer ? (
    staffShootDetails
  ) : (
    <section className="customer-order-surface">
      <h2 className="customer-section-title">Buổi chụp</h2>
      <p className="whitespace-pre-wrap break-words">{order.brief || 'Chưa có yêu cầu riêng.'}</p>
      {order.references.map((url) => (
        <p key={url}>
          <a href={url} target="_blank" rel="noreferrer">
            Ảnh mẫu tham khảo
          </a>
        </p>
      ))}
      {!!order.wardrobeMeasurements?.length && (
        <section aria-label="Số đo chuẩn bị trang phục">
          <h3 className={customer ? 'font-semibold' : undefined}>Số đo chuẩn bị trang phục</h3>
          <ul>
            {order.wardrobeMeasurements.map((row, i) => (
              <li key={i}>
                Người {i + 1} · Size {row.size} · {row.heightCm} cm · {row.weightKg} kg
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul>
        {order.costumes.map((c) => (
          <li key={`${c.costumeId}:${c.size}`}>
            {c.name} · size {c.size} × {c.quantity}
          </li>
        ))}
      </ul>
      <p>
        Trang phục:{' '}
        {
          (
            {
              pending: 'Chờ chuẩn bị',
              prepared: 'Đã chuẩn bị',
              returned: 'Đã thu hồi',
            } as Record<string, string>
          )[order.wardrobe]
        }
      </p>
    </section>
  );

  if (
    !customer &&
    isPersonalPhotographer(user) &&
    !order.isOwner &&
    !order.canAccount &&
    order.canEdit
  ) {
    const terminal = ['cancelled', 'expired'].includes(order.status);
    const duringShoot =
      order.status === 'confirmed' &&
      Date.parse(order.startAt) <= now &&
      now < Date.parse(order.endAt);
    const albumAvailable = ['shot', 'completed'].includes(order.status);
    const crew = [
      {
        id: order.photographer,
        name:
          (order.photographer === user?._id ? user.name : order.photographerName) || 'Nhiếp ảnh',
        role: order.photographer === order.editor ? 'Thợ chính / Hậu kỳ' : 'Thợ chính',
        self: order.photographer === user?._id,
      },
      ...(order.editor && order.editor !== order.photographer
        ? [
            {
              id: order.editor,
              name: (order.editor === user?._id ? user.name : order.editorName) || 'Nhân sự hậu kỳ',
              role: 'Hậu kỳ',
              self: order.editor === user?._id,
            },
          ]
        : []),
    ];
    const events = order.events
      .filter(
        (entry) =>
          ['reschedule', 'assign', 'wardrobe', 'shot'].includes(entry.action) ||
          entry.action.startsWith('album.'),
      )
      .map((entry) =>
        entry.action === 'shot' ? { ...entry, message: 'Đã hoàn tất buổi chụp.' } : entry,
      )
      .reverse();
    const date = new Date(order.startAt).toLocaleDateString('vi-VN', {
      dateStyle: 'short',
      timeZone: 'Asia/Ho_Chi_Minh',
    });
    const time = (value: string) =>
      new Date(value).toLocaleTimeString('vi-VN', {
        timeStyle: 'short',
        timeZone: 'Asia/Ho_Chi_Minh',
      });
    return (
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            className="app-back-link inline-flex min-h-10 items-center gap-2 text-sm font-medium"
            to={staffOrdersPath}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            {staffOrdersPath === '/schedules'
              ? 'Lịch chụp'
              : staffOrdersPath.startsWith('/workflow-bookings')
                ? 'Đơn chụp ảnh'
                : 'Quay lại Dashboard'}
          </Link>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => load().catch((e) => setError(conceptError(e)))}
          >
            Tải lại hồ sơ
          </Button>
        </div>
        {error && (
          <p role="alert" className="rounded-xl border border-destructive/30 p-4 text-destructive">
            {error}
          </p>
        )}
        <PhotographerOrder
          key={order._id}
          service="concept"
          title={order.snapshot.conceptName}
          orderId={order._id}
          subtitle={order.snapshot.name}
          status={
            duringShoot
              ? 'Đang thực hiện'
              : order.status === 'shot'
                ? 'Đang bàn giao'
                : conceptStatus[order.status]
          }
          step={albumAvailable ? 2 : order.status === 'confirmed' ? (duringShoot ? 1 : 0) : -1}
          completed={order.status === 'completed'}
          schedule={{
            label: terminal
              ? 'Lịch chụp đã hủy'
              : order.status === 'awaiting_deposit'
                ? 'Lịch chụp dự kiến'
                : 'Lịch chụp đã chốt',
            date,
            hours: `${time(order.startAt)}–${time(order.endAt)}`,
          }}
          crew={crew}
          task={
            albumAvailable
              ? {
                  title: order.status === 'completed' ? 'Hồ sơ đã hoàn tất' : 'Bàn giao ảnh',
                  openDelivery: true,
                }
              : order.status === 'confirmed'
                ? {
                    title: 'Thực hiện buổi chụp',
                    action: (
                      <Button
                        disabled={busy || Date.parse(order.startAt) > now}
                        onClick={() => void command('shot')}
                      >
                        Đánh dấu đã chụp
                      </Button>
                    ),
                  }
                : { title: terminal ? conceptStatus[order.status] : 'Theo dõi lịch chụp' }
          }
          events={events}
          scheduleDetails={<div className="admin-concept-page">{shootDetails}</div>}
          delivery={
            albumAvailable ? (
              <ConceptDeliveryWorkspace order={order} onOrderChange={() => void load()} />
            ) : (
              <p className="text-sm text-muted-foreground">Chưa có thông tin bàn giao.</p>
            )
          }
        />
      </section>
    );
  }

  const pendingTotal = order.paymentRequests
    .filter(
      (payment) =>
        payment.kind !== 'deposit' &&
        payment.status === 'pending' &&
        Date.parse(payment.expiresAt) > now,
    )
    .reduce((sum, payment) => sum + payment.amount, 0);
  const remainingBalance = Math.max(0, order.snapshot.price - order.netReceived);
  const balancePaid =
    order.paymentRequests.some((p) => p.kind === 'balance' && p.status === 'paid') ||
    remainingBalance === 0;
  const needsBalancePayment =
    order.isOwner && ['shot', 'completed'].includes(order.status) && !balancePaid;
  const activeBalanceRequest = order.paymentRequests.find(
    (p) => p.kind === 'balance' && p.status === 'pending' && Date.parse(p.expiresAt) > now,
  );
  const profilePayments = (
    <>
      {(order.isOwner || order.canAccount) && (
        <section
          id="concept-balance-payment"
          className={customer ? 'customer-order-surface' : undefined}
        >
          <h2 className={customer ? 'customer-section-title' : undefined}>Thanh toán</h2>
          {customer ? (
            <CustomerPriceBreakdown
              items={[
                { label: 'Giá gói', value: <CustomerPrice amount={order.snapshot.price} /> },
                { label: 'Cọc 30%', value: <CustomerPrice amount={order.snapshot.deposit} /> },
                {
                  label: 'Đã thanh toán',
                  value: <CustomerPrice amount={order.netReceived} emphasis="total" />,
                },
                ...(remainingBalance > 0
                  ? [
                      {
                        label: 'Còn thanh toán',
                        value: <CustomerPrice amount={remainingBalance} />,
                      },
                    ]
                  : []),
                { label: 'Cần hoàn', value: <CustomerPrice amount={order.refundDue} /> },
                ...(pendingTotal > 0
                  ? [
                      {
                        label: 'Yêu cầu thanh toán còn hiệu lực',
                        value: <CustomerPrice amount={pendingTotal} />,
                      },
                    ]
                  : []),
              ]}
            />
          ) : (
            <p>
              Giá gói {money(order.snapshot.price)} · Đã ghi nhận {money(order.netReceived)}
              {remainingBalance > 0 ? ` · Còn thiếu ${money(remainingBalance)}` : ''}
              {order.refundDue > 0 ? ` · Cần hoàn ${money(order.refundDue)}` : ''}
            </p>
          )}
          {needsBalancePayment && !activeBalanceRequest && (
            <div className="mt-3 space-y-2">
              <p className="text-sm text-muted-foreground">
                Thanh toán phần còn lại ({money(remainingBalance)}) để mở album ảnh bàn giao.
              </p>
              <Button disabled={busy} onClick={() => void command('balance-payment', {})}>
                Tạo mã QR thanh toán phần còn lại
              </Button>
            </div>
          )}
          {order.isOwner && order.paymentRequests.some((p) => p.kind === 'deposit') && (
            <Button asChild>
              <Link
                to={`/account/concept-orders/${id}?payment=deposit`}
                state={{ ordersReturnTo: ordersPath }}
              >
                {order.status === 'awaiting_deposit' ? 'Thanh toán tiền cọc' : 'Xem thanh toán cọc'}
              </Link>
            </Button>
          )}
          {paymentCards}
          <details>
            <summary>Lịch sử thu/hoàn tiền</summary>
            {order.payments?.map((p, i) => (
              <p key={i} className={customer ? 'customer-order-history-item mt-3' : undefined}>
                {vnTime(p.at)} ·{' '}
                {(
                  {
                    deposit: 'Tiền cọc',
                    balance: 'Phần còn lại',
                    extra: 'Ảnh retouch thêm',
                    revision: 'Chỉnh sửa thêm',
                    refund: 'Hoàn tiền',
                  } as Record<string, string>
                )[p.kind] || p.kind}{' '}
                · {money(p.amount)} · {p.reference}
              </p>
            ))}
          </details>
        </section>
      )}
    </>
  );
  const coordPanel = order.canManage && ['confirmed', 'shot'].includes(order.status) && (
    <section className={customer ? 'customer-order-surface' : 'concept-card'}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Điều phối</h2>
      <label>
        Hậu kỳ phụ trách
        <Select value={editor} onChange={(e) => setEditor(e.target.value)}>
          <option value="">Chọn nhân sự</option>
          {staff.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name || p._id}
              {p._id === order.editor ? ' (hiện tại)' : ''}
            </option>
          ))}
        </Select>
      </label>
      <Button
        disabled={!editor || busy}
        onClick={() => void command('assign', { editorId: editor })}
      >
        Phân công hậu kỳ
      </Button>
      <div className="concept-actions">
        <Button disabled={busy} onClick={() => void command('wardrobe', { status: 'prepared' })}>
          Đã chuẩn bị đồ
        </Button>
        {order.status === 'shot' && (
          <Button disabled={busy} onClick={() => void command('wardrobe', { status: 'returned' })}>
            Đã thu hồi đồ
          </Button>
        )}
      </div>
    </section>
  );

  const performPanel = order.canEdit && order.status === 'confirmed' && (
    <section className={customer ? 'customer-order-surface' : 'concept-card'}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Thực hiện buổi chụp</h2>
      <Button
        disabled={busy || Date.parse(order.startAt) > now}
        onClick={() => void command('shot')}
      >
        Đánh dấu đã chụp
      </Button>
    </section>
  );

  const reschedPanel = order.canReschedule && (
    <section className={customer ? 'customer-order-surface' : 'concept-card'}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Đổi lịch miễn phí</h2>
      <p>
        Một lần, trước ít nhất 48 giờ. Giữ nguyên gói và thợ; tồn trang phục kiểm tra lại khi xác
        nhận.
      </p>
      <label>
        Ngày mới
        <Input
          type="date"
          required
          min={studioDay()}
          value={day}
          onChange={(e) => {
            setDay(e.target.value);
            setNewTime('');
          }}
        />
      </label>
      <label>
        Khung giờ mới
        <Select value={newTime} onChange={(e) => setNewTime(e.target.value)}>
          <option value="">Chọn khung giờ</option>
          {slots.map((s) => (
            <option key={s.startAt} value={s.startAt}>
              {vnTime(s.startAt)}
            </option>
          ))}
        </Select>
      </label>
      <Button disabled={busy} onClick={() => void command('reschedule', { startAt: newTime })}>
        Xác nhận đổi lịch
      </Button>
    </section>
  );

  const cancelPanel = order.canCancel && (
    <section className={customer ? 'customer-order-surface' : 'concept-card'}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Hủy buổi chụp</h2>
      {!cancel ? (
        <Button onClick={() => setCancel(true)}>Xem khoản hoàn và hủy</Button>
      ) : (
        <>
          <p>
            Studio giữ {money(Math.min(retained, order.netReceived))}; khoản dự kiến hoàn{' '}
            {money(Math.max(0, order.netReceived - retained))}. Số tiền được kiểm tra lại lúc xác
            nhận.
          </p>
          <Button disabled={busy} onClick={() => void command('cancel')}>
            Xác nhận hủy buổi chụp
          </Button>
          <Button onClick={() => setCancel(false)}>Giữ lịch hiện tại</Button>
        </>
      )}
    </section>
  );

  const refundPanel = order.canAccount && order.refundDue > 0 && (
    <section className={customer ? 'customer-order-surface' : 'concept-card'}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Ghi nhận hoàn tiền</h2>
      <p>Thực hiện chuyển khoản trước, sau đó nhập chứng từ hoàn.</p>
      <label>
        Số tiền đã hoàn
        <MoneyInput min="1" max={order.refundDue} value={refund} onValueChange={setRefund} />
      </label>
      <label>
        Mã chứng từ
        <Input value={reference} onChange={(e) => setReference(e.target.value)} />
      </label>
      <Button
        disabled={busy || !refund || !reference}
        onClick={() => void command('refund', { amount: Number(refund), reference })}
      >
        Ghi nhận đã hoàn
      </Button>
    </section>
  );

  const albumPanel =
    ['shot', 'completed'].includes(order.status) &&
    (order.isOwner ? (
      <ConceptAlbumPanel
        order={order}
        showDeliveryLink={!customer}
        onOrderChange={() => void load()}
      />
    ) : (
      order.canEdit && (
        <section className="concept-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>Bàn giao ảnh</h2>
            <Button asChild variant="outline">
              <Link to={`/concept-orders/${id}/delivery`} state={location.state}>
                Xem ảnh bàn giao
              </Link>
            </Button>
          </div>
          <ConceptDeliveryWorkspace order={order} onOrderChange={() => void load()} />
        </section>
      )
    ));

  const reconcilePanel = order.canAccount && (
    <details className={customer ? 'customer-order-surface' : 'concept-card'}>
      <summary>Đối soát chứng từ SePay</summary>
      <p>
        Chứng từ phải đang cần đối soát, đúng tài khoản nhận và chưa ghi cho đơn khác. Với cọc lỗi,
        hủy đơn trước để ghi nhận tiền cần hoàn.
      </p>
      <label>
        Mã chứng từ SePay
        <Input value={receiptId} onChange={(e) => setReceiptId(e.target.value)} />
      </label>
      <label>
        Khoản thu
        <Select value={paymentId} onChange={(e) => setPaymentId(e.target.value)}>
          <option value="">Khoản cần hoàn của đơn đã hủy/hết hạn</option>
          {order.paymentRequests
            .filter((p) => p.status === 'pending' && p.kind !== 'deposit')
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.kind} · {money(p.amount)}
              </option>
            ))}
        </Select>
      </label>
      <label>
        Căn cứ đối soát
        <Textarea value={reconcileNote} onChange={(e) => setReconcileNote(e.target.value)} />
      </label>
      <Button
        disabled={busy || !receiptId || !reconcileNote}
        onClick={() => void command('reconcile', { receiptId, paymentId, note: reconcileNote })}
      >
        Ghi nhận vào đơn
      </Button>
    </details>
  );

  const exceptionPanel = order.canAccount && !['cancelled', 'expired'].includes(order.status) && (
    <details className={customer ? 'customer-order-surface' : 'concept-card'}>
      <summary>Hủy ngoại lệ do Studio</summary>
      <label>
        Lý do
        <Textarea value={exceptionNote} onChange={(e) => setExceptionNote(e.target.value)} />
      </label>
      <label>
        Số tiền phải hoàn
        <MoneyInput
          min="0"
          max={order.netReceived}
          value={exceptionRefund}
          onValueChange={setExceptionRefund}
        />
      </label>
      <Button
        disabled={busy || !exceptionNote || exceptionRefund === ''}
        onClick={() =>
          void command('exception-cancel', {
            note: exceptionNote,
            refundDue: Number(exceptionRefund),
          })
        }
      >
        Xác nhận hủy ngoại lệ và giải phóng tài nguyên
      </Button>
    </details>
  );

  const historyPanel = (
    <section className={customer ? 'customer-order-surface' : undefined}>
      <h2 className={customer ? 'customer-section-title' : undefined}>Lịch sử đơn</h2>
      <ol className={customer ? 'space-y-3' : undefined}>
        {[...order.events].reverse().map((e, i) => (
          <li key={i} className={customer ? 'customer-order-history-item' : undefined}>
            {vnTime(e.at)} · {e.message}
          </li>
        ))}
      </ol>
    </section>
  );

  const emergency = order.photographerEmergency?.active ? order.photographerEmergency : null;
  const emergencyPanel = emergency && (order.isOwner || order.canAccount) && (
    <section
      className={
        customer
          ? 'customer-order-surface border-2 border-amber-500/60 bg-amber-50/70'
          : 'concept-card border-2 border-amber-500/60 bg-amber-500/10 space-y-4'
      }
      aria-labelledby="concept-emergency-title"
    >
      <h2 id="concept-emergency-title" className={customer ? 'customer-section-title' : undefined}>
        Thông báo thợ chụp có việc nghỉ đột xuất
      </h2>
      <p>{emergency.message}</p>
      <div className="mt-4 space-y-4">
        <div className="rounded-lg border border-amber-500/30 bg-white/80 p-4 dark:bg-card space-y-3">
          <h3 className="font-semibold text-base">
            Lựa chọn 1: Đổi sang thợ chụp trống lịch buổi này
          </h3>
          {emergency.availablePhotographers.length > 0 ? (
            <>
              <label className="block">
                Chọn thợ chụp thay thế ({emergency.availablePhotographers.length} thợ đang trống
                lịch)
                <Select
                  value={replacementPhotographerId}
                  onChange={(e) => setReplacementPhotographerId(e.target.value)}
                  disabled={busy}
                >
                  <option value="">— Chọn thợ chụp thay thế —</option>
                  {emergency.availablePhotographers.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                      {p.title ? ` · ${p.title}` : ''}
                    </option>
                  ))}
                </Select>
              </label>
              <Button
                disabled={busy || !replacementPhotographerId}
                onClick={() =>
                  void command('swap-photographer', {
                    photographerId: replacementPhotographerId,
                  })
                }
              >
                Xác nhận đổi thợ chụp
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Hiện chưa có thợ chụp khác trống lịch trong đúng khung giờ này. Bạn có thể chọn hủy
              đơn và nhận hoàn tiền 100% ở lựa chọn bên dưới.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-rose-500/30 bg-white/80 p-4 dark:bg-card space-y-3">
          <h3 className="font-semibold text-base">Lựa chọn 2: Hủy buổi chụp và hoàn tiền 100%</h3>
          <p className="text-sm">
            Studio sẽ hoàn lại toàn bộ 100% số tiền bạn đã thanh toán (
            <strong>{money(order.netReceived)}</strong>) mà không khấu trừ bất kỳ chi phí nào.
          </p>
          {!confirmEmergencyRefund ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirmEmergencyRefund(true)}
            >
              Hủy đơn &amp; yêu cầu hoàn tiền 100%
            </Button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button disabled={busy} onClick={() => void command('emergency-refund')}>
                Xác nhận hủy đơn &amp; hoàn {money(order.netReceived)}
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmEmergencyRefund(false)}
              >
                Quay lại
              </Button>
            </div>
          )}
        </div>
      </div>
    </section>
  );

  const conceptDeadline = getConceptDeadline(order.status, order.startAt, order.endAt, now);

  return (
    <CustomerOrderProfile
      active={customer}
      legacyClassName="admin-concept-page"
      title="Hồ sơ chụp concept"
      status={
        order.isOwner && order.orderStage
          ? conceptOrderStageLabels[order.orderStage]
          : conceptStatus[order.status]
      }
      subtitle={`${order.snapshot.conceptName} · ${order.snapshot.name} · ${order.people} người`}
      backTo={order.isOwner ? ordersPath : staffOrdersPath}
      busy={busy}
      onReload={() => load().catch((e) => setError(conceptError(e)))}
      progress={
        <>
          <OrderDeadlineBanner deadline={conceptDeadline} />
          <ConceptOrderProgress order={order} />
        </>
      }
      facts={[
        { label: 'Thời gian chụp', value: vnTime(order.startAt) },
        { label: 'Kết thúc', value: vnTime(order.endAt) },
        { label: 'Thời lượng', value: `${order.snapshot.durationMinutes} phút` },
      ]}
      sidebar={
        <>
          <p>
            {['shot', 'completed'].includes(order.status)
              ? order.status === 'completed'
                ? 'Hồ sơ đã hoàn tất. Bạn có thể xem lại ảnh bàn giao.'
                : needsBalancePayment
                  ? 'Buổi chụp đã hoàn tất. Thanh toán phần còn lại để mở album ảnh bàn giao.'
                  : 'Theo dõi album, chọn ảnh và gửi phản hồi với studio.'
              : ['cancelled', 'expired'].includes(order.status)
                ? 'Đơn đã kết thúc. Theo dõi thông tin thanh toán và hoàn tiền trong hồ sơ.'
                : order.status === 'awaiting_deposit'
                  ? 'Hoàn tất tiền cọc trong hạn để xác nhận lịch chụp.'
                  : 'Lịch chụp đã được xác nhận. Studio chuẩn bị buổi chụp theo thông tin của bạn.'}
          </p>
          {needsBalancePayment ? (
            <Button asChild>
              <a href="#concept-balance-payment">
                Thanh toán phần còn lại ({money(remainingBalance)})
              </a>
            </Button>
          ) : (
            order.isOwner &&
            ['shot', 'completed'].includes(order.status) && (
              <Button asChild>
                <Link to={`/account/concept-orders/${id}/delivery`} state={location.state}>
                  Xem ảnh bàn giao
                </Link>
              </Button>
            )
          )}
          {profilePayments}
        </>
      }
    >
      {!customer && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              className={
                customer
                  ? 'app-back-link customer-back-link inline-flex items-center gap-2'
                  : 'app-back-link'
              }
              to={order.isOwner ? ordersPath : staffOrdersPath}
            >
              <ArrowLeft size={18} aria-hidden="true" /> Quay lại danh sách
            </Link>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => load().catch((e) => setError(conceptError(e)))}
            >
              Tải lại hồ sơ
            </Button>
          </div>
        </>
      )}
      {error && (
        <p
          className={
            customer
              ? 'customer-order-error'
              : 'rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive'
          }
          role="alert"
        >
          {error}
        </p>
      )}
      {!customer && <OrderDeadlineBanner deadline={conceptDeadline} />}
      {emergencyPanel}
      {customer && (
        <section className="customer-order-surface">
          <h2>Chi tiết gói chụp</h2>
          <p>
            {order.snapshot.name} · {order.snapshot.conceptName} · {order.people} người
          </p>
          <p>Nhiếp ảnh: {order.photographerName || 'Chưa phân công'}</p>
          <p>
            Người liên hệ: {order.contactName} · {order.phone}
          </p>
        </section>
      )}
      {customer ? (
        <>
          {shootDetails}
          {coordPanel}
          {performPanel}
          {reschedPanel}
          {cancelPanel}
          {refundPanel}
          {albumPanel}
          {reconcilePanel}
          {exceptionPanel}
          {historyPanel}
        </>
      ) : (
        <AdminConceptOrder
          order={order}
          title={`${order.snapshot.conceptName} · ${order.snapshot.name}`}
          statusLabel={
            order.isOwner && order.orderStage
              ? conceptOrderStageLabels[order.orderStage]
              : conceptStatus[order.status]
          }
          tab={adminTab.orderId === order._id ? adminTab.value : 'overview'}
          onTabChange={(value) => setAdminTab({ orderId: order._id, value })}
          remainingBalance={remainingBalance}
          panels={{
            schedule: (
              <>
                {shootDetails}
                {coordPanel}
                {performPanel}
                {reschedPanel}
                {cancelPanel}
              </>
            ),
            payments: (
              <>
                {profilePayments}
                {refundPanel}
                {reconcilePanel}
                {exceptionPanel}
              </>
            ),
            delivery: albumPanel || (
              <p className="text-sm text-muted-foreground">Chưa có thông tin bàn giao.</p>
            ),
            history: historyPanel,
          }}
        />
      )}
    </CustomerOrderProfile>
  );
}
