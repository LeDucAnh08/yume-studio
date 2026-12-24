import { useCallback, useState, type CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import '../../styles/customer-image.css';

interface CustomerImageProps {
  src: string;
  srcSet?: string;
  sizes?: string;
  alt: string;
  width: number;
  height: number;
  priority?: boolean;
  className?: string;
}

const API_ORIGIN = (() => {
  const raw = import.meta.env.VITE_API_URL;
  if (!raw || !/^https?:\/\//i.test(raw)) return '';
  try {
    return new URL(raw).origin;
  } catch {
    return '';
  }
})();

export function CustomerImage({
  src,
  srcSet,
  sizes,
  alt,
  width,
  height,
  priority = false,
  className,
}: CustomerImageProps) {
  const resolvedSrc = src.startsWith('/api/') && API_ORIGIN ? `${API_ORIGIN}${src}` : src;
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const status =
    failedSrc === resolvedSrc ? 'error' : loadedSrc === resolvedSrc ? 'loaded' : 'loading';
  const checkCachedImage = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image?.complete) return;
      if (image.naturalWidth > 0) {
        setLoadedSrc(resolvedSrc);
        setFailedSrc(null);
      } else setFailedSrc(resolvedSrc);
    },
    [resolvedSrc],
  );

  return (
    <div
      className={cn('customer-image', className)}
      data-status={status}
      style={{ '--customer-image-ratio': `${width} / ${height}` } as CSSProperties}
    >
      <img
        key={resolvedSrc}
        ref={checkCachedImage}
        src={resolvedSrc}
        srcSet={srcSet}
        sizes={sizes}
        width={width}
        height={height}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        {...{ fetchpriority: priority ? 'high' : 'auto' }}
        decoding="async"
        onLoad={() => {
          setLoadedSrc(resolvedSrc);
          setFailedSrc(null);
        }}
        onError={() => setFailedSrc(resolvedSrc)}
      />
      {status !== 'loaded' && (
        <span className="customer-image__placeholder" aria-hidden="true">
          {status === 'error' ? 'Không tải được ảnh' : null}
        </span>
      )}
    </div>
  );
}
