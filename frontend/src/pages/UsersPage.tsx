import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Plus } from 'lucide-react';
import { toast } from 'react-toastify';
import { userService } from '../services/userService';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchUsers } from '../store/slices/usersSlice';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../types';
import type { User, UserRole } from '../types';
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  FormField,
  Input,
  Label,
  Modal,
  PageHeader,
} from '@/components/ui';
import type { Column } from '@/components/ui';
const ROLE_FILTERS: Array<{ value: string; label: string; roles: UserRole[] }> = [
  { value: 'admin', label: 'Admin', roles: [0, 1] },
  { value: 'sale', label: 'Sale', roles: [7] },
  { value: 'photographer', label: 'Thợ chụp ảnh', roles: [3] },
  { value: 'customer', label: 'Khách hàng', roles: [6] },
];
const STATUS_FILTERS = [
  { value: 'active', label: 'Hoạt động' },
  { value: 'locked', label: 'Đã khoá' },
];

interface FormValues {
  username: string;
  name?: string;
  password?: string;
  isActive: boolean;
}

const UsersPage = () => {
  const { user: me, updateUser } = useAuth();
  const dispatch = useAppDispatch();
  const { list: users } = useAppSelector((s) => s.users);
  const [params, setParams] = useSearchParams();
  const roleFilter = ROLE_FILTERS.some((o) => o.value === params.get('role'))
    ? (params.get('role') as string)
    : '';
  const statusFilter = STATUS_FILTERS.some((o) => o.value === params.get('status'))
    ? (params.get('status') as string)
    : '';
  const updateFilter = (key: 'role' | 'status', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const filteredUsers = useMemo(() => {
    const roles = ROLE_FILTERS.find((o) => o.value === roleFilter)?.roles;
    return users.filter(
      (u) =>
        (!roles || (u.roles ?? []).some((r) => roles.includes(r))) &&
        (!statusFilter || u.isActive === (statusFilter === 'active')),
    );
  }, [users, roleFilter, statusFilter]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<UserRole[]>([]);
  const {
    register,
    handleSubmit,
    reset,
    formState: { isSubmitting },
  } = useForm<FormValues>();

  useEffect(() => {
    dispatch(fetchUsers());
  }, [dispatch]);

  const toggleRole = (role: UserRole) => setSelectedRoles([role]);

  const openCreate = () => {
    setEditing(null);
    setSelectedRoles([]);
    reset({ username: '', name: '', password: '', isActive: true });
    setModalOpen(true);
  };

  const openEdit = (u: User) => {
    setEditing(u);
    setSelectedRoles((u.roles ?? []).slice(0, 1).map((r) => (r === 0 ? 1 : r)));
    reset({ username: u.username, name: u.name ?? '', password: '', isActive: u.isActive });
    setModalOpen(true);
  };

  const onSubmit = async (data: FormValues) => {
    if (selectedRoles.length !== 1) {
      toast.error('Chọn đúng một vai trò cho tài khoản.');
      return;
    }
    if (data.password && data.password.length < 8) {
      toast.error('Mật khẩu phải có ít nhất 8 ký tự.');
      return;
    }
    const payload = {
      ...data,
      roles: selectedRoles,
      ...(data.password ? {} : { password: undefined }),
    };
    try {
      if (editing) {
        const updated = await userService.update(editing._id, payload);
        toast.success('Cập nhật người dùng thành công!');
        if (editing._id === me?._id) {
          updateUser({
            roles: updated.roles ?? selectedRoles,
            name: updated.name ?? data.name,
            username: updated.username ?? data.username,
            isActive: updated.isActive ?? data.isActive,
          });
        }
      } else {
        await userService.create(payload);
        toast.success('Thêm người dùng thành công!');
      }
      setModalOpen(false);
      dispatch(fetchUsers());
    } catch (error) {
      toast.error(
        (error as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Có lỗi xảy ra, vui lòng thử lại.',
      );
    }
  };

  const handleDelete = (id: string) => {
    if (id === me?._id) {
      toast.error('Không thể xoá tài khoản đang đăng nhập.');
      return;
    }
    setConfirmId(id);
  };

  const doDelete = async () => {
    if (!confirmId) return;
    try {
      await userService.remove(confirmId);
      toast.success('Đã xoá tài khoản.');
      dispatch(fetchUsers());
    } catch (error) {
      toast.error(
        (error as { response?: { data?: { message?: string } } })?.response?.data?.message ||
          'Xoá thất bại, vui lòng thử lại.',
      );
    }
    setConfirmId(null);
  };

  const columns: Column<User>[] = [
    {
      key: 'username',
      header: 'Tên đăng nhập',
      render: (u) => (
        <span className="font-medium">
          {u.username}
          {u._id === me?._id && <span className="ml-2 text-xs text-muted-foreground">(bạn)</span>}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Họ tên',
      render: (u) => <span className="text-muted-foreground">{u.name ?? '—'}</span>,
    },
    {
      key: 'roles',
      header: 'Vai trò',
      render: (u) => (
        <div className="flex flex-wrap gap-1">
          {(u.roles ?? []).map((r) => (
            <Badge key={r} variant="secondary">
              {ROLE_LABELS[r] || 'Vai trò đã ngừng sử dụng'}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Trạng thái',
      render: (u) =>
        u.isActive ? (
          <Badge variant="success">Hoạt động</Badge>
        ) : (
          <Badge variant="destructive">Đã khoá</Badge>
        ),
    },
    {
      key: 'actions',
      header: 'Thao tác',
      align: 'right',
      className: 'whitespace-nowrap',
      render: (u) => (
        <span className="staff-row-actions justify-end">
          <Button
            variant="link"
            size="sm"
            className="staff-row-action text-primary"
            onClick={() => openEdit(u)}
          >
            Sửa
          </Button>
          {u._id !== me?._id && (
            <Button
              variant="link"
              size="sm"
              className="staff-row-action text-destructive"
              onClick={() => handleDelete(u._id)}
            >
              Xoá
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Quản lý người dùng"
        description="Quản lý tài khoản và phân quyền người dùng trong hệ thống."
        action={
          <Button variant="gradient" onClick={openCreate}>
            <Plus />
            Thêm người dùng
          </Button>
        }
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <select
          aria-label="Lọc theo vai trò"
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={roleFilter}
          onChange={(e) => updateFilter('role', e.target.value)}
        >
          <option value="">Tất cả vai trò</option>
          {ROLE_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Lọc theo trạng thái"
          className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          value={statusFilter}
          onChange={(e) => updateFilter('status', e.target.value)}
        >
          <option value="">Tất cả trạng thái</option>
          {STATUS_FILTERS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {(roleFilter || statusFilter) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setParams(new URLSearchParams(), { replace: true })}
          >
            Xoá bộ lọc
          </Button>
        )}
        <span className="text-sm text-muted-foreground" role="status">
          {filteredUsers.length} / {users.length} tài khoản
        </span>
      </div>

      <div className="min-w-0">
        <DataTable<User>
          data={filteredUsers}
          keyExtractor={(u) => u._id}
          columns={columns}
          emptyTitle={users.length ? 'Không có tài khoản phù hợp bộ lọc' : undefined}
        />
      </div>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? 'Sửa người dùng' : 'Thêm người dùng'}
        size="sm"
      >
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <FormField label="Tên đăng nhập" required htmlFor="username">
            <Input id="username" autoComplete="off" {...register('username', { required: true })} />
          </FormField>
          <FormField label="Họ tên" htmlFor="name">
            <Input id="name" {...register('name')} />
          </FormField>
          <FormField
            label={editing ? 'Mật khẩu mới (để trống = không đổi)' : 'Mật khẩu'}
            required={!editing}
            htmlFor="password"
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="Ít nhất 8 ký tự"
              {...register('password', { required: !editing })}
            />
          </FormField>
          <div className="space-y-1.5">
            <Label>Vai trò</Label>
            <div className="rounded-lg border p-2 space-y-1">
              {([1, 3, 6, 7] as UserRole[]).map((r) => {
                const label = ROLE_LABELS[r];
                return (
                  <label
                    key={r}
                    className="flex items-center gap-2 cursor-pointer hover:bg-muted px-1 py-1 rounded"
                  >
                    <input
                      type="radio"
                      name="account-role"
                      value={r}
                      checked={selectedRoles.includes(r)}
                      onChange={() => toggleRole(r)}
                    />
                    <Badge variant="secondary">{label}</Badge>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              {...register('isActive')}
              type="checkbox"
              id="isActive"
              className="h-4 w-4 rounded border-input text-primary focus:ring-2 focus:ring-ring"
            />
            <Label htmlFor="isActive">Đang hoạt động</Label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Huỷ
            </Button>
            <Button
              type="submit"
              variant="gradient"
              disabled={isSubmitting || selectedRoles.length === 0}
            >
              Lưu
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!confirmId}
        onOpenChange={(o) => !o && setConfirmId(null)}
        title="Xác nhận xoá"
        message="Bạn có chắc muốn xoá tài khoản này?"
        onConfirm={doDelete}
      />
    </div>
  );
};

export function LegacyUsersRedirect() {
  const location = useLocation();
  return (
    <Navigate
      to={{ pathname: '/customers/users', search: location.search, hash: location.hash }}
      state={location.state}
      replace
    />
  );
}

export default UsersPage;
