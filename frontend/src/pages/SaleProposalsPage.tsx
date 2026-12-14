import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  saleProposalService,
  saleError,
  proposalLabels,
  proposalServiceLabels,
  startSalePreparation,
  getSalePreparation,
  stopSalePreparation,
  type ProposalService,
  type SaleProposal,
} from '../services/saleProposalService';
import { Button, ConfirmDialog, Input } from '../components/ui';
import CreateOrderButton from '../components/CreateOrderButton';

const money = (value: unknown) => Number(value || 0).toLocaleString('vi-VN') + ' đ';
const staffOrderPath = (path: string) =>
  path
    .replace('/account/bookings/', '/workflow-bookings/')
    .replace('/account/concept-orders/', '/concept-orders/')
    .replace('/account/rentals/', '/rental-orders/')
    .split('?')[0];
const durationLabels: Record<string, string> = {
  full_day: 'Trọn ngày',
  half_day: 'Nửa ngày',
  two_thirds_day: '2/3 ngày',
};
const labels: Record<string, string> = {
  contactName: 'Người liên hệ',
  phone: 'Số điện thoại',
  note: 'Nội dung / ghi chú',
  startAt: 'Bắt đầu',
  endAt: 'Kết thúc',
  name: 'Dịch vụ',
  className: 'Lớp',
  school: 'Trường',
  members: 'Sĩ số',
  people: 'Số người',
  photographer: 'Thợ chụp',
  days: 'Số ngày thuê',
  duration: 'Thời lượng',
  depositPercent: 'Tỷ lệ cọc (%)',
  holdHours: 'Hạn cọc (giờ)',
  retouchQuota: 'Số ảnh chỉnh sửa',
  extraPhotoPrice: 'Giá ảnh bổ sung',
  costumeCount: 'Trang phục đi kèm',
  preparation: 'Chuẩn bị',
  wardrobeGuidance: 'Hướng dẫn trang phục',
};
export default function SaleProposalsPage({ embedded = false }: { embedded?: boolean }) {
  const { user } = useAuth();
  const operator = !!user?.roles.some((r) => [0, 1, 7].includes(r));
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [items, setItems] = useState<SaleProposal[]>([]),
    [item, setItem] = useState<SaleProposal | null>(null);
  const requestedPage = Number(params.get('page') || 1);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000
      ? requestedPage
      : 1;
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const setPage = (next: number) =>
    setParams((previous) => {
      const updated = new URLSearchParams(previous);
      updated.set('page', String(next));
      return updated;
    });
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [accepted, setAccepted] = useState(false),
    [note, setNote] = useState('');
  useEffect(() => {
    let active = true;
    setItem(null);
    setDeleteOpen(false);
    setAccepted(false);
    setError('');
    setLoading(true);
    const request = id
      ? saleProposalService.get(id).then((value) => {
          if (active) setItem(value);
        })
      : saleProposalService.list(page).then((value) => {
          if (active) {
            setItems(value.data);
            setTotal(value.pagination.total);
          }
        });
    request
      .catch((e) => {
        if (active) setError(saleError(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, page, reloadKey]);
  const run = async (action: string) => {
    if (!item) return;
    setBusy(true);
    setError('');
    try {
      const result = await saleProposalService.action(item._id, action, {
        expectedVersion: item.version,
        accepted,
        note,
        ...(action === 'complete' ? { summaryFingerprint: item.previewFingerprint } : {}),
      });
      setItem(result);
      setAccepted(false);
      if (action === 'confirm' && result.orderPath) navigate(result.orderPath);
      if (action === 'complete' && result.orderPath)
        navigate(staffOrderPath(result.orderPath), {
          state: { bookingOrdersReturnTo: staffBackPath, rentalOrdersReturnTo: '/rental-orders' },
        });
    } catch (e) {
      if (action === 'complete') setAccepted(false);
      setError(saleError(e));
    } finally {
      setBusy(false);
    }
  };
  const revision = item?.revisions.find((r) => r.version === item.version);
  const summary = revision?.summary || item?.previewSummary;
  const payload = revision?.payload || item?.payload;
  const statusLabel = (status: string) =>
    operator && status === 'sent' ? 'Chờ xử lý' : proposalLabels[status];
  const returnTo = location.state?.proposalOrdersReturnTo;
  const staffBackPath =
    typeof returnTo === 'string' &&
    (returnTo === '/workflow-bookings' || returnTo.startsWith('/workflow-bookings?'))
      ? returnTo
      : '/workflow-bookings';
  const remove = async () => {
    if (!item || busy) return;
    setDeleteOpen(false);
    setBusy(true);
    setError('');
    try {
      await saleProposalService.remove(item._id, item.version);
      if (getSalePreparation()?.proposalId === item._id) stopSalePreparation();
      navigate(staffBackPath, { replace: true });
    } catch (e) {
      setError(saleError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section
      aria-label="Yêu cầu đặt hộ"
      className={embedded ? 'space-y-6' : 'mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6'}
    >
      {!embedded && <h1 className="text-2xl font-semibold">Yêu cầu đặt hộ</h1>}
      {!embedded && (
        <p>
          {operator
            ? 'Admin/Sale soạn, kiểm tra và tạo đơn đặt hộ cho khách hàng.'
            : 'Theo dõi yêu cầu và đơn dịch vụ của bạn.'}
        </p>
      )}
      {error && (
        <div role="alert" className="space-y-2 text-destructive">
          <p>{error}</p>
          {operator && id && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Tải lại yêu cầu
            </Button>
          )}
        </div>
      )}
      {!id && (
        <>
          {operator && !embedded && <CreateOrderButton />}
          <div className="space-y-3" aria-busy={loading}>
            {loading && <p role="status">Đang tải yêu cầu…</p>}
            {items.map((row) => (
              <Link
                className="block rounded-xl border p-4 hover:bg-muted"
                key={row._id}
                to={`${operator ? '/sales/order-proposals' : '/account/order-proposals'}/${row._id}`}
                state={
                  operator ? { proposalOrdersReturnTo: '/workflow-bookings?' + params } : undefined
                }
              >
                <strong>
                  {proposalServiceLabels[row.serviceType]} · {row.clientName}
                </strong>
                <p>
                  {statusLabel(row.status)} · Phiên bản {row.version + 1}
                </p>
              </Link>
            ))}
            {!loading && !error && !items.length && <p>Chưa có yêu cầu đặt hộ.</p>}
          </div>
          <div className="flex items-center gap-4">
            <Button
              variant="outline"
              disabled={loading || page === 1}
              onClick={() => setPage(page - 1)}
            >
              Trang trước
            </Button>
            <span>Trang {page}</span>
            <Button
              variant="outline"
              disabled={loading || page * 20 >= total}
              onClick={() => setPage(page + 1)}
            >
              Trang sau
            </Button>
          </div>
        </>
      )}
      {item && (
        <>
          <Link
            className="app-back-link"
            to={operator ? staffBackPath : '/account/order-proposals'}
          >
            ← Danh sách yêu cầu
          </Link>
          <section className="space-y-3 rounded-xl border p-4">
            <h2 className="text-xl font-semibold">
              {proposalServiceLabels[item.serviceType]} · {item.clientName}
            </h2>
            <p>
              {statusLabel(item.status)} · Phiên bản {item.version + 1}
            </p>
            {summary && payload ? (
              <ProposalReview service={item.serviceType} payload={payload} summary={summary} />
            ) : (
              <p>
                {item.previewError ||
                  'Chọn “Tiếp tục chỉnh sửa” để hoàn thiện thông tin và kiểm tra giá trước khi tạo đơn.'}
              </p>
            )}
            {operator && item.status !== 'confirmed' && (
              <div className="flex flex-wrap gap-3">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    user &&
                    navigate(
                      startSalePreparation(
                        user,
                        { _id: item.clientId, name: item.clientName },
                        item.serviceType,
                        item,
                      ),
                    )
                  }
                >
                  Tiếp tục chỉnh sửa
                </Button>
                {!['withdrawn', 'confirmed'].includes(item.status) && (
                  <Button variant="outline" disabled={busy} onClick={() => void run('withdraw')}>
                    Thu hồi yêu cầu
                  </Button>
                )}
                <Button variant="destructive" disabled={busy} onClick={() => setDeleteOpen(true)}>
                  Xóa yêu cầu
                </Button>
                <ConfirmDialog
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  title="Xóa yêu cầu đặt hộ?"
                  message={`Xóa vĩnh viễn yêu cầu ${proposalServiceLabels[item.serviceType].toLowerCase()} của ${item.clientName} và các phiên bản đã lưu. Bạn không thể khôi phục yêu cầu sau khi xóa.`}
                  confirmLabel="Xóa vĩnh viễn"
                  cancelLabel="Giữ lại"
                  onConfirm={() => void remove()}
                />
              </div>
            )}
            {operator && ['draft', 'sent', 'declined'].includes(item.status) && (
              <div className="space-y-3 rounded-lg border p-4">
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={accepted}
                    disabled={busy || !item.previewFingerprint}
                    onChange={(event) => setAccepted(event.target.checked)}
                  />
                  Tôi đã kiểm tra thông tin, giá và điều khoản và xác nhận tạo đơn đặt hộ cho khách
                  hàng.
                </label>
                <Button
                  disabled={busy || !accepted || !item.previewFingerprint}
                  onClick={() => void run('complete')}
                >
                  {busy ? 'Đang tạo đơn…' : 'Tạo đơn chính thức'}
                </Button>
              </div>
            )}
            {!operator && item.status === 'sent' && (
              <div className="space-y-4">
                <p>
                  Yêu cầu này chưa giữ lịch, giữ trang phục hoặc tạo khoản thanh toán. Hệ thống sẽ
                  kiểm tra lại điều kiện khi bạn xác nhận.
                </p>
                <label className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={accepted}
                    onChange={(e) => setAccepted(e.target.checked)}
                  />
                  Tôi đã kiểm tra thông tin và đồng ý giá, điều khoản đặt dịch vụ hiển thị.
                </label>
                <Button disabled={busy || !accepted} onClick={() => void run('confirm')}>
                  Xác nhận và đặt dịch vụ
                </Button>
                <label className="block">
                  Nội dung cần Sale chỉnh sửa
                  <Input maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
                </label>
                <Button
                  variant="outline"
                  disabled={busy || !note.trim()}
                  onClick={() => void run('decline')}
                >
                  Yêu cầu chỉnh sửa
                </Button>
              </div>
            )}
            {item.status === 'confirmed' && item.orderPath && (
              <Link to={operator ? staffOrderPath(item.orderPath) : item.orderPath}>
                Mở đơn chính thức →
              </Link>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Lịch sử yêu cầu</h2>
            {item.revisions.map((r) => (
              <details className="rounded-xl border p-4" key={r.version}>
                <summary>
                  Phiên bản {r.version + 1} · {r.sentBy} ·{' '}
                  {new Date(r.sentAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                </summary>
                <ProposalReview
                  service={item.serviceType}
                  payload={r.payload}
                  summary={r.summary}
                />
                {r.responseNote && <p>Khách phản hồi: {r.responseNote}</p>}
              </details>
            ))}
          </section>
        </>
      )}
    </section>
  );
}
function ProposalReview({
  service,
  payload,
  summary,
}: {
  service: ProposalService;
  payload: Record<string, unknown>;
  summary: Record<string, unknown>;
}) {
  const render = (value: unknown): string =>
    Array.isArray(value)
      ? value.map(render).join('; ')
      : value && typeof value === 'object'
        ? Object.values(value).map(render).join(' · ')
        : String(value ?? '');
  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.keys(labels)
          .map((key) => [key, summary[key]] as const)
          .filter(([key, value]) => labels[key] && value != null && value !== '')
          .map(([key, value]) => (
            <div key={key}>
              <dt className="text-sm text-muted-foreground">{labels[key]}</dt>
              <dd className="whitespace-pre-wrap break-words">
                {key === 'extraPhotoPrice'
                  ? money(value)
                  : key === 'duration'
                    ? service === 'yearbook'
                      ? durationLabels[String(value)] || render(value)
                      : `${render(value)} phút`
                    : ['startAt', 'endAt'].includes(key)
                      ? new Date(String(value)).toLocaleString('vi-VN', {
                          timeZone: 'Asia/Ho_Chi_Minh',
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : render(value)}
              </dd>
            </div>
          ))}
      </dl>
      <p className="text-lg font-semibold">
        Tổng phí: {money(summary.total)} · Cọc ứng trước: {money(summary.deposit)}
      </p>
      {!!summary.terms && (
        <ul>
          {(summary.terms as string[]).map((term, index) => (
            <li key={index}>{term}</li>
          ))}
        </ul>
      )}
      {Array.isArray(summary.editingTerms) && <p>{summary.editingTerms.map(render).join('; ')}</p>}
      {service === 'concept' && (
        <p>
          Cọc 30%, giữ chỗ 15 phút sau khi đặt. Một lần đổi lịch miễn phí trước 48 giờ. Hủy trước ít
          nhất 48 giờ hoàn cọc; 24–48 giờ giữ nửa cọc; dưới 24 giờ giữ toàn bộ cọc. Hai vòng
          feedback miễn phí. Chọn lại dịch vụ nếu hết hạn. {render(payload.references)}
        </p>
      )}
      {service === 'rental' && (
        <>
          <p>
            Phí thuê tính theo số ngày bao gồm ngày nhận và ngày trả. Cọc 30% được trừ vào phí thuê;
            thanh toán phần còn lại trước khi nhận trang phục.
          </p>
          <ul>
            {((summary.policy as { terms?: string[] })?.terms || []).map((term, i) => (
              <li key={i}>{term}</li>
            ))}
          </ul>
          <ul>
            {(
              (summary.lines as {
                name: string;
                size: string;
                quantity: number;
                unitPrice: number;
              }[]) || []
            ).map((line, i) => (
              <li key={i}>
                {line.name} · size {line.size} · {line.quantity} bộ × {money(line.unitPrice)}/ngày
              </li>
            ))}
          </ul>
        </>
      )}
      {service === 'yearbook' && (
        <p>
          Yêu cầu được studio kiểm tra trước khi duyệt; nhận đủ cọc đúng hạn sẽ chốt lịch theo luồng
          hiện tại.
        </p>
      )}
      {(['students', 'wardrobeMeasurements'] as const).map(
        (key) =>
          Array.isArray(payload[key]) &&
          (payload[key] as object[]).length > 0 && (
            <div
              key={key}
              className="overflow-auto"
              role="region"
              tabIndex={0}
              aria-label={
                key === 'students' ? 'Danh sách học sinh trong yêu cầu' : 'Số đo trong yêu cầu'
              }
            >
              <h3 className="font-semibold">
                {key === 'students' ? 'Danh sách học sinh' : 'Số đo trang phục'}
              </h3>
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr>
                    {(key === 'students'
                      ? ['Họ tên', 'Số điện thoại', 'Cao (cm)', 'Nặng (kg)', 'Size quần', 'Size áo']
                      : ['Size', 'Cao (cm)', 'Nặng (kg)']
                    ).map((label) => (
                      <th key={label} className="p-2">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(payload[key] as Record<string, unknown>[]).map((row, index) => (
                    <tr key={index}>
                      {(key === 'students'
                        ? ['name', 'phone', 'height', 'weight', 'pantsSize', 'shirtSize']
                        : ['size', 'heightCm', 'weightKg']
                      ).map((field) => (
                        <td key={field} className="p-2">
                          {render(row[field])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ),
      )}
    </div>
  );
}
