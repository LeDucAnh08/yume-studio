import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui';
import { Modal } from '@/components/ui/modal';

interface Props {
  file: File | null;
  /** Tỉ lệ rộng / cao của khung hiển thị. */
  aspect: number;
  title?: string;
  outputWidth?: number;
  onCancel: () => void;
  onConfirm: (cropped: File) => void;
}

const MAX_ZOOM = 3;
const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Cắt ảnh theo khung cố định: kéo để chọn vùng, thanh trượt để phóng to. Không dùng thư viện ngoài. */
export function ImageCropDialog({
  file,
  aspect,
  title = 'Cắt ảnh cho vừa khung hiển thị',
  outputWidth = 1600,
  onCancel,
  onConfirm,
}: Props) {
  const [url, setUrl] = useState('');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [center, setCenter] = useState({ x: 0, y: 0 });
  const [error, setError] = useState('');
  const frame = useRef<HTMLDivElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);

  useEffect(() => {
    if (!file) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    setNatural(null);
    setZoom(1);
    setCenter({ x: 0, y: 0 });
    setError('');
    return () => URL.revokeObjectURL(next);
  }, [file]);

  // Kích thước ảnh theo đơn vị khung (1 = đúng bằng khung), đã phủ kín khung ở zoom = 1.
  const size = (() => {
    if (!natural) return { w: 1, h: 1 };
    const ratio = natural.w / natural.h;
    const base = ratio >= aspect ? { w: ratio / aspect, h: 1 } : { w: 1, h: aspect / ratio };
    return { w: base.w * zoom, h: base.h * zoom };
  })();
  const limit = { x: (size.w - 1) / 2, y: (size.h - 1) / 2 };
  const pos = { x: clamp(center.x, limit.x), y: clamp(center.y, limit.y) };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, cx: pos.x, cy: pos.y };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    const box = frame.current?.getBoundingClientRect();
    if (!start || !box?.width || !box.height) return;
    setCenter({
      x: clamp(start.cx + (event.clientX - start.x) / box.width, limit.x),
      y: clamp(start.cy + (event.clientY - start.y) / box.height, limit.y),
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = 0.04;
    const move: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const delta = move[event.key];
    if (!delta) return;
    event.preventDefault();
    setCenter({ x: clamp(pos.x + delta[0], limit.x), y: clamp(pos.y + delta[1], limit.y) });
  };

  const confirm = () => {
    const img = image.current;
    if (!file || !img || !natural) return;
    const width = outputWidth;
    const height = Math.round(outputWidth / aspect);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('Trình duyệt không hỗ trợ cắt ảnh.');
      return;
    }
    const sw = natural.w / size.w;
    const sh = natural.h / size.h;
    const sx = natural.w / 2 - pos.x * sw - sw / 2;
    const sy = natural.h / 2 - pos.y * sh - sh / 2;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.drawImage(img, sx, sy, sw, sh, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Không cắt được ảnh, vui lòng thử ảnh khác.');
          return;
        }
        const base = file.name.replace(/\.[^.]+$/, '') || 'anh-bia';
        onConfirm(new File([blob], `${base}.jpg`, { type: 'image/jpeg' }));
      },
      'image/jpeg',
      0.9,
    );
  };

  return (
    <Modal
      open={!!file}
      onOpenChange={(open) => !open && onCancel()}
      title={title}
      description="Kéo ảnh để chọn vùng hiển thị, dùng thanh trượt để phóng to. Khung là phần khách sẽ thấy."
      size="md"
    >
      <div className="space-y-4">
        <div
          ref={frame}
          role="group"
          tabIndex={0}
          aria-label="Khung cắt ảnh. Dùng phím mũi tên để di chuyển ảnh."
          className="relative mx-auto w-full max-w-xl cursor-grab touch-none select-none overflow-hidden rounded-xl border bg-muted active:cursor-grabbing"
          style={{ aspectRatio: String(aspect) }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={onKeyDown}
        >
          {url && (
            <img
              ref={image}
              src={url}
              alt="Ảnh đang cắt"
              draggable={false}
              onLoad={(event) =>
                setNatural({
                  w: event.currentTarget.naturalWidth,
                  h: event.currentTarget.naturalHeight,
                })
              }
              className="pointer-events-none absolute max-w-none"
              style={{
                width: `${size.w * 100}%`,
                height: `${size.h * 100}%`,
                left: `${(0.5 + pos.x) * 100}%`,
                top: `${(0.5 + pos.y) * 100}%`,
                transform: 'translate(-50%, -50%)',
              }}
            />
          )}
        </div>
        <label className="mx-auto flex w-full max-w-xl items-center gap-3 text-sm font-medium">
          Thu phóng
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.05}
            value={zoom}
            className="flex-1"
            onChange={(event) => setZoom(Number(event.target.value))}
          />
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            Hủy
          </Button>
          <Button type="button" disabled={!natural} onClick={confirm}>
            Dùng ảnh này
          </Button>
        </div>
      </div>
    </Modal>
  );
}
