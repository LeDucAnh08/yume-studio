import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'react-toastify';
import { KeyRound, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { customerEmailVerificationEnabled } from '../config/features';
import { authService } from '../services/authService';
import { ROLE_LABELS } from '../types';
import { Button, FormField, Input, PageHeader, Spinner } from '@/components/ui';
import { useCustomerAppearance } from '@/components/customer/CustomerAppearance';
import { CustomerButton } from '@/components/customer/CustomerButton';
import { CustomerFormField, CustomerInput } from '@/components/customer/CustomerFields';
import { CustomerStatusBadge } from '@/components/customer/CustomerStatusBadge';
import { CustomerSurface } from '@/components/customer/CustomerSurface';
import '../styles/customer-forms.css';
import { emailService, emailError } from '@/services/emailService';
import { validateEmail, validatePassword, validateText } from '@/utils/customerValidation';

function ProfileField({
  label,
  htmlFor,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  children: React.ReactNode;
}) {
  const isCustomer = useCustomerAppearance();
  if (isCustomer) {
    return (
      <CustomerFormField label={label} htmlFor={htmlFor} error={error}>
        {children}
      </CustomerFormField>
    );
  }
  return (
    <FormField label={label} htmlFor={htmlFor}>
      {children}
      {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
    </FormField>
  );
}

// ── Profile form ─────────────────────────────────────────────────────────────

interface ProfileFormValues {
  name: string;
  email: string;
}

function ProfileSection() {
  const isCustomer = useCustomerAppearance();
  const ProfileInput = isCustomer ? CustomerInput : Input;
  const ProfileButton = isCustomer ? CustomerButton : Button;
  const { user, updateUser } = useAuth();
  const canEditEmail = !!user?.roles.includes(6) && customerEmailVerificationEnabled;
  const [notice, setNotice] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    trigger,
    watch,
    formState: { isSubmitting, errors },
  } = useForm<ProfileFormValues>({
    defaultValues: { name: user?.name ?? '', email: user?.email ?? '' },
  });
  const email = watch('email').trim().toLowerCase();
  const verified = !!user?.emailVerifiedAt && email === user.email;

  // Saving the profile only updates the display name; the verification email
  // is sent explicitly through the "Xác minh email" button below the field.
  const onSubmit = async (data: ProfileFormValues) => {
    setNotice('');
    try {
      const updated = await authService.updateProfile({ name: data.name });
      updateUser({ name: updated.name });
      toast.success('Cập nhật thông tin thành công');
    } catch {
      toast.error('Có lỗi xảy ra, vui lòng thử lại');
    }
  };

  const sendVerification = async () => {
    setNotice('');
    if (!email) {
      setError('email', { message: 'Vui lòng nhập email.' });
      return;
    }
    if (!(await trigger('email'))) return;
    setSendingEmail(true);
    try {
      const result = await emailService.request(email);
      updateUser({ email: result.email, emailVerifiedAt: result.emailVerifiedAt });
      setNotice('Đã ghi nhận yêu cầu xác minh email. Đường dẫn xác minh có hiệu lực trong 1 giờ.');
    } catch (error) {
      setError('email', { message: emailError(error) });
    } finally {
      setSendingEmail(false);
    }
  };

  return (
    <form
      noValidate
      data-validated-by="react-hook-form"
      onSubmit={handleSubmit(onSubmit)}
      className={isCustomer ? 'customer-form-stack' : 'space-y-4'}
    >
      <ProfileField label="Tên đăng nhập" htmlFor="username">
        <ProfileInput id="username" value={user?.username ?? ''} disabled />
      </ProfileField>
      <ProfileField label="Họ tên hiển thị" htmlFor="name" error={errors.name?.message}>
        <ProfileInput
          id="name"
          required
          maxLength={100}
          placeholder="Nhập tên hiển thị"
          {...register('name', { validate: (value) => validateText(value, 'Họ tên', 100) || true })}
        />
      </ProfileField>
      {canEditEmail && (
        <ProfileField label="Email" htmlFor="email" error={errors.email?.message}>
          <ProfileInput
            id="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            placeholder="Nhập email"
            {...register('email', {
              required: user?.email ? 'Vui lòng nhập email.' : false,
              validate: (value) => validateEmail(value, !!user?.email) || true,
              setValueAs: (value: string) => value.trim().toLowerCase(),
              onChange: () => setNotice(''),
            })}
          />
          {user?.email && (
            <p className="text-sm text-muted-foreground">
              {verified ? 'Email đã được xác minh.' : 'Email chưa được xác minh.'}
            </p>
          )}
          {!verified && (
            <ProfileButton
              type="button"
              variant="secondary"
              disabled={sendingEmail || isSubmitting}
              onClick={() => void sendVerification()}
            >
              {sendingEmail ? <Spinner className={isCustomer ? 'h-4 w-4' : 'mr-2 h-4 w-4'} /> : null}
              Xác minh email
            </ProfileButton>
          )}
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
        </ProfileField>
      )}
      <div>
        <p
          className={isCustomer ? 'customer-field__label' : 'text-sm font-medium mb-1.5'}
          style={isCustomer ? undefined : { color: 'var(--text-secondary)' }}
        >
          Vai trò
        </p>
        <div className={isCustomer ? 'customer-profile-roles' : 'flex flex-wrap gap-2'}>
          {user?.roles?.map((r) =>
            isCustomer ? (
              <CustomerStatusBadge key={r}>{ROLE_LABELS[r]}</CustomerStatusBadge>
            ) : (
              <span
                key={r}
                className="text-xs px-2.5 py-1 rounded-lg font-medium"
                style={{ background: 'var(--user-role-bg)', color: 'var(--user-role-text)' }}
              >
                {ROLE_LABELS[r]}
              </span>
            ),
          )}
        </div>
      </div>
      <ProfileButton type="submit" disabled={isSubmitting}>
        {isSubmitting ? <Spinner className={isCustomer ? 'h-4 w-4' : 'mr-2 h-4 w-4'} /> : null}
        Lưu thay đổi
      </ProfileButton>
    </form>
  );
}

// ── Change password form ──────────────────────────────────────────────────────

interface PasswordFormValues {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

function PasswordSection() {
  const isCustomer = useCustomerAppearance();
  const ProfileInput = isCustomer ? CustomerInput : Input;
  const ProfileButton = isCustomer ? CustomerButton : Button;
  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { isSubmitting, errors },
  } = useForm<PasswordFormValues>();

  const newPassword = watch('newPassword');

  const onSubmit = async (data: PasswordFormValues) => {
    try {
      await authService.changePassword(data.currentPassword, data.newPassword);
      toast.success('Đổi mật khẩu thành công');
      reset();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
        'Có lỗi xảy ra';
      toast.error(msg);
    }
  };

  return (
    <form
      noValidate
      data-validated-by="react-hook-form"
      onSubmit={handleSubmit(onSubmit)}
      className={isCustomer ? 'customer-form-stack' : 'space-y-4'}
    >
      <ProfileField
        label="Mật khẩu hiện tại"
        htmlFor="currentPassword"
        error={errors.currentPassword?.message}
      >
        <ProfileInput
          id="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          {...register('currentPassword', { required: 'Vui lòng nhập mật khẩu hiện tại' })}
        />
      </ProfileField>
      <ProfileField label="Mật khẩu mới" htmlFor="newPassword" error={errors.newPassword?.message}>
        <ProfileInput
          id="newPassword"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          {...register('newPassword', {
            required: 'Vui lòng nhập mật khẩu mới',
            minLength: { value: 8, message: 'Mật khẩu phải có ít nhất 8 ký tự' },
            validate: (value) => validatePassword(value) || true,
          })}
        />
      </ProfileField>
      <ProfileField
        label="Xác nhận mật khẩu mới"
        htmlFor="confirmPassword"
        error={errors.confirmPassword?.message}
      >
        <ProfileInput
          id="confirmPassword"
          {...(isCustomer
            ? {
                validation: (value: string) =>
                  value === newPassword ? undefined : 'Mật khẩu không khớp',
              }
            : {})}
          type="password"
          autoComplete="new-password"
          required
          {...register('confirmPassword', {
            required: 'Vui lòng xác nhận mật khẩu',
            validate: (v) => v === newPassword || 'Mật khẩu không khớp',
          })}
        />
      </ProfileField>
      <ProfileButton type="submit" disabled={isSubmitting}>
        {isSubmitting ? <Spinner className={isCustomer ? 'h-4 w-4' : 'mr-2 h-4 w-4'} /> : null}
        Đổi mật khẩu
      </ProfileButton>
    </form>
  );
}

// ── Card wrapper ──────────────────────────────────────────────────────────────

function SectionCard({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  children: React.ReactNode;
}) {
  const isCustomer = useCustomerAppearance();
  if (isCustomer) {
    return (
      <CustomerSurface className="customer-profile-section">
        <div className="customer-profile-section__header">
          <Icon className="customer-profile-section__icon" />
          <h2 className="customer-section-title">{title}</h2>
        </div>
        {children}
      </CustomerSurface>
    );
  }
  return (
    <div
      className="rounded-2xl p-6"
      style={{
        background: 'var(--card-bg)',
        border: '1px solid var(--card-border)',
        boxShadow: 'var(--card-shadow)',
      }}
    >
      <div className="flex items-center gap-2 mb-5">
        <Icon className="w-4 h-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
      </div>
      {children}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

const ProfilePage = () => {
  const isCustomer = useCustomerAppearance();
  const { user } = useAuth();

  return (
    <div className={isCustomer ? 'customer-profile customer-form-stack' : 'space-y-6'}>
      {isCustomer ? (
        <header className="customer-form-header">
          <p className="customer-caption">{user?.username}</p>
          <h1 className="customer-page-title">Hồ sơ cá nhân</h1>
        </header>
      ) : (
        <PageHeader title="Hồ sơ cá nhân" kicker={`${user?.username}`} />
      )}
      <div
        className={
          isCustomer ? 'customer-profile-grid' : 'grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl'
        }
      >
        <SectionCard icon={UserIcon} title="Thông tin cá nhân">
          <ProfileSection />
        </SectionCard>

        <SectionCard icon={KeyRound} title="Đổi mật khẩu">
          <PasswordSection />
        </SectionCard>
      </div>
    </div>
  );
};

export default ProfilePage;
