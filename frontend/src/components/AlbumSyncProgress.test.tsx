import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AlbumSyncProgress } from './AlbumSyncProgress';

afterEach(cleanup);

describe('AlbumSyncProgress', () => {
  it('renders an indeterminate progress bar while scanning Drive', () => {
    render(
      <AlbumSyncProgress
        pending
        failed={false}
        message="Đang quét Google Drive · 2/5 thư mục · 120 ảnh"
        progress={{
          phase: 'scanning',
          percent: null,
          foldersDone: 2,
          foldersTotal: 5,
          photosFound: 120,
        }}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Đang quét Google Drive · 2/5 thư mục · 120 ảnh',
    );
    const bar = screen.getByRole('progressbar', { name: 'Tiến độ đồng bộ album' });
    expect(bar).not.toHaveAttribute('aria-valuenow');
  });

  it('renders a percentage progress bar while saving photos', () => {
    render(
      <AlbumSyncProgress
        pending
        failed={false}
        message="Đang lưu ảnh vào album · 120/480 ảnh (25%)"
        progress={{
          phase: 'saving',
          percent: 25,
          photosDone: 120,
          photosTotal: 480,
        }}
      />,
    );
    expect(screen.getByText('25%')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Tiến độ đồng bộ album' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
  });

  it('renders alert text without a progress bar when failed', () => {
    render(<AlbumSyncProgress pending={false} failed message="Không đọc được thư mục Drive." />);
    expect(screen.getByRole('alert')).toHaveTextContent('Không đọc được thư mục Drive.');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
