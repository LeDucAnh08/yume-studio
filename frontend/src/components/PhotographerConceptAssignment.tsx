import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../services/api';
import { conceptError } from '../services/conceptService';
import { Badge, Button, Card, CardContent, Checkbox } from './ui';

interface ConceptOption {
  _id: string;
  name: string;
  active: boolean;
}

interface PhotographerConceptPayload {
  photographer: string;
  assignedConceptIds: string[];
  concepts: ConceptOption[];
}

export default function PhotographerConceptAssignment({ photographer }: { photographer: string }) {
  const [concepts, setConcepts] = useState<ConceptOption[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setLoading(true);
    setError('');
    api
      .get<{ data: PhotographerConceptPayload }>(
        `/photographers/${encodeURIComponent(photographer)}/concepts`,
        { signal: abort.signal },
      )
      .then((res) => {
        if (abort.signal.aborted) return;
        const payload = res.data.data;
        setConcepts(payload.concepts || []);
        setSavedIds(payload.assignedConceptIds || []);
        setSelectedIds(payload.assignedConceptIds || []);
      })
      .catch((e) => {
        if (!abort.signal.aborted) setError(conceptError(e));
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false);
      });
    return () => abort.abort();
  }, [photographer, reload]);

  const toggleConcept = (id: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((item) => item !== id),
    );
  };

  const dirty =
    savedIds.length !== selectedIds.length ||
    savedIds.some((id) => !selectedIds.includes(id)) ||
    selectedIds.some((id) => !savedIds.includes(id));

  const saveAssignment = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api.put<{ data: PhotographerConceptPayload }>(
        `/photographers/${encodeURIComponent(photographer)}/concepts`,
        { conceptIds: selectedIds },
      );
      const payload = res.data.data;
      setConcepts(payload.concepts || []);
      setSavedIds(payload.assignedConceptIds || []);
      setSelectedIds(payload.assignedConceptIds || []);
      toast.success('Đã cập nhật phân công concept cho thợ.');
    } catch (e) {
      setError(conceptError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">Phân công concept chụp</h2>
            <p className="text-sm text-muted-foreground">
              Khách đặt lịch concept chỉ nhìn thấy và chọn được thợ sau khi portfolio đã duyệt và
              được phân công vào concept tương ứng.
            </p>
          </div>
          {!loading && concepts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setSelectedIds(concepts.map((c) => c._id))}
              >
                Chọn tất cả
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy || selectedIds.length === 0}
                onClick={() => setSelectedIds([])}
              >
                Bỏ chọn hết
              </Button>
            </div>
          )}
        </div>

        {error && (
          <div role="alert" className="space-y-2 text-sm text-destructive">
            <p>{error}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setReload((v) => v + 1)}
            >
              Tải lại phân công
            </Button>
          </div>
        )}

        {loading ? (
          <p role="status" className="text-sm text-muted-foreground">
            Đang tải danh sách concept…
          </p>
        ) : concepts.length === 0 && !error ? (
          <p className="text-sm text-muted-foreground">
            Chưa có concept nào trong hệ thống. Tạo concept ở mục Quản lý concept trước khi phân
            công.
          </p>
        ) : !error ? (
          <>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {concepts.map((concept) => {
                const checked = selectedIds.includes(concept._id);
                return (
                  <label
                    key={concept._id}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm hover:bg-muted/40"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Checkbox
                        checked={checked}
                        disabled={busy}
                        onCheckedChange={(value) => toggleConcept(concept._id, value === true)}
                      />
                      <span className="truncate font-medium">{concept.name}</span>
                    </span>
                    {!concept.active && (
                      <Badge variant="outline" className="shrink-0 text-xs text-muted-foreground">
                        Đã ẩn
                      </Badge>
                    )}
                  </label>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <span className="text-xs text-muted-foreground">
                Đã chọn {selectedIds.length}/{concepts.length} concept
              </span>
              <Button type="button" disabled={busy || !dirty} onClick={() => void saveAssignment()}>
                {busy ? 'Đang lưu…' : 'Lưu phân công concept'}
              </Button>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
