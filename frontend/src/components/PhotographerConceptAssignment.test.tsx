import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../services/api';
import PhotographerConceptAssignment from './PhotographerConceptAssignment';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const payload = {
  photographer: 'photo-1',
  assignedConceptIds: ['c-1'],
  concepts: [
    { _id: 'c-1', name: 'Nàng thơ', active: true },
    { _id: 'c-2', name: 'Học đường', active: true },
    { _id: 'c-3', name: 'Vintage', active: false },
  ],
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.get).mockResolvedValue({ data: { data: payload } });
  vi.mocked(api.put).mockResolvedValue({
    data: { data: { ...payload, assignedConceptIds: ['c-1', 'c-2'] } },
  });
});

it('loads photographer concepts, updates checkboxes, and saves assignment', async () => {
  render(<PhotographerConceptAssignment photographer="photo-1" />);

  expect(await screen.findByText('Nàng thơ')).toBeInTheDocument();
  expect(screen.getByText('Học đường')).toBeInTheDocument();
  expect(screen.getByText('Đã ẩn')).toBeInTheDocument();
  expect(api.get).toHaveBeenCalledWith(
    '/photographers/photo-1/concepts',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );

  const saveBtn = screen.getByRole('button', { name: 'Lưu phân công concept' });
  expect(saveBtn).toBeDisabled();

  const checkboxes = screen.getAllByRole('checkbox');
  fireEvent.click(checkboxes[1]);
  expect(saveBtn).toBeEnabled();

  fireEvent.click(saveBtn);
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/photographers/photo-1/concepts', {
      conceptIds: ['c-1', 'c-2'],
    }),
  );
  await waitFor(() => expect(saveBtn).toBeDisabled());
});

it('shows load error and retries cleanly', async () => {
  vi.mocked(api.get).mockRejectedValueOnce(new Error('Network error'));
  render(<PhotographerConceptAssignment photographer="photo-1" />);

  expect(await screen.findByRole('alert')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại phân công' }));
  expect(await screen.findByText('Nàng thơ')).toBeInTheDocument();
});
