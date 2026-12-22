import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageCropDialog } from './ImageCropDialog';

const drawImage = vi.fn();
beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:cover');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: vi.fn(),
    drawImage,
    fillStyle: '',
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) =>
    callback(new Blob(['x'], { type: 'image/jpeg' })),
  );
});
afterEach(() => vi.restoreAllMocks());

describe('ImageCropDialog', () => {
  it('crops the centred cover area to the frame ratio and returns a JPEG file', async () => {
    const onConfirm = vi.fn();
    render(
      <ImageCropDialog
        file={new File(['img'], 'bia.png', { type: 'image/png' })}
        aspect={2}
        outputWidth={1000}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />,
    );
    const image = await screen.findByAltText('Ảnh đang cắt');
    Object.defineProperty(image, 'naturalWidth', { value: 2000 });
    Object.defineProperty(image, 'naturalHeight', { value: 2000 });
    fireEvent.load(image);
    fireEvent.click(screen.getByRole('button', { name: 'Dùng ảnh này' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledOnce());
    // Ảnh vuông, khung 2:1 -> lấy dải giữa rộng 2000 x cao 1000.
    expect(drawImage).toHaveBeenCalledWith(image, 0, 500, 2000, 1000, 0, 0, 1000, 500);
    const file = onConfirm.mock.calls[0][0] as File;
    expect(file.name).toBe('bia.jpg');
    expect(file.type).toBe('image/jpeg');
  });

  it('lets the user cancel without uploading', async () => {
    const onCancel = vi.fn();
    render(
      <ImageCropDialog
        file={new File(['img'], 'bia.png', { type: 'image/png' })}
        aspect={1.6}
        onCancel={onCancel}
        onConfirm={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy' }));
    expect(onCancel).toHaveBeenCalled();
  });
});
