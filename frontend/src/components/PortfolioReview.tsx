import { useEffect, useState } from 'react';
import api from '../services/api';
import PhotographerPortfolio from './PhotographerPortfolio';
import { previewPortfolio, type PersonalPortfolio } from '../services/photographerPortfolioService';
import { conceptError } from '../services/conceptService';
import { Button, Card, CardContent } from './ui';

type Review = PersonalPortfolio & { _id: string; state: string; submittedAt: string };
export default function PortfolioReview({ photographer }: { photographer: string }) {
  const [review, setReview] = useState<Review | null>(null),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  const [busy, setBusy] = useState(false),
    [reload, setReload] = useState(0),
    [message, setMessage] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    setReview(null);
    setError('');
    setNote('');
    api
      .get<{ data: { _id: string }[] }>('/photographers/portfolio-reviews', {
        params: { photographer, status: 'pending_review' },
        signal: abort.signal,
      })
      .then(async (response) =>
        response.data.data[0]
          ? (
              await api.get<{ data: Review }>(
                '/photographers/portfolio-reviews/' + response.data.data[0]._id,
                { signal: abort.signal },
              )
            ).data.data
          : null,
      )
      .then((value) => {
        if (!abort.signal.aborted) setReview(value);
      })
      .catch((e) => {
        if (!abort.signal.aborted && e.response?.status !== 404) setError(conceptError(e));
      });
    return () => abort.abort();
  }, [photographer, reload]);
  const decide = async (decision: 'approve' | 'reject') => {
    if (!review || busy) return;
    if (decision === 'reject' && !note.trim()) {
      setError('Nhập lý do chưa duyệt portfolio.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.post(`/photographers/portfolio-reviews/${review._id}/${decision}`, {
        expectedRevision: review.revision,
        reviewNote: note.trim(),
      });
      setMessage(
        decision === 'approve'
          ? 'Đã duyệt và công khai portfolio.'
          : 'Đã từ chối bản gửi và giữ bản công khai hiện có.',
      );
      setReload((value) => value + 1);
    } catch (e) {
      setError(conceptError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!review && !error && !message) return null;
  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <h2 className="text-lg font-semibold">Duyệt portfolio</h2>
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        {review && (
          <>
            <p>
              Bản gửi số {review.revision}. Duyệt bản này sẽ cập nhật portfolio công khai của thợ.
            </p>
            <div className="customer-ui customer-tokens">
              <PhotographerPortfolio
                profile={previewPortfolio({ ...review, published: false, hasDraft: false })}
                privateMedia
              />
            </div>
            <label className="block space-y-2">
              Ghi chú duyệt (bắt buộc khi từ chối)
              <textarea
                className="block w-full rounded border p-2"
                value={note}
                maxLength={1000}
                rows={3}
                disabled={busy}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void decide('approve')}>
                Duyệt và công khai
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => void decide('reject')}>
                Từ chối
              </Button>
            </div>
          </>
        )}
        {error && (
          <Button variant="outline" disabled={busy} onClick={() => setReload((value) => value + 1)}>
            Tải lại bản gửi
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
