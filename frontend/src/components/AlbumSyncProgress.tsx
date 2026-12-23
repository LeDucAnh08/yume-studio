import type { AlbumOperationProgress } from '../services/backgroundJobService';

interface AlbumSyncProgressProps {
  pending: boolean;
  failed: boolean;
  message: string;
  progress?: AlbumOperationProgress | null;
  className?: string;
  srOnlyWhenSettled?: boolean;
}

export function AlbumSyncProgress({
  pending,
  failed,
  message,
  progress,
  className,
  srOnlyWhenSettled = false,
}: AlbumSyncProgressProps) {
  if (!message) return null;
  if (failed) {
    return (
      <p className={className} data-tone="error" role="alert">
        {message}
      </p>
    );
  }
  if (!pending) {
    return (
      <p className={srOnlyWhenSettled ? 'sr-only' : className} role="status">
        {message}
      </p>
    );
  }
  const percent =
    progress?.percent !== null && progress?.percent !== undefined
      ? Math.max(0, Math.min(100, progress.percent))
      : null;
  return (
    <div className={className ? `album-sync-progress ${className}` : 'album-sync-progress'}>
      <div className="album-sync-progress__header">
        <p className="album-sync-progress__text" role="status">
          {message}
        </p>
        {percent !== null && <span className="album-sync-progress__percent">{percent}%</span>}
      </div>
      <div
        className="album-sync-progress__track"
        role="progressbar"
        aria-label="Tiến độ đồng bộ album"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
      >
        <div
          className={
            percent !== null
              ? 'album-sync-progress__fill'
              : 'album-sync-progress__fill album-sync-progress__fill--indeterminate'
          }
          style={percent !== null ? { width: `${percent}%` } : undefined}
        />
      </div>
    </div>
  );
}
