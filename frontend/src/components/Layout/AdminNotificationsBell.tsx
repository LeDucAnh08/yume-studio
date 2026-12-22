import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { bookingService, type BookingNotification } from '@/services/bookingService';

export function AdminNotificationsBell() {
  const { user } = useAuth();
  const allowed = Boolean(
    user?.roles?.some((r) => r === 0 || r === 1 || r === 7),
  );
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BookingNotification[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    if (!allowed) return;
    bookingService
      .notifications()
      .then((data) => setItems(data))
      .catch(() => {});
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    load();
    const timer = window.setInterval(load, 45000);
    return () => window.clearInterval(timer);
  }, [allowed, load]);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (!allowed) return null;

  const unreadCount = items.filter((i) => i.unread).length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          load();
        }}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-background text-foreground hover:bg-muted"
        aria-label={`Thông báo${unreadCount > 0 ? ` (${unreadCount} mới)` : ''}`}
        aria-expanded={open}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 inline-flex min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-[18px] text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Thông báo quản trị"
          className="absolute right-0 z-50 mt-2 w-96 max-w-[calc(100vw-24px)] rounded-xl border bg-background p-3 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between gap-2 border-b pb-2">
            <strong className="text-sm font-semibold">
              Thông báo {unreadCount > 0 ? `(${unreadCount} mới)` : ''}
            </strong>
            {unreadCount > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-primary hover:underline"
                onClick={async () => {
                  const latest = items[0]?.at || new Date().toISOString();
                  await bookingService.read(latest).catch(() => {});
                  load();
                }}
              >
                Đánh dấu đã đọc
              </button>
            )}
          </div>
          <div className="max-h-80 space-y-1.5 overflow-y-auto">
            {items.length === 0 && (
              <p className="py-4 text-center text-xs text-muted-foreground">
                Chưa có thông báo nào.
              </p>
            )}
            {items.slice(0, 30).map((item) => {
              const isOverdue = item.message.startsWith('[Quá hạn]');
              const isDue = item.message.startsWith('[Đã đến hạn]');
              return (
                <Link
                  key={item._id}
                  to={item.href || `/workflow-bookings/${item.bookingId}`}
                  onClick={() => setOpen(false)}
                  className={
                    'block rounded-lg border p-2.5 text-xs transition-colors hover:bg-muted/60 ' +
                    (isOverdue
                      ? 'border-red-200 bg-red-50/70 text-red-950'
                      : isDue
                        ? 'border-amber-200 bg-amber-50/70 text-amber-950'
                        : item.unread
                          ? 'border-primary/20 bg-primary/5'
                          : 'border-transparent bg-muted/30')
                  }
                >
                  <p className="font-medium leading-snug">{item.message}</p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {new Date(item.at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
