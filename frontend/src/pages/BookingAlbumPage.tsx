import { useBookingAlbum } from '../hooks/useBookingAlbum';
import { AlbumImage } from '../components/BookingAlbumImage';
import { AlbumSyncProgress } from '../components/AlbumSyncProgress';
import { CustomerDriveAlbum } from '@/components/customer/CustomerDriveAlbum';
import { CustomerTextarea } from '@/components/customer/CustomerFields';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Heart, X } from 'lucide-react';
import { albumClient, type BookingAlbum } from '@/services/bookingAlbumService';
import '../styles/booking-album.css';

const splitFolders = (text: string) =>
  text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);

type AlbumPageProps = {
  staff?: boolean;
  account?: boolean;
  embedded?: boolean;
  section?: 'selection' | 'delivery';
  deliveryVersion?: number;
  onAlbumChange?: (album: BookingAlbum | null) => void;
  workflowVersion?: number;
  lifecycle?: string;
};

export default function BookingAlbumPage(props: AlbumPageProps) {
  const { staff = false, account = false, embedded = false } = props;
  const { id = '', publicId = '' } = useParams();
  const location = useLocation();
  const token = new URLSearchParams(location.hash.slice(1)).get('access') || '';
  const client = useMemo(
    () =>
      account ? albumClient(false, id, '', true) : albumClient(staff, staff ? id : publicId, token),
    [staff, account, id, publicId, token],
  );
  if (staff) return <StaffBookingAlbum {...props} client={client} id={id} />;
  return (
    <CustomerDriveAlbum
      key={`${account ? id : publicId}:${token}`}
      client={client}
      account={account}
      embedded={embedded}
      section={props.section}
      deliveryVersion={props.deliveryVersion}
      feedbackHref={account ? `/account/bookings/${id}/delivery` : '/account/orders'}
      onAlbumChange={props.onAlbumChange}
    />
  );
}

function StaffBookingAlbum({
  client,
  id,
  embedded = false,
  section,
  deliveryVersion = 0,
  workflowVersion,
  lifecycle,
  onAlbumChange,
}: AlbumPageProps & { client: ReturnType<typeof albumClient>; id: string }) {
  const [title, setTitle] = useState(''),
    [limit, setLimit] = useState('0'),
    [folders, setFolders] = useState(''),
    [deliveryFolders, setDeliveryFolders] = useState('');
  const [tab, setTab] = useState(0),
    [filter, setFilter] = useState('all'),
    [folder, setFolder] = useState(''),
    [shown, setShown] = useState(60);
  const [selectedId, setSelectedId] = useState(''),
    [imageUrl, setImageUrl] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const pendingAutoDeliver = useRef(false);
  const saveWorkflowRef = useRef<
    | ((
        version: number,
        action: 'progress.update' | 'delivery.revision.start',
        data: Record<string, unknown>,
      ) => Promise<unknown>)
    | null
  >(null);
  const {
    album,
    loaded,
    error,
    notice,
    shareUrl,
    busy,
    background,
    refresh,
    command,
    workflowAction: saveWorkflow,
    extension,
    setExtension,
    exportText,
    exportNames,
    copy,
    downloadText,
  } = useBookingAlbum(client, id, {
    onLoad(next) {
      setTitle(next?.title || 'Album chọn ảnh');
      setLimit(String(next?.limit || 0));
      setFolders(
        next?.folders
          .map((f) => f.url || `https://drive.google.com/drive/folders/${f.id}`)
          .join('\n') || '',
      );
      setTab(
        next?.latestDeliveryVersion && next.deliveryVersions.includes(next.latestDeliveryVersion)
          ? next.latestDeliveryVersion
          : 0,
      );
    },
    onSync(next) {
      if (!pendingAutoDeliver.current) return;
      pendingAutoDeliver.current = false;
      const effectiveLifecycle = lifecycle ?? next.lifecycle;
      const hasStaged = next.photos.some((p) => p.deliveryVersion === -1 && p.available);
      if (effectiveLifecycle === 'editing' && hasStaged) {
        const targetWorkflowVersion = workflowVersion ?? next.workflowVersion ?? 0;
        window.setTimeout(() => {
          void saveWorkflowRef
            .current?.(targetWorkflowVersion, 'progress.update', {
              status: 'delivered',
              driveAlbum: true,
              albumVersion: next.version,
            })
            .then((delivered) => {
              if (delivered) setDeliveryFolders('');
            });
        }, 0);
      }
    },
    onChange: onAlbumChange,
  });
  useEffect(() => {
    saveWorkflowRef.current = saveWorkflow;
  });
  useEffect(() => {
    setSelectedId('');
  }, [client]);
  useEffect(() => {
    if (embedded && loaded) setTab(section === 'selection' ? 0 : deliveryVersion || -1);
  }, [embedded, section, deliveryVersion, loaded]);
  const workflowAction = async (
    action: 'progress.update' | 'delivery.revision.start',
    data: Record<string, unknown>,
  ) => {
    if (album?.workflowVersion === undefined) return;
    await saveWorkflow(workflowVersion ?? 0, action, data);
  };
  const allPhotos = album?.photos.filter((p) => p.deliveryVersion === tab) || [];
  const filtered = allPhotos.filter(
    (p) =>
      (!folder || p.folderId === folder) &&
      (filter === 'selected' ? p.selected : filter === 'notes' ? !!p.note : true),
  );
  const selected = allPhotos.find((p) => p.id === selectedId);
  const chosen =
    album?.photos.filter((p) => p.deliveryVersion === 0 && p.available && p.selected).length || 0;
  useEffect(() => {
    setShown(60);
    setFolder('');
    setFilter('all');
    setSelectedId('');
  }, [tab]);
  const setModalUrl = useCallback((url: string) => setImageUrl(url), []);
  const dialogOpen = !!selectedId;
  useEffect(() => {
    if (!dialogOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const dialog = document.querySelector<HTMLElement>('.album-viewer');
    const elements = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], textarea:not([readonly]), input, select',
        ) || [],
      );
    elements()[0]?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedId('');
      }
      if (event.key !== 'Tab') return;
      const items = elements();
      const first = items[0],
        last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener('keydown', trap);
    return () => {
      document.removeEventListener('keydown', trap);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [dialogOpen]);
  const Container = embedded ? 'section' : 'main';
  return (
    <Container className={`album-page${embedded ? ' album-page--embedded' : ''}`}>
      {!embedded && (
        <header className="album-header">
          <div>
            <span className="album-eyebrow">Không gian làm việc của studio</span>
            <h1>{album?.title || 'Album ảnh'}</h1>
            <p>Chọn khoảnh khắc bạn muốn giữ lại.</p>
          </div>
          <Link
            className="app-back-link album-button album-button--quiet"
            to={`/workflow-bookings/${id}`}
          >
            <ArrowLeft size={16} /> Hồ sơ đơn
          </Link>
        </header>
      )}
      <div className="album-messages" aria-live="polite">
        {error && (
          <p role="alert" className="album-error">
            {error}
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
        <AlbumSyncProgress
          pending={background.pending}
          failed={background.failed}
          message={background.message}
          progress={background.progress}
        />
      </div>
      {!loaded ? (
        <p role="status">Đang mở album…</p>
      ) : (
        <>
          <section className="album-management" aria-label="Quản lý album">
            {(!embedded || section === 'selection') && (
              <>
                <div className="album-panel">
                  <div className="album-panel__head">
                    <div>
                      <h2>Album chọn ảnh</h2>
                      <p className="album-panel__subtitle">
                        Cấu hình thư mục ảnh gốc trên Google Drive và giới hạn ảnh khách được chọn.
                      </p>
                    </div>
                  </div>
                  <label>
                    Tên album
                    <input
                      value={title}
                      maxLength={160}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </label>
                  <label>
                    Thư mục Drive · mỗi link một dòng
                    <textarea
                      value={folders}
                      disabled={busy || (!!album && album.status !== 'draft')}
                      onChange={(e) => setFolders(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/..."
                      rows={3}
                    />
                  </label>
                  <p className="album-hint">
                    {album && album.status !== 'draft'
                      ? 'Album đã xuất bản; không thể đổi nguồn ảnh (chỉ cập nhật lại từ thư mục hiện tại).'
                      : 'Bật “Bất kỳ ai có đường liên kết” trên Drive. Chỉ ảnh trực tiếp trong từng thư mục được đưa vào album.'}
                  </p>
                  <label>
                    Số ảnh được chọn · 0 là không giới hạn
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={limit}
                      onChange={(e) => setLimit(e.target.value)}
                    />
                  </label>
                  <div className="album-actions">
                    <button
                      className={!album || album.status === 'draft' ? 'album-button--primary' : ''}
                      disabled={busy || (!!album && album.status !== 'draft')}
                      onClick={() =>
                        void command('configure', {
                          title,
                          limit: Number(limit),
                          folders: splitFolders(folders),
                        })
                      }
                    >
                      Lưu và lấy ảnh
                    </button>
                    {album && (
                      <button
                        className={album.status !== 'draft' ? 'album-button--primary' : ''}
                        disabled={busy}
                        onClick={() => void command('sync')}
                      >
                        Cập nhật từ Drive
                      </button>
                    )}
                  </div>
                </div>
                {album && (
                  <div className="album-panel">
                    <div className="album-panel__head">
                      <div>
                        <h2>Chia sẻ và lựa chọn</h2>
                        <p className="album-panel__subtitle">
                          Quản lý quyền chọn ảnh, link gửi khách và xuất danh sách ảnh cho hậu kỳ.
                        </p>
                      </div>
                      <span
                        className={`album-badge ${
                          album.status === 'open'
                            ? 'album-badge--open'
                            : album.status === 'closed'
                              ? 'album-badge--closed'
                              : ''
                        }`}
                      >
                        {album.status === 'draft'
                          ? 'Bản nháp · khách chưa xem được'
                          : album.status === 'open'
                            ? 'Đang mở chọn ảnh'
                            : 'Đã khóa lựa chọn'}
                      </span>
                    </div>

                    <div className="album-section">
                      <h3 className="album-section__title">1. Trạng thái chọn ảnh của khách</h3>
                      <p className="album-section__desc">
                        {album.status === 'draft'
                          ? 'Album đang là bản nháp. Xuất bản để khách bắt đầu xem và chọn ảnh.'
                          : album.status === 'open'
                            ? 'Khách đang có thể chọn ảnh trong album. Bấm “Đóng lựa chọn” khi đã chốt xong.'
                            : 'Khách chỉ xem được ảnh, không chọn thêm được nữa. Bấm “Mở lại lựa chọn” nếu cần chọn bổ sung.'}
                      </p>
                      <div className="album-actions">
                        <button
                          className={album.status !== 'open' ? 'album-button--primary' : ''}
                          disabled={busy || album.status === 'open'}
                          onClick={() =>
                            void command(album.status === 'draft' ? 'publish' : 'reopen')
                          }
                        >
                          {album.status === 'draft' ? 'Xuất bản album' : 'Mở lại lựa chọn'}
                        </button>
                        <button
                          disabled={busy || album.status !== 'open'}
                          onClick={() => void command('close')}
                        >
                          Đóng lựa chọn
                        </button>
                      </div>
                    </div>

                    <div className="album-section">
                      <h3 className="album-section__title">2. Link chia sẻ không cần đăng nhập</h3>
                      <p className="album-section__desc">
                        {album.shared
                          ? 'Đang có link chia sẻ công khai. Tạo link mới sẽ vô hiệu hóa link cũ.'
                          : 'Tạo đường dẫn để gửi cho khách hoặc cả lớp mở xem album trực tiếp.'}
                      </p>
                      <div className="album-actions">
                        <button disabled={busy} onClick={() => void command('share')}>
                          {album.shared ? 'Tạo link mới (thu hồi link cũ)' : 'Tạo link cho khách'}
                        </button>
                        <button
                          className="album-button--danger"
                          disabled={busy || !album.shared}
                          onClick={() => void command('revoke')}
                        >
                          Thu hồi link
                        </button>
                      </div>
                      {shareUrl && (
                        <label>
                          Link khách · lưu lại để gửi
                          <div className="album-copy-row">
                            <input readOnly value={shareUrl} />
                            <button onClick={() => void copy(shareUrl)}>Sao chép link</button>
                          </div>
                        </label>
                      )}
                    </div>

                    <div className="album-section">
                      <h3 className="album-section__title">3. Xuất danh sách ảnh đã chọn</h3>
                      <p className="album-section__desc">
                        Xuất tên file ({album.photos.filter((p) => p.selected).length} ảnh đã chọn)
                        để tìm và lọc nhanh ảnh gốc trên Lightroom / Bridge.
                      </p>
                      <div className="album-actions">
                        <button disabled={busy} onClick={() => void exportNames()}>
                          Lấy tên file đã chọn
                        </button>
                        <label className="album-checkbox">
                          <input
                            type="checkbox"
                            checked={extension}
                            onChange={(e) => setExtension(e.target.checked)}
                          />
                          <span>Giữ đuôi file</span>
                        </label>
                      </div>
                      {exportText && (
                        <>
                          <textarea
                            aria-label="Tên file đã chọn"
                            readOnly
                            value={exportText}
                            rows={4}
                          />
                          <div className="album-actions">
                            <button onClick={() => void copy(exportText)}>
                              Sao chép danh sách
                            </button>
                            <button onClick={downloadText}>Tải TXT</button>
                          </div>
                        </>
                      )}
                    </div>

                    {!!album.skipped?.length && (
                      <details>
                        <summary>{album.skipped.length} tệp được bỏ qua</summary>
                        <ul>
                          {album.skipped.map((name, index) => (
                            <li key={index}>{name}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                    {!!album.selectionHistory?.length && (
                      <details>
                        <summary>Lịch sử chốt ({album.selectionHistory.length})</summary>
                        {album.selectionHistory.map((entry, index) => (
                          <div key={index}>
                            <p>
                              {new Date(entry.at).toLocaleString('vi-VN')} · {entry.count} ảnh
                            </p>
                            <button disabled={busy} onClick={() => void exportNames(entry.round)}>
                              Lấy tên file lần chốt {entry.round}
                            </button>
                          </div>
                        ))}
                      </details>
                    )}
                  </div>
                )}
              </>
            )}
            {(!embedded || section === 'delivery') && (
              <>
                {album && (
                  <div className="album-panel">
                    <div className="album-panel__head">
                      <div>
                        <h2>Link xem ảnh bàn giao cho cả lớp (không cần đăng nhập)</h2>
                        <p className="album-panel__subtitle">
                          Gửi link này cho toàn bộ học sinh trong lớp để xem và tải ảnh bàn giao mà
                          không cần tạo tài khoản.
                        </p>
                      </div>
                    </div>
                    <div className="album-actions">
                      <button
                        className={!album.shared ? 'album-button--primary' : ''}
                        disabled={busy}
                        onClick={() => void command('share')}
                      >
                        {album.shared
                          ? 'Tạo link mới (thu hồi link cũ)'
                          : 'Tạo link xem ảnh cho cả lớp'}
                      </button>
                      <button
                        className="album-button--danger"
                        disabled={busy || !album.shared}
                        onClick={() => void command('revoke')}
                      >
                        Thu hồi link
                      </button>
                    </div>
                    {shareUrl && (
                      <label>
                        Link xem ảnh bàn giao · sao chép gửi cho lớp
                        <div className="album-copy-row">
                          <input readOnly value={shareUrl} />
                          <button onClick={() => void copy(shareUrl)}>Sao chép link</button>
                        </div>
                      </label>
                    )}
                  </div>
                )}
                <div className="album-panel">
                  <div className="album-panel__head">
                    <div>
                      <h2>Giao ảnh đã chỉnh</h2>
                      <p className="album-panel__subtitle">
                        Dán link thư mục Google Drive chứa toàn bộ album ảnh bàn giao để lấy ảnh và
                        gửi cho lớp.
                      </p>
                    </div>
                  </div>
                  <label>
                    Thư mục bản bàn giao · mỗi link một dòng
                    <textarea
                      value={deliveryFolders}
                      onChange={(e) => setDeliveryFolders(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/..."
                      rows={3}
                    />
                  </label>
                  <p className="album-hint">
                    Dùng thư mục riêng cho mỗi phiên bản. Giữ nguyên ảnh đã giao để khách xem lại.
                  </p>
                  <div className="album-actions">
                    {embedded && section === 'delivery' ? (
                      <button
                        className="album-button--primary"
                        disabled={
                          busy ||
                          !deliveryFolders.trim() ||
                          (lifecycle ?? album?.lifecycle) !== 'editing'
                        }
                        onClick={() => {
                          const links = splitFolders(deliveryFolders);
                          if (!links.length) return;
                          pendingAutoDeliver.current = true;
                          void command('delivery-sync', { folders: links }).then((res) => {
                            if (!res && !background.pending) pendingAutoDeliver.current = false;
                          });
                        }}
                      >
                        Up & gửi bản bàn giao
                      </button>
                    ) : (
                      <>
                        <button
                          className="album-button--primary"
                          disabled={busy}
                          onClick={() =>
                            void command('delivery-sync', {
                              folders: splitFolders(deliveryFolders),
                            })
                          }
                        >
                          Lấy ảnh đã chỉnh
                        </button>
                        <button
                          disabled={
                            busy ||
                            !album?.photos.some((p) => p.deliveryVersion === -1 && p.available)
                          }
                          onClick={() => setTab(-1)}
                        >
                          Xem bản chuẩn bị giao
                        </button>
                        <button
                          className="album-button--primary"
                          disabled={
                            busy ||
                            !album ||
                            (lifecycle ?? album.lifecycle) !== 'editing' ||
                            !album.photos.some((p) => p.deliveryVersion === -1 && p.available)
                          }
                          onClick={() =>
                            album &&
                            void workflowAction('progress.update', {
                              status: 'delivered',
                              driveAlbum: true,
                              albumVersion: album.version,
                            })
                          }
                        >
                          Gửi bản bàn giao mới
                        </button>
                      </>
                    )}
                  </div>
                  {album && (lifecycle ?? album.lifecycle) === 'delivered' && (
                    <>
                      <label>
                        Lý do bắt đầu chỉnh lại
                        <textarea
                          value={revisionNote}
                          maxLength={2000}
                          onChange={(e) => setRevisionNote(e.target.value)}
                        />
                      </label>
                      <button
                        disabled={busy || !revisionNote.trim()}
                        onClick={() =>
                          void workflowAction('delivery.revision.start', {
                            deliveryVersion: album.latestDeliveryVersion,
                            note: revisionNote,
                          })
                        }
                      >
                        Bắt đầu chỉnh lại
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </section>
          {album &&
            (!embedded ||
              section === 'selection' ||
              tab === -1 ||
              album.deliveryVersions.includes(tab)) && (
              <>
                {!embedded && (
                  <nav className="album-tabs" aria-label="Các phần ảnh">
                    <button aria-pressed={tab === 0} onClick={() => setTab(0)}>
                      Ảnh chọn
                    </button>
                    {album.deliveryVersions.map((v) => (
                      <button key={v} aria-pressed={tab === v} onClick={() => setTab(v)}>
                        Ảnh đã chỉnh · Bản {v}
                      </button>
                    ))}
                    {album.photos.some((p) => p.deliveryVersion === -1) && (
                      <button aria-pressed={tab === -1} onClick={() => setTab(-1)}>
                        Bản chuẩn bị giao
                      </button>
                    )}
                  </nav>
                )}
                <div className="album-toolbar">
                  <div>
                    <strong>
                      {tab === 0
                        ? `${chosen}${album.limit ? `/${album.limit}` : ''} ảnh đã chọn`
                        : `${allPhotos.length} ảnh`}
                    </strong>
                    <p>
                      {tab === 0 && album.status === 'closed'
                        ? 'Lựa chọn đã khóa. Liên hệ studio nếu muốn thay đổi.'
                        : tab > 0 && tab !== album.latestDeliveryVersion
                          ? 'Bạn đang xem bản cũ · chỉ xem'
                          : tab === -1
                            ? 'Khách chưa xem được bản này'
                            : 'Bấm vào ảnh để xem lớn. Phản hồi chung nằm ở trang bàn giao ảnh.'}
                    </p>
                  </div>
                  <div className="album-actions">
                    <label className="album-filter">
                      Lọc ảnh
                      <select
                        aria-label="Lọc ảnh"
                        value={filter}
                        onChange={(e) => {
                          setFilter(e.target.value);
                          setShown(60);
                        }}
                      >
                        <option value="all">Tất cả</option>
                        {tab === 0 && <option value="selected">Đã chọn</option>}
                        {tab === 0 && <option value="notes">Có ghi chú</option>}
                      </select>
                    </label>
                    {tab === 0 && (
                      <label className="album-filter">
                        Thư mục
                        <select
                          aria-label="Thư mục"
                          value={folder}
                          onChange={(e) => {
                            setFolder(e.target.value);
                            setShown(60);
                          }}
                        >
                          <option value="">Tất cả thư mục</option>
                          {album.folders.map((f) => (
                            <option value={f.id} key={f.id}>
                              {f.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button disabled={busy} onClick={() => void refresh()}>
                      Tải lại album
                    </button>
                  </div>
                </div>
                <section className="album-grid" aria-label="Danh sách ảnh">
                  {filtered.slice(0, shown).map((photo) => (
                    <article
                      className={`album-card ${photo.selected ? 'album-card--selected' : ''}`}
                      key={photo.id}
                    >
                      <button
                        className="album-card__open"
                        onClick={() => {
                          setImageUrl('');
                          setSelectedId(photo.id);
                        }}
                        aria-label={`Xem ${photo.name}`}
                      >
                        <AlbumImage client={client} photo={photo} thumbnail />
                      </button>
                      <div className="album-card__caption">
                        <span title={photo.name}>{photo.name}</span>
                        {tab === 0 && (
                          <button
                            className="album-heart"
                            aria-label={`${photo.selected ? 'Bỏ chọn' : 'Chọn'} ${photo.name}`}
                            aria-pressed={photo.selected}
                            disabled
                          >
                            <Heart size={18} fill={photo.selected ? 'currentColor' : 'none'} />
                          </button>
                        )}
                      </div>
                      {tab === 0 && photo.note && <p className="album-card__note">{photo.note}</p>}
                      {tab === 0 && photo.available && (
                        <button
                          className="album-cover-button"
                          disabled={busy}
                          onClick={() => void command('cover', { coverId: photo.driveId })}
                        >
                          Đặt làm ảnh bìa
                        </button>
                      )}
                    </article>
                  ))}
                </section>
                {!filtered.length && <p className="album-empty">Chưa có ảnh phù hợp.</p>}
                {filtered.length > shown && (
                  <button className="album-more" onClick={() => setShown((v) => v + 60)}>
                    Xem thêm ảnh ({filtered.length - shown})
                  </button>
                )}
                {selected && (
                  <div
                    className="album-viewer"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="album-photo-title"
                  >
                    <button
                      className="album-viewer__close"
                      aria-label="Đóng ảnh"
                      onClick={() => setSelectedId('')}
                    >
                      <X />
                    </button>
                    <div className="album-viewer__image">
                      <AlbumImage
                        key={selected.id}
                        client={client}
                        photo={selected}
                        onUrl={setModalUrl}
                      />
                    </div>
                    <aside>
                      <h2 id="album-photo-title">{selected.name}</h2>
                      <div className="album-actions">
                        <button
                          aria-label="Ảnh trước"
                          disabled={allPhotos.indexOf(selected) === 0}
                          onClick={() => {
                            setImageUrl('');
                            setSelectedId(allPhotos[allPhotos.indexOf(selected) - 1].id);
                          }}
                        >
                          <ChevronLeft />
                        </button>
                        <button
                          aria-label="Ảnh tiếp"
                          disabled={allPhotos.indexOf(selected) === allPhotos.length - 1}
                          onClick={() => {
                            setImageUrl('');
                            setSelectedId(allPhotos[allPhotos.indexOf(selected) + 1].id);
                          }}
                        >
                          <ChevronRight />
                        </button>
                        {imageUrl && (
                          <a className="album-button" href={imageUrl} download={selected.name}>
                            <Download size={16} /> Tải ảnh
                          </a>
                        )}
                      </div>
                      {tab === 0 && (
                        <button disabled>
                          <Heart size={16} />{' '}
                          {selected.selected ? 'Đã chọn · Bỏ chọn' : 'Chọn ảnh này'}
                        </button>
                      )}
                      {tab === 0 && (
                        <label>
                          Ghi chú cho studio
                          <CustomerTextarea
                            aria-label="Ghi chú cho studio"
                            rows={5}
                            maxLength={2000}
                            value={selected.note}
                            readOnly
                          />
                        </label>
                      )}
                      {error && (
                        <p role="alert" className="album-error">
                          {error}
                        </p>
                      )}
                      {notice && <p role="status">{notice}</p>}
                      <AlbumSyncProgress
                        pending={background.pending}
                        failed={background.failed}
                        message={background.message}
                        progress={background.progress}
                      />
                      <button disabled={busy} onClick={() => void refresh()}>
                        Tải lại album
                      </button>
                      <p className="album-hint">
                        {tab === 0
                          ? 'Ghi chú chọn ảnh gốc của khách.'
                          : 'Xem phản hồi chung cho toàn album tại trang bàn giao ảnh.'}
                      </p>
                      {tab > 0 && !embedded && (
                        <Link to={`/workflow-bookings/${id}/delivery`}>Xem phản hồi album</Link>
                      )}
                    </aside>
                  </div>
                )}
              </>
            )}
        </>
      )}
    </Container>
  );
}
