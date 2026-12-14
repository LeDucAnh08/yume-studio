import { useEffect, type Dispatch, type SetStateAction } from 'react';
import type { WorkflowSummary } from '@/services/bookingWorkflowService';

// Re-run server-side filters and pagination when a displayed shoot changes stage.
export function useShootWindowRefresh(
  items: Pick<WorkflowSummary, 'shootWindow'>[],
  reload: Dispatch<SetStateAction<number>>,
) {
  useEffect(() => {
    const now = Date.now();
    const next = Math.min(
      ...items
        .flatMap((item) => [
          Date.parse(item.shootWindow?.startAt || ''),
          Date.parse(item.shootWindow?.endAt || ''),
        ])
        .filter((time) => time > now),
    );
    let timer: number | undefined;
    let refreshed = false;
    const refresh = () => {
      if (refreshed) return;
      const current = Date.now();
      if (current >= next || current - now >= 60000) {
        refreshed = true;
        reload((value) => value + 1);
      } else if (Number.isFinite(next)) {
        window.clearTimeout(timer);
        timer = window.setTimeout(refresh, Math.min(next - current, 2147483647));
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [items, reload]);
}
