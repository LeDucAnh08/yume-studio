import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  proposalServiceLabels,
  saleError,
  saleProposalService,
  startSalePreparation,
  type ProposalService,
} from '../services/saleProposalService';
import type { User } from '../types';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
} from './ui';

export default function CreateOrderButton({ rentalOnly = false }: { rentalOnly?: boolean }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(params.get('create') === '1');
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState<Pick<User, '_id' | 'name' | 'username'>[]>([]);
  const [client, setClient] = useState('');
  const [service, setService] = useState<ProposalService>(rentalOnly ? 'rental' : 'yearbook');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      saleProposalService
        .customers(search)
        .then((value) => {
          if (active) setCustomers(value);
        })
        .catch((loadError: unknown) => {
          if (active) {
            setCustomers([]);
            setError(saleError(loadError));
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, search]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (params.has('create'))
      setParams(
        (previous) => {
          const updated = new URLSearchParams(previous);
          updated.delete('create');
          return updated;
        },
        { replace: true },
      );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const selected = customers.find((customer) => customer._id === client);
    if (!selected || loading) {
      setError('Vui lòng chọn tài khoản khách hàng đang hoạt động.');
      return;
    }
    if (user) {
      try {
        const returnParams = new URLSearchParams(params);
        returnParams.delete('create');
        navigate(startSalePreparation(user, selected, service), {
          state: {
            bookingOrdersReturnTo:
              location.pathname + (returnParams.size ? '?' + returnParams : ''),
          },
        });
      } catch {
        setError('Chưa mở được form đặt hộ. Vui lòng thử lại.');
      }
    }
  };

  if (!user?.roles.some((role) => [0, 1, 7].includes(role))) return null;
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden="true" />
          Tạo đơn
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tạo đơn</DialogTitle>
          <DialogDescription>
            Chọn khách hàng và dịch vụ để soạn và tạo đơn đặt hộ trong khu vực quản trị.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <label className="block space-y-2">
            <span>Tìm khách hàng</span>
            <Input
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
                setClient('');
              }}
              placeholder="Tên hoặc tên đăng nhập"
            />
          </label>
          <label className="block space-y-2">
            <span>Khách hàng</span>
            <select
              className="min-h-11 w-full rounded-md border bg-background px-3"
              value={client}
              aria-describedby={error ? 'create-order-error' : undefined}
              onChange={(event) => {
                setClient(event.target.value);
                setError('');
              }}
            >
              <option value="">
                {loading ? 'Đang tải khách hàng…' : 'Chọn tài khoản khách đang hoạt động'}
              </option>
              {customers.map((customer) => (
                <option key={customer._id} value={customer._id}>
                  {customer.name} · {customer.username}
                </option>
              ))}
            </select>
          </label>
          {rentalOnly ? (
            <p className="text-sm">Dịch vụ · Thuê trang phục</p>
          ) : (
            <label className="block space-y-2">
              <span>Dịch vụ</span>
              <select
                className="min-h-11 w-full rounded-md border bg-background px-3"
                value={service}
                onChange={(event) => setService(event.target.value as ProposalService)}
              >
                {Object.entries(proposalServiceLabels)
                  .filter(([value]) => value !== 'rental')
                  .map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {error && (
            <p id="create-order-error" role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <Button type="button" variant="outline" onClick={() => changeOpen(false)}>
              Hủy
            </Button>
            <Button type="submit">Tiếp tục</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
