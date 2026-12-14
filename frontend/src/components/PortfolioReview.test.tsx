import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../services/api';
import PortfolioReview from './PortfolioReview';
vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('./PhotographerPortfolio', () => ({
  default: ({ profile }: { profile: { name: string } }) => <p>Preview: {profile.name}</p>,
}));
const review = {
  _id: '10',
  photographer: '1',
  name: 'Thợ A',
  concepts: [],
  content: { bio: 'Bản gửi', portraitUrl: '', coverUrl: '', portfolio: [] },
  revision: 7,
  state: 'pending_review',
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockImplementation(async (url) => ({
    data: { data: String(url).endsWith('/10') ? review : [{ _id: '10' }] },
  }));
  vi.mocked(api.post).mockResolvedValue({});
});
it('previews the immutable pending snapshot and requires a reason before rejection', async () => {
  render(<PortfolioReview photographer="1" />);
  await screen.findByText('Preview: Thợ A');
  expect(api.get).toHaveBeenCalledWith(
    '/photographers/portfolio-reviews',
    expect.objectContaining({ params: { photographer: '1', status: 'pending_review' } }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Nhập lý do');
  expect(api.post).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Bổ sung lời giới thiệu' } });
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith('/photographers/portfolio-reviews/10/reject', {
      expectedRevision: 7,
      reviewNote: 'Bổ sung lời giới thiệu',
    }),
  );
});
it('keeps the submitted snapshot visible when a stale approval fails', async () => {
  vi.mocked(api.post).mockRejectedValue({
    response: { status: 409, data: { message: 'Bản gửi đã được xử lý.' } },
  });
  render(<PortfolioReview photographer="1" />);
  await screen.findByText('Preview: Thợ A');
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt và công khai' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Bản gửi đã được xử lý.');
  expect(screen.getByText('Preview: Thợ A')).toBeInTheDocument();
});
