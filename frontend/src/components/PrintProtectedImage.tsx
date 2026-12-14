import { useEffect, useState } from 'react';
import { printService } from '@/services/printService';

export function PrintProtectedImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setUrl('');
      setFailed(true);
      return;
    }
    const controller = new AbortController();
    let objectUrl = '';
    setFailed(false);
    printService
      .fetchProtectedBlob(src, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) {
    return (
      <div
        className={`flex items-center justify-center bg-muted text-xs text-muted-foreground ${className || ''}`}
      >
        Không tải được ảnh
      </div>
    );
  }
  if (!url) {
    return (
      <div
        className={`flex items-center justify-center bg-muted/60 text-xs text-muted-foreground ${className || ''}`}
      >
        Đang tải…
      </div>
    );
  }
  return <img src={url} alt={alt} className={className} />;
}
