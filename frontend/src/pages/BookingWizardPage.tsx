import {
  getSalePreparation,
  savePreparedProposal,
  stopSalePreparation,
} from '../services/saleProposalService';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckSquare,
  Download,
  LoaderCircle,
  Square,
  Upload,
} from 'lucide-react';
import Logo from '@/components/atoms/Logo';
import { CustomerButton as Button } from '@/components/customer/CustomerButton';
import {
  CustomerFormField,
  CustomerInput as Input,
  CustomerTextarea as Textarea,
} from '@/components/customer/CustomerFields';
import { CustomerSurface } from '@/components/customer/CustomerSurface';
import { CustomerPrice } from '@/components/customer/CustomerPrice';
import { CustomerPackageCard } from '@/components/customer/CustomerPackageCard';
import { CustomerImage } from '@/components/customer/CustomerImage';
import { portfolioImages } from '@/assets/images/portfolio-images';
import '../styles/customer-portfolio.css';
import '../styles/customer-booking-wizard.css';
import { bookingService } from '../services/bookingService';
import { packageService } from '../services/packageService';
import {
  clearBookingDraft,
  createIdempotencyKey,
  createBookingDraft,
  createStudentDraft,
  hasStudentDetails,
  readBookingDraft,
  writeBookingDraft,
  type BookingDraft,
  type BookingStudentDraft,
} from '../services/bookingDraft';
import { validateText, validateCustomerContainer } from '@/utils/customerValidation';
import { useAuth } from '../context/AuthContext';
import { safeBookingReturnTo } from '../utils/returnTo';
import type { Package } from '../types';
import AdminYearbookOrderForm from '../components/AdminYearbookOrderForm';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input as StaffInput,
} from '../components/ui';

const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const parseVietnamDateTime = (value: string) => new Date(`${value}:00+07:00`).getTime();
const date = (value: string) => {
  const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)
    ? parseVietnamDateTime(value)
    : new Date(value).getTime();
  return value && Number.isFinite(timestamp)
    ? new Date(timestamp).toLocaleString('vi-VN', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: VN_TIME_ZONE,
      })
    : 'Chưa chọn';
};
const vietnamDateTimeInput = (value: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
};
const durationLabel: Record<NonNullable<Package['duration']>, string> = {
  full_day: 'Trọn ngày',
  half_day: 'Nửa ngày',
  two_thirds_day: '2/3 ngày',
};
const durationHours: Record<NonNullable<Package['duration']>, number> = {
  full_day: 12,
  half_day: 6,
  two_thirds_day: 8,
};
const DEFAULT_SHOOT_START = '07:00';
const editingLabel: Record<NonNullable<Package['editingScope']>, string> = {
  full: 'Chỉnh sửa toàn bộ ảnh',
  partial: 'Chỉnh sửa một phần ảnh',
};
const sourceLabels: Record<string, string> = {
  portfolio: 'Trang giới thiệu',
  services: 'Dịch vụ',
  pricing: 'Bảng giá',
  concepts: 'Concept',
  costumes: 'Danh mục trang phục',
};
const errorText = (error: unknown) =>
  (error as { response?: { data?: { message?: string } } }).response?.data?.message ||
  'Chưa gửi được yêu cầu. Thông tin của bạn vẫn được lưu, hãy thử lại.';
const MAX_REQUEST_DURATION = 7 * 24 * 60 * 60 * 1000;
const MIN_YEARBOOK_MEMBERS = 20;

type WizardErrors = Partial<
  Record<
    | 'packageId'
    | 'className'
    | 'school'
    | 'contactName'
    | 'phone'
    | 'members'
    | `student-${number}-${keyof BookingStudentDraft}`
    | 'startAt'
    | 'endAt'
    | 'location'
    | 'note',
    string
  >
>;

function getInitialDraft(
  userId: string | null,
  name: string | undefined,
  context: Pick<BookingDraft, 'packageId' | 'source' | 'concept' | 'itemId' | 'itemName'>,
  canResume: boolean,
  incoming?: BookingDraft,
) {
  const stored = readBookingDraft();
  const saved =
    incoming?.ownerId === userId
      ? stored?.ownerId === userId &&
        stored.restorationId &&
        stored.restorationId === incoming.restorationId
        ? stored
        : incoming
      : stored;
  if (canResume && saved && (!saved.ownerId || saved.ownerId === userId)) {
    return {
      ...saved,
      ownerId: saved.ownerId || userId,
      contactName: saved.contactName || name || '',
      packageId: context.packageId || saved.packageId,
      source: context.source || saved.source,
      concept: context.concept || saved.concept,
      itemId: context.itemId || saved.itemId,
      itemName: context.itemName || saved.itemName,
    };
  }
  const draft = createBookingDraft(userId);
  draft.contactName = name || '';
  Object.assign(draft, context);
  return draft;
}

function validateStepOne(draft: BookingDraft, packages: Package[]): WizardErrors {
  return packages.some((item) => item._id === draft.packageId)
    ? {}
    : { packageId: 'Vui lòng chọn một gói dịch vụ còn khả dụng.' };
}

function validatePhone(value: string): string | undefined {
  const phone = value.trim();
  if (!phone) return 'Vui lòng nhập số điện thoại.';
  if (phone.length > 25 || !/^(?:0|\+84)[1-9]\d{8}$/.test(phone.replace(/[ ().-]/g, ''))) {
    return 'Nhập số điện thoại gồm 10 chữ số bắt đầu bằng 0 hoặc dạng +84 (ví dụ: 0901234567).';
  }
}

function validateStepTwo(
  draft: BookingDraft,
  automaticEnd = false,
  enforceMinMembers = true,
): WizardErrors {
  const errors: WizardErrors = {};
  if (!draft.className.trim()) errors.className = 'Nhập tên lớp hoặc nhóm.';
  else if (draft.className.length > 120) errors.className = 'Tên lớp / nhóm tối đa 120 ký tự.';
  if (draft.school.length > 160) errors.school = 'Tên trường tối đa 160 ký tự.';
  if (!draft.contactName.trim()) errors.contactName = 'Nhập tên người liên hệ.';
  else if (draft.contactName.length > 100)
    errors.contactName = 'Họ tên người liên hệ tối đa 100 ký tự.';
  const phoneError = validatePhone(draft.phone);
  if (phoneError) errors.phone = phoneError;
  const members = Number(draft.members);
  if (!/^\d+$/.test(draft.members.trim()) || members < 1 || members > 1000) {
    errors.members = 'Nhập số thành viên là số nguyên từ 1 đến 1.000.';
  } else if (enforceMinMembers && members < MIN_YEARBOOK_MEMBERS) {
    errors.members = `Dịch vụ chụp kỷ yếu chỉ nhận lớp có từ ${MIN_YEARBOOK_MEMBERS} thành viên trở lên.`;
  } else if (draft.students.slice(members).some(hasStudentDetails)) {
    errors.members =
      'Các hàng ngoài số lượng mới vẫn có thông tin. Tăng lại số thành viên để kiểm tra và xóa nội dung các hàng đó trước khi giảm.';
  }
  const start = parseVietnamDateTime(draft.startAt);
  const end = parseVietnamDateTime(draft.endAt);
  if (!draft.startAt || !Number.isFinite(start) || start <= Date.now()) {
    errors.startAt = automaticEnd
      ? 'Chọn ngày chụp có giờ bắt đầu 07:00 trong tương lai.'
      : 'Chọn thời gian bắt đầu trong tương lai.';
  }
  if (!draft.endAt || !Number.isFinite(end) || end <= start) {
    errors.endAt = 'Thời gian kết thúc phải sau lúc bắt đầu.';
  } else if (end - start > MAX_REQUEST_DURATION) {
    errors.endAt = 'Khoảng thời gian yêu cầu không được dài quá 7 ngày.';
  } else if (draft.startAt.slice(0, 10) !== draft.endAt.slice(0, 10)) {
    errors.endAt = 'Buổi chụp theo gói cần bắt đầu và kết thúc trong cùng ngày.';
  }
  const locationError = validateText(draft.location, 'Địa điểm mong muốn', 300);
  if (locationError) errors.location = locationError;
  if (draft.note.length > 2000) errors.note = 'Ghi chú tối đa 2.000 ký tự.';
  return errors;
}

const studentColumns: {
  key: keyof BookingStudentDraft;
  label: string;
  maxLength?: number;
  max?: number;
}[] = [
  { key: 'name', label: 'Họ tên', maxLength: 100 },
  { key: 'phone', label: 'Số điện thoại', maxLength: 25 },
  { key: 'height', label: 'Chiều cao (cm)', max: 250 },
  { key: 'weight', label: 'Cân nặng (kg)', max: 500 },
  { key: 'pantsSize', label: 'Size quần', maxLength: 20 },
  { key: 'shirtSize', label: 'Size áo', maxLength: 20 },
];

function validateStudents(draft: BookingDraft): WizardErrors {
  const errors: WizardErrors = {};
  draft.students.slice(0, Number(draft.members)).forEach((student, index) => {
    if (!hasStudentDetails(student)) return;
    for (const { key, label, maxLength, max } of studentColumns) {
      const value = student[key].trim();
      let error: string | undefined;
      if (key === 'name' && !value) error = 'Nhập họ tên cho hàng đã có thông tin.';
      else if (maxLength && value.length > maxLength) error = `${label} tối đa ${maxLength} ký tự.`;
      else if (key === 'phone' && value) error = validatePhone(value);
      else if (
        max &&
        value &&
        (!Number.isFinite(Number(value)) || Number(value) < 1 || Number(value) > max)
      )
        error = `${label} phải từ 1 đến ${max}.`;
      if (error) errors[`student-${index}-${key}`] = error;
    }
  });
  return errors;
}

function StudentTable({
  students,
  errors = {},
  onChange,
  disabled,
  staff = false,
}: {
  students: (BookingStudentDraft & { rowNumber?: number })[];
  errors?: WizardErrors;
  onChange?: (index: number, key: keyof BookingStudentDraft, value: string) => void;
  disabled?: boolean;
  staff?: boolean;
}) {
  const StudentInput = staff ? StaffInput : Input;
  return (
    <div
      className={staff ? 'overflow-x-auto' : 'customer-wizard__student-scroll'}
      role="region"
      aria-label="Bảng thông tin học sinh"
      tabIndex={0}
    >
      <table
        className={
          staff
            ? 'w-full min-w-[950px] text-left text-sm [&_th]:p-2 [&_td]:p-2 [&_tr]:border-b'
            : 'customer-wizard__student-table'
        }
      >
        <caption className="sr-only">
          Thông tin {students.length} học sinh, theo thứ tự từng hàng
        </caption>
        <thead>
          <tr>
            <th scope="col" className="customer-wizard__student-number">
              STT
            </th>
            {studentColumns.map(({ key, label }) => (
              <th key={key} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {students.map((student, index) => (
            <tr key={index} aria-label={`Học sinh ${student.rowNumber ?? index + 1}`}>
              <th scope="row" className="customer-wizard__student-number">
                {student.rowNumber ?? index + 1}
              </th>
              {studentColumns.map(({ key, label, maxLength, max }) => {
                const id = `student-${index}-${key}` as const;
                const error = errors[id];
                return (
                  <td key={key}>
                    {onChange ? (
                      <>
                        <StudentInput
                          id={id}
                          disabled={disabled}
                          aria-label={`${label} học sinh ${index + 1}`}
                          type={max ? 'number' : key === 'phone' ? 'tel' : 'text'}
                          min={max ? 1 : undefined}
                          max={max}
                          step={max ? 'any' : undefined}
                          maxLength={maxLength}
                          value={student[key]}
                          aria-invalid={!!error}
                          aria-describedby={error ? `${id}-error` : undefined}
                          placeholder={
                            key === 'pantsSize'
                              ? 'VD: 28, M'
                              : key === 'shirtSize'
                                ? 'VD: M, L'
                                : undefined
                          }
                          onChange={(event) => onChange(index, key, event.target.value)}
                        />
                        {error && (
                          <p
                            id={`${id}-error`}
                            role="alert"
                            className={
                              staff ? 'text-xs text-destructive' : 'customer-wizard__error'
                            }
                          >
                            {error}
                          </p>
                        )}
                      </>
                    ) : (
                      student[key] || '—'
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Field({
  label,
  id,
  error,
  children,
}: {
  label: string;
  id: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <CustomerFormField label={label} htmlFor={id} error={error}>
      {children}
    </CustomerFormField>
  );
}

export default function BookingWizardPage({ staff = false }: { staff?: boolean }) {
  const { user } = useAuth();
  const preparation = getSalePreparation();
  const wizardContainer = useRef<HTMLDivElement>(null);
  const studentFileInput = useRef<HTMLInputElement>(null);
  const [excelBusy, setExcelBusy] = useState(false);
  const [excelError, setExcelError] = useState('');
  const [excelStatus, setExcelStatus] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [draft, setDraft] = useState(() =>
    getInitialDraft(
      user && (user.roles.includes(6) || getSalePreparation()) ? user._id : null,
      staff ? preparation?.clientName : user?.name,
      {
        packageId: params.get('package')?.slice(0, 100) || '',
        source: params.get('source')?.slice(0, 40) || '',
        concept: params.get('concept')?.slice(0, 100) || '',
        itemId: params.get('item')?.slice(0, 100) || '',
        itemName: params.get('itemName')?.slice(0, 150) || '',
      },
      !user || user.roles.includes(6) || !!getSalePreparation(),
      location.state?.bookingDraft as BookingDraft | undefined,
    ),
  );
  const [packages, setPackages] = useState<Package[]>([]);
  const [loadingPackages, setLoadingPackages] = useState(true);
  const [packageError, setPackageError] = useState('');
  const [errors, setErrors] = useState<WizardErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [minMembersModalOpen, setMinMembersModalOpen] = useState(false);
  const submittedRef = useRef(false);
  const [minimumTime] = useState(() => vietnamDateTimeInput(new Date(Date.now() + 5 * 60_000)));
  const minimumShootDay =
    minimumTime.slice(11) < DEFAULT_SHOOT_START
      ? minimumTime.slice(0, 10)
      : vietnamDateTimeInput(
          new Date(parseVietnamDateTime(minimumTime) + 24 * 60 * 60 * 1000),
        ).slice(0, 10);

  const loadPackages = useCallback(() => {
    setLoadingPackages(true);
    setPackageError('');
    packageService
      .listPublic()
      .then((items) => setPackages(items))
      .catch((error: unknown) => setPackageError(errorText(error)))
      .finally(() => setLoadingPackages(false));
  }, []);

  useEffect(() => loadPackages(), [loadPackages]);
  useEffect(() => {
    if (!submittedRef.current) writeBookingDraft(draft);
  }, [draft]);

  const selectedPackage = packages.find((item) => item._id === draft.packageId);
  const shootingHours = selectedPackage?.duration
    ? durationHours[selectedPackage.duration]
    : undefined;
  useEffect(() => {
    if (!shootingHours) return;
    const startAt = draft.startAt ? `${draft.startAt.slice(0, 10)}T${DEFAULT_SHOOT_START}` : '';
    const start = parseVietnamDateTime(startAt);
    const endAt = Number.isFinite(start)
      ? vietnamDateTimeInput(new Date(start + shootingHours * 60 * 60 * 1000))
      : '';
    setDraft((current) =>
      current.startAt === startAt && current.endAt === endAt
        ? current
        : { ...current, startAt, endAt },
    );
  }, [draft.startAt, shootingHours]);

  const packageConsentKey = selectedPackage
    ? JSON.stringify([
        selectedPackage._id,
        selectedPackage.pricePerMember,
        selectedPackage.depositPercent ?? 30,
        selectedPackage.depositHoldHours ?? 24,
        selectedPackage.detailsVersion ?? 0,
        selectedPackage.updatedAt,
        draft.members,
        draft.startAt,
        draft.endAt,
        draft.location,
      ])
    : '';
  const packageAccepted = !!packageConsentKey && draft.packageConsentKey === packageConsentKey;
  const comparisonPackages = useMemo(
    () =>
      draft.comparedPackageIds
        .map((id) => packages.find((item) => item._id === id))
        .filter((item): item is Package => !!item),
    [draft.comparedPackageIds, packages],
  );
  const bookingContext = [
    draft.source ? `Nguồn: ${sourceLabels[draft.source] || 'Website Yume Studio'}` : '',
    draft.concept ? `Concept tham khảo: ${draft.concept}` : '',
    draft.itemId
      ? `Trang phục/phụ kiện tham khảo: ${draft.itemName || draft.itemId} (mã ${draft.itemId})`
      : '',
  ].filter(Boolean);
  const isClient = !!user?.roles.includes(6) || !!getSalePreparation();
  const accountPath = user ? '/account/orders?tab=bookings' : '/login';
  const returnTo = safeBookingReturnTo(`${location.pathname}${location.search}${location.hash}`);

  const updateDraft = (patch: Partial<BookingDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };
  const updateStartAt = (value: string) => {
    updateDraft({ startAt: shootingHours && value ? `${value}T${DEFAULT_SHOOT_START}` : value });
    setErrors((current) => ({ ...current, startAt: undefined, endAt: undefined }));
  };
  const importStudents = async (file: File) => {
    setExcelBusy(true);
    setExcelError('');
    setExcelStatus('Đang đọc file Excel…');
    try {
      const { readStudentExcel } = await import('../utils/studentExcel').catch(() => {
        throw new Error('Chưa tải được công cụ nhập Excel. Vui lòng tải lại trang và thử lại.');
      });
      const imported = await readStudentExcel(file);
      const students = Array.from(
        { length: Number(draft.members) },
        (_, index) => draft.students[index] ?? createStudentDraft(),
      );
      const emptyRows = students.flatMap((student, index) =>
        Object.values(student).every((value) => !value.trim()) ? [index] : [],
      );
      if (imported.length > emptyRows.length) {
        throw new Error(
          `File có ${imported.length} học sinh nhưng bảng chỉ còn ${emptyRows.length} hàng trống. Giảm số dòng trong file hoặc quay lại tăng số thành viên dự kiến.`,
        );
      }
      imported.forEach((student, index) => {
        students[emptyRows[index]] = student;
      });
      const nextDraft = {
        ...draft,
        students: [...students, ...draft.students.slice(students.length)],
      };
      setDraft(nextDraft);
      const validation = validateStudents(nextDraft);
      setErrors(validation);
      setExcelStatus(
        `Đã nhập ${imported.length} học sinh vào các hàng trống.${Object.keys(validation).length ? ' Vui lòng sửa các ô được báo lỗi trong bảng.' : ' Bạn có thể chỉnh sửa trước khi tiếp tục.'}`,
      );
    } catch (error) {
      setExcelStatus('');
      setExcelError(
        error instanceof Error ? error.message : 'Chưa nhập được file Excel. Vui lòng thử lại.',
      );
    } finally {
      setExcelBusy(false);
    }
  };
  const downloadStudentTemplate = async () => {
    setExcelBusy(true);
    setExcelError('');
    try {
      const { createStudentExcelTemplate } = await import('../utils/studentExcel');
      const buffer = await createStudentExcelTemplate();
      const url = URL.createObjectURL(
        new Blob([buffer], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      const link = document.createElement('a');
      link.href = url;
      link.download = 'mau-danh-sach-hoc-sinh.xlsx';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setExcelError('Chưa tải được file mẫu. Vui lòng thử lại.');
    } finally {
      setExcelBusy(false);
    }
  };
  const buildPayload = () => {
    const context = [
      ...bookingContext,
      selectedPackage ? `Gói dịch vụ: ${selectedPackage.name}` : '',
    ].filter(Boolean);
    const payload = {
      packageId: draft.packageId,
      ...(selectedPackage
        ? {
            packageAgreement: {
              accepted: packageAccepted,
              pricePerMember: selectedPackage.pricePerMember,
              depositPercent: selectedPackage.depositPercent ?? 30,
              holdHours: selectedPackage.depositHoldHours ?? 24,
              detailsVersion: selectedPackage.detailsVersion ?? 0,
              updatedAt: selectedPackage.updatedAt,
            },
          }
        : {}),
      contactName: draft.contactName.trim(),
      phone: draft.phone.trim(),
      members: Number(draft.members),
      students: draft.students
        .slice(0, Number(draft.members))
        .filter(hasStudentDetails)
        .map((student) => ({
          name: student.name.trim(),
          phone: student.phone.trim(),
          ...(student.height.trim() ? { height: Number(student.height) } : {}),
          ...(student.weight.trim() ? { weight: Number(student.weight) } : {}),
          pantsSize: student.pantsSize.trim(),
          shirtSize: student.shirtSize.trim(),
          notes: student.notes.trim(),
        })),
      startAt: new Date(parseVietnamDateTime(draft.startAt)).toISOString(),
      endAt: new Date(parseVietnamDateTime(draft.endAt)).toISOString(),
      location: draft.location.trim(),
      className: draft.className.trim(),
      school: draft.school.trim(),
      note: [...context, draft.note.trim()].filter(Boolean).join('\n\n').slice(0, 2000),
    };
    return payload;
  };
  const goToStep = (step: BookingDraft['step']) => {
    setErrors({});
    setSubmitError('');
    updateDraft({ step });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const continueFrom = (step: 1 | 2 | 3) => {
    const nextErrors =
      step === 1
        ? validateStepOne(draft, packages)
        : step === 2
          ? validateStepTwo(draft, !!shootingHours, !staff)
          : validateStudents(draft);
    setErrors(nextErrors);
    const nativeValid = validateCustomerContainer(wizardContainer.current);
    if (
      step === 2 &&
      !staff &&
      /^\d+$/.test(draft.members.trim()) &&
      Number(draft.members) >= 1 &&
      Number(draft.members) < MIN_YEARBOOK_MEMBERS
    ) {
      setMinMembersModalOpen(true);
      return;
    }
    if (Object.keys(nextErrors).length || !nativeValid) {
      document.getElementById(Object.keys(nextErrors)[0])?.focus();
      return;
    }
    if (step === 2) {
      updateDraft({
        students: Array.from(
          { length: Number(draft.members) },
          (_, index) => draft.students[index] ?? createStudentDraft(),
        ),
      });
    }
    goToStep((step + 1) as BookingDraft['step']);
  };

  const toggleComparison = (id: string) => {
    const exists = draft.comparedPackageIds.includes(id);
    if (!exists && draft.comparedPackageIds.length >= 3) {
      setErrors({ packageId: 'Bạn có thể so sánh tối đa 3 gói cùng lúc.' });
      return;
    }
    setErrors({});
    updateDraft({
      comparedPackageIds: exists
        ? draft.comparedPackageIds.filter((item) => item !== id)
        : [...draft.comparedPackageIds, id],
    });
  };

  const submit = async () => {
    if (loadingPackages || submitting || (staff && excelBusy)) return;
    const validation = {
      ...validateStepOne(draft, packages),
      ...validateStepTwo(draft, !!shootingHours, !staff),
      ...validateStudents(draft),
    };
    if (Object.keys(validation).length) {
      setErrors(validation);
      const firstStep = validation.packageId
        ? 1
        : Object.keys(validation).some((key) => !key.startsWith('student-'))
          ? 2
          : 3;
      updateDraft({ step: firstStep });
      if (
        !staff &&
        /^\d+$/.test(draft.members.trim()) &&
        Number(draft.members) >= 1 &&
        Number(draft.members) < MIN_YEARBOOK_MEMBERS
      ) {
        setMinMembersModalOpen(true);
      } else {
        window.setTimeout(() => document.getElementById(Object.keys(validation)[0])?.focus(), 0);
      }
      return;
    }
    if (!user) {
      if (returnTo) navigate('/login', { state: { from: returnTo } });
      else navigate('/login');
      return;
    }
    const currentPreparation = getSalePreparation();
    if (
      staff &&
      (currentPreparation?.serviceType !== 'yearbook' || currentPreparation.actorId !== user._id)
    ) {
      setSubmitError('Phiên soạn yêu cầu đã thay đổi. Vui lòng quay lại chọn khách hàng.');
      return;
    }
    if (!isClient) {
      setSubmitError(
        'Yêu cầu chụp kỉ yếu cần tài khoản khách hàng. Hãy đăng xuất rồi đăng nhập tài khoản khách hàng.',
      );
      return;
    }
    if (!selectedPackage || selectedPackage.pricePerMember <= 0) {
      setSubmitError(
        'Gói này cần liên hệ studio để được tư vấn riêng. Vui lòng chọn gói có giá công khai.',
      );
      return;
    }
    if (!packageAccepted) {
      setSubmitError('Vui lòng xác nhận giá gói, tiền cọc và điều kiện trước khi gửi.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    const payload = buildPayload();
    const fingerprint = JSON.stringify(payload);
    const idempotencyKey = draft.submissionFingerprint
      ? draft.submissionFingerprint === fingerprint
        ? draft.idempotencyKey
        : createIdempotencyKey()
      : draft.idempotencyKey;
    const attemptedDraft = {
      ...draft,
      ownerId: user._id,
      idempotencyKey,
      submissionFingerprint: fingerprint,
    };
    setDraft(attemptedDraft);
    writeBookingDraft(attemptedDraft);
    try {
      if (getSalePreparation()) {
        const proposal = await savePreparedProposal('yearbook', payload);
        submittedRef.current = true;
        clearBookingDraft();
        stopSalePreparation();
        navigate(`/sales/order-proposals/${proposal._id}`);
        return;
      }
      const result = await bookingService.create(payload, idempotencyKey);
      submittedRef.current = true;
      clearBookingDraft();
      navigate(`/account/bookings/${result._id}`);
    } catch (error) {
      setSubmitError(errorText(error));
      if ((error as { response?: { status?: number } }).response?.status === 409) {
        updateDraft({ packageConsentKey: undefined });
        loadPackages();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isPublic = location.pathname === '/booking/start';
  const ContentTag = isPublic ? 'main' : 'section';
  const customerContext = [
    draft.concept ? `Concept tham khảo: ${draft.concept}` : '',
    draft.itemId ? `Trang phục/phụ kiện tham khảo: ${draft.itemName || 'Trang phục đã chọn'}` : '',
  ].filter(Boolean);

  if (staff)
    return (
      <div ref={wizardContainer}>
        <AdminYearbookOrderForm
          backTo={
            typeof location.state?.bookingOrdersReturnTo === 'string' &&
            (location.state.bookingOrdersReturnTo === '/workflow-bookings' ||
              location.state.bookingOrdersReturnTo.startsWith('/workflow-bookings?'))
              ? location.state.bookingOrdersReturnTo
              : preparation?.proposalId
                ? `/sales/order-proposals/${preparation.proposalId}`
                : '/workflow-bookings'
          }
          clientName={preparation?.clientName || ''}
          editing={!!preparation?.proposalId}
          draft={draft}
          packages={packages}
          selectedPackage={selectedPackage}
          loadingPackages={loadingPackages}
          packageError={packageError}
          errors={errors}
          submitError={submitError}
          submitting={submitting}
          shootingHours={shootingHours}
          minimumTime={minimumTime}
          minimumShootDay={minimumShootDay}
          packageAccepted={packageAccepted}
          onPackageAccepted={(accepted) =>
            updateDraft({ packageConsentKey: accepted ? packageConsentKey : undefined })
          }
          updateDraft={updateDraft}
          onStartChange={updateStartAt}
          onSubmit={() => void submit()}
          onReloadPackages={loadPackages}
          excelBusy={excelBusy}
          excelError={excelError}
          excelStatus={excelStatus}
          onImportStudents={(file) => void importStudents(file)}
          onDownloadTemplate={() => void downloadStudentTemplate()}
          studentTable={
            <StudentTable
              staff
              disabled={excelBusy}
              students={Array.from(
                { length: Math.min(1000, Math.max(0, Number(draft.members) || 0)) },
                (_, index) => draft.students[index] ?? createStudentDraft(),
              )}
              errors={errors}
              onChange={(index, key, value) => {
                setDraft((current) => {
                  const students = Array.from(
                    { length: Math.max(current.students.length, index + 1) },
                    (_, row) => current.students[row] ?? createStudentDraft(),
                  );
                  students[index] = { ...students[index], [key]: value };
                  return { ...current, students };
                });
                setErrors((current) => ({ ...current, [`student-${index}-${key}`]: undefined }));
              }}
            />
          }
        />
      </div>
    );

  return (
    <div
      ref={wizardContainer}
      className={`customer-wizard${isPublic ? '' : ' customer-wizard--account'}`}
    >
      <aside className="customer-wizard__story" aria-label="Hành trình chụp kỉ yếu">
        <div className="customer-wizard__story-inner">
          <Link to={accountPath} className="customer-wizard__brand" aria-label="Yume Studio">
            <span aria-hidden="true">
              <Logo size={48} appearance="customer" />
            </span>
            <span>Yume Studio</span>
          </Link>
          <CustomerImage
            className="customer-wizard__photo"
            src={portfolioImages.may01381.src}
            alt="Nhóm bạn trong đồng phục cùng lưu lại kỷ niệm thanh xuân"
            width={portfolioImages.may01381.preview.width}
            height={portfolioImages.may01381.preview.height}
            priority
          />
          <header className="customer-wizard__intro">
            <p className="customer-wizard__eyebrow">Yume Studio · Chụp kỷ yếu</p>
            <h1 className="customer-wizard__headline">Bắt đầu kế hoạch buổi chụp</h1>
            <p className="customer-wizard__description">
              Chọn gói, xác nhận giá và gửi thời gian mong muốn. Studio kiểm tra ekip trước khi
              duyệt; ghi nhận đủ cọc trong thời hạn sẽ tự chốt lịch.
            </p>
          </header>
          <ol aria-label="Các bước gửi yêu cầu" className="customer-wizard__steps">
            {['Chọn dịch vụ', 'Lớp & thời gian', 'Thông tin học sinh', 'Kiểm tra yêu cầu'].map(
              (label, index) => {
                const step = (index + 1) as BookingDraft['step'];
                const active = draft.step === step;
                const complete = draft.step > step;
                return (
                  <li
                    key={label}
                    aria-current={active ? 'step' : undefined}
                    className={active ? 'is-active' : complete ? 'is-complete' : undefined}
                  >
                    <span className="customer-wizard__step-number">
                      {complete ? <Check aria-hidden="true" /> : step}
                    </span>
                    <span className="customer-wizard__step-label">{label}</span>
                  </li>
                );
              },
            )}
          </ol>
        </div>
      </aside>
      <ContentTag className="customer-wizard__content" aria-label="Yêu cầu chụp kỉ yếu">
        {customerContext.length > 0 && (
          <CustomerSurface as="div" padding="compact" className="customer-wizard__context">
            <aside aria-labelledby="booking-context-title">
              <h2 id="booking-context-title" className="customer-wizard__title">
                Bạn đang tham khảo
              </h2>
              <ul className="customer-wizard__context-list">
                {customerContext.map((entry) => (
                  <li key={entry}>{entry}</li>
                ))}
              </ul>
              {draft.itemId && (
                <p className="customer-caption">
                  Trang phục hoặc phụ kiện chỉ được ghi nhận để tham khảo; studio sẽ xác nhận tình
                  trạng trước khi chốt.
                </p>
              )}
            </aside>
          </CustomerSurface>
        )}

        {draft.step === 1 && (
          <section aria-labelledby="package-step-title" className="customer-wizard__section">
            <div className="customer-wizard__section-intro">
              <h2 id="package-step-title" className="customer-section-title">
                Chọn gói chụp phù hợp
              </h2>
              <p className="customer-caption">
                Giá gói tính theo từng thành viên. Studio kiểm tra lịch, địa điểm và ekip trước khi
                duyệt yêu cầu.
              </p>
            </div>
            {loadingPackages ? (
              <CustomerSurface padding="compact">
                <p role="status" className="customer-caption">
                  Đang tải các gói dịch vụ…
                </p>
              </CustomerSurface>
            ) : packageError ? (
              <CustomerSurface padding="compact" className="customer-wizard__state">
                <p role="alert" className="customer-wizard__error">
                  {packageError}
                </p>
                <Button type="button" variant="secondary" onClick={loadPackages}>
                  Thử lại
                </Button>
              </CustomerSurface>
            ) : packages.length === 0 ? (
              <CustomerSurface className="customer-wizard__state">
                <h3 className="customer-wizard__title">Studio đang cập nhật các gói dịch vụ</h3>
                <p className="customer-caption">
                  Bạn có thể liên hệ để được tư vấn trước khi gửi yêu cầu.
                </p>
                <Button asChild>
                  <a href="tel:0869318118">Gọi 0869318118</a>
                </Button>
              </CustomerSurface>
            ) : (
              <>
                <div className="customer-wizard__packages">
                  {packages.map((item) => {
                    const selected = draft.packageId === item._id;
                    const compared = draft.comparedPackageIds.includes(item._id);
                    return (
                      <CustomerPackageCard
                        key={item._id}
                        layout="row"
                        name={item.name}
                        featured={item.isPopular}
                        selected={selected}
                        price={<CustomerPrice amount={item.pricePerMember} unit="/ người" />}
                        note={item.description}
                        actions={
                          <>
                            <Button
                              type="button"
                              variant={selected ? 'primary' : 'secondary'}
                              aria-pressed={selected}
                              onClick={() => {
                                updateDraft({ packageId: item._id });
                                setErrors({});
                              }}
                            >
                              {selected && <Check aria-hidden="true" />}
                              {selected ? 'Đang chọn' : 'Chọn gói'}
                            </Button>
                            <Button
                              type="button"
                              variant="text"
                              aria-pressed={compared}
                              onClick={() => toggleComparison(item._id)}
                            >
                              {compared ? (
                                <CheckSquare aria-hidden="true" />
                              ) : (
                                <Square aria-hidden="true" />
                              )}
                              {compared ? 'Bỏ so sánh' : 'So sánh gói'}
                            </Button>
                          </>
                        }
                      >
                        <dl>
                          {item.duration && (
                            <div>
                              <dt>Thời lượng</dt>
                              <dd>{durationLabel[item.duration]}</dd>
                            </div>
                          )}
                          {item.studentsPerCrew != null && (
                            <div>
                              <dt>Quy mô ekip</dt>
                              <dd>{item.studentsPerCrew} học sinh / thợ</dd>
                            </div>
                          )}
                          {item.editingScope && (
                            <div>
                              <dt>Chỉnh sửa</dt>
                              <dd>{editingLabel[item.editingScope]}</dd>
                            </div>
                          )}
                          {item.deliveryDays != null && (
                            <div>
                              <dt>Bàn giao dự kiến</dt>
                              <dd>Trong {item.deliveryDays} ngày</dd>
                            </div>
                          )}
                          <div className="customer-wizard__package-costumes">
                            <dt>Trang phục đã bao gồm</dt>
                            <dd>
                              {item.costumes?.length
                                ? item.costumes.map((costume) => costume.name).join(', ')
                                : 'Studio sẽ tư vấn trang phục đi kèm'}
                            </dd>
                          </div>
                        </dl>
                        <p className="customer-caption customer-wizard__package-note">
                          Đã gồm trong giá gói. Studio tư vấn mẫu và size khi chốt lịch.
                        </p>
                      </CustomerPackageCard>
                    );
                  })}
                </div>
                {comparisonPackages.length > 0 && (
                  <CustomerSurface
                    aria-labelledby="compare-title"
                    className="customer-wizard__comparison"
                  >
                    <div className="customer-wizard__heading-row">
                      <div>
                        <h3 id="compare-title" className="customer-wizard__title">
                          So sánh gói dịch vụ
                        </h3>
                        <p className="customer-caption">Tối đa 3 gói · giá theo từng thành viên</p>
                      </div>
                      <Button
                        type="button"
                        variant="text"
                        onClick={() => {
                          updateDraft({ comparedPackageIds: [] });
                          setErrors({});
                        }}
                      >
                        Xóa lựa chọn
                      </Button>
                    </div>
                    <div className="customer-wizard__comparison-grid">
                      {comparisonPackages.map((item) => (
                        <div key={item._id} className="customer-wizard__comparison-item">
                          <h4 className="customer-wizard__title">{item.name}</h4>
                          <CustomerPrice amount={item.pricePerMember} unit="/ người" />
                          <p className="customer-caption">
                            {item.duration
                              ? durationLabel[item.duration]
                              : 'Thời lượng trao đổi với studio'}
                          </p>
                          <p className="customer-caption">
                            {item.costumes?.length
                              ? `Đã bao gồm trang phục: ${item.costumes.map((c) => c.name).join(', ')}`
                              : 'Đã bao gồm trang phục · Studio sẽ tư vấn chi tiết'}
                          </p>
                          <Button
                            type="button"
                            variant={draft.packageId === item._id ? 'primary' : 'secondary'}
                            aria-pressed={draft.packageId === item._id}
                            onClick={() => updateDraft({ packageId: item._id })}
                          >
                            {draft.packageId === item._id ? 'Gói đang chọn' : 'Chọn gói này'}
                          </Button>
                        </div>
                      ))}
                    </div>
                  </CustomerSurface>
                )}
              </>
            )}
            {errors.packageId && (
              <p role="alert" className="customer-wizard__error">
                {errors.packageId}
              </p>
            )}
            <div className="customer-wizard__selection-bar">
              <div
                className={`customer-wizard__selection-summary${selectedPackage ? ' customer-wizard__selection-summary--chosen' : ''}`}
              >
                {selectedPackage && (
                  <>
                    <p className="customer-wizard__title">Đang chọn: {selectedPackage.name}</p>
                    <CustomerPrice
                      amount={selectedPackage.pricePerMember}
                      unit="/ người · tham khảo"
                    />
                  </>
                )}
                <p className="customer-caption customer-wizard__selection-caption">
                  Gửi yêu cầu miễn phí · Chưa chốt lịch hoặc giá
                </p>
              </div>
              <Button
                type="button"
                disabled={loadingPackages || packages.length === 0}
                onClick={() => continueFrom(1)}
              >
                Tiếp tục <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </section>
        )}

        {draft.step === 2 && (
          <section className="customer-wizard__section" aria-labelledby="details-step-title">
            <div className="customer-wizard__section-intro">
              <h2 id="details-step-title" className="customer-section-title">
                Cho Yume biết về lớp mình
              </h2>
              <p className="customer-caption">
                Thông tin này giúp studio kiểm tra khả năng phục vụ và liên hệ với bạn.
              </p>
            </div>
            {selectedPackage && (
              <div className="customer-wizard__selected-package">
                <div className="customer-wizard__selected-package-overview">
                  <p className="customer-caption">Gói đã chọn</p>
                  <div className="customer-wizard__package-summary">
                    <p className="customer-wizard__title">{selectedPackage.name}</p>
                    <CustomerPrice
                      amount={selectedPackage.pricePerMember}
                      unit="/ người · tham khảo"
                    />
                  </div>
                </div>
                {selectedPackage.duration && (
                  <div>
                    <p className="customer-caption">Thời lượng</p>
                    <p className="customer-caption">
                      {durationLabel[selectedPackage.duration]} · {shootingHours} giờ
                    </p>
                  </div>
                )}
                <div>
                  <p className="customer-caption">Trang phục đã bao gồm</p>
                  <p className="customer-caption">
                    {selectedPackage.costumes?.length
                      ? selectedPackage.costumes.map((item) => item.name).join(', ')
                      : 'Studio sẽ tư vấn trang phục đi kèm'}
                  </p>
                </div>
              </div>
            )}
            <div className="customer-wizard__fields">
              <Field id="className" label="Tên lớp / nhóm" error={errors.className}>
                <Input
                  id="className"
                  required
                  autoComplete="organization"
                  maxLength={120}
                  placeholder="Ví dụ: 12A1"
                  value={draft.className}
                  aria-invalid={!!errors.className}
                  onChange={(event) => updateDraft({ className: event.target.value })}
                />
              </Field>
              <Field id="school" label="Trường" error={errors.school}>
                <Input
                  id="school"
                  autoComplete="organization-title"
                  maxLength={160}
                  placeholder="Tên trường (không bắt buộc)"
                  value={draft.school}
                  onChange={(event) => updateDraft({ school: event.target.value })}
                />
              </Field>
              <Field id="contactName" label="Họ tên người liên hệ" error={errors.contactName}>
                <Input
                  id="contactName"
                  required
                  autoComplete="name"
                  maxLength={100}
                  value={draft.contactName}
                  aria-invalid={!!errors.contactName}
                  onChange={(event) => updateDraft({ contactName: event.target.value })}
                />
              </Field>
              <Field id="phone" label="Số điện thoại" error={errors.phone}>
                <Input
                  id="phone"
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="Ví dụ: 0901234567"
                  maxLength={25}
                  value={draft.phone}
                  aria-invalid={!!errors.phone}
                  onBlur={() =>
                    setErrors((current) => ({ ...current, phone: validatePhone(draft.phone) }))
                  }
                  onChange={(event) => {
                    const phone = event.target.value;
                    updateDraft({ phone });
                    if (errors.phone) {
                      setErrors((current) => ({ ...current, phone: validatePhone(phone) }));
                    }
                  }}
                />
              </Field>
              <Field
                id="members"
                label={`Số thành viên dự kiến (tối thiểu ${MIN_YEARBOOK_MEMBERS} người)`}
                error={errors.members}
              >
                <Input
                  id="members"
                  required
                  type="text"
                  inputMode="numeric"
                  placeholder={`Ví dụ: 40 (tối thiểu ${MIN_YEARBOOK_MEMBERS})`}
                  value={draft.members}
                  aria-invalid={!!errors.members}
                  onChange={(event) => updateDraft({ members: event.target.value })}
                />
              </Field>
              <Field id="location" label="Địa điểm mong muốn" error={errors.location}>
                <Input
                  id="location"
                  required
                  autoComplete="street-address"
                  maxLength={300}
                  placeholder="Trường, studio hoặc địa điểm dự kiến"
                  value={draft.location}
                  aria-invalid={!!errors.location}
                  onChange={(event) => updateDraft({ location: event.target.value })}
                />
              </Field>
              <Field
                id="startAt"
                label={shootingHours ? 'Ngày bắt đầu mong muốn' : 'Ngày và giờ bắt đầu mong muốn'}
                error={errors.startAt}
              >
                <Input
                  id="startAt"
                  required
                  type={shootingHours ? 'date' : 'datetime-local'}
                  min={shootingHours ? minimumShootDay : minimumTime}
                  value={shootingHours ? draft.startAt.slice(0, 10) : draft.startAt}
                  aria-invalid={!!errors.startAt}
                  onChange={(event) => updateStartAt(event.target.value)}
                />
              </Field>
              <Field id="endAt" label="Ngày và giờ kết thúc mong muốn" error={errors.endAt}>
                <Input
                  id="endAt"
                  required
                  type="datetime-local"
                  min={draft.startAt || minimumTime}
                  value={draft.endAt}
                  readOnly={!!shootingHours}
                  aria-invalid={!!errors.endAt}
                  onChange={(event) => updateDraft({ endAt: event.target.value })}
                />
              </Field>
              {shootingHours && (
                <p className="customer-caption customer-wizard__field-wide">
                  Buổi chụp bắt đầu lúc {DEFAULT_SHOOT_START}, thời gian kết thúc tự tính theo thời
                  lượng gói ({shootingHours} giờ). Bạn chỉ cần chọn ngày bắt đầu.
                </p>
              )}
              <div className="customer-wizard__field-wide">
                <Field id="note" label="Điều Yume nên biết thêm" error={errors.note}>
                  <Textarea
                    id="note"
                    rows={4}
                    maxLength={2000}
                    placeholder="Phong cách mong muốn, concept, lưu ý của lớp…"
                    value={draft.note}
                    aria-invalid={!!errors.note}
                    onChange={(event) => updateDraft({ note: event.target.value })}
                  />
                </Field>
              </div>
            </div>
            <div className="customer-wizard__actions">
              <Button type="button" variant="secondary" onClick={() => goToStep(1)}>
                <ArrowLeft aria-hidden="true" /> Quay lại
              </Button>
              <Button type="button" onClick={() => continueFrom(2)}>
                Nhập thông tin học sinh <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </section>
        )}

        {draft.step === 3 && (
          <section className="customer-wizard__section" aria-labelledby="students-step-title">
            <div className="customer-wizard__section-intro">
              <h2 id="students-step-title" className="customer-section-title">
                Thông tin học sinh
              </h2>
              <p className="customer-caption">
                {draft.className} · {draft.members} học sinh. Mỗi hàng là một học sinh. Bạn có thể
                để trống các hàng chưa có thông tin và bổ sung sau.
              </p>
              <p className="customer-caption customer-wizard__student-hint">
                Vuốt ngang bảng để xem đủ 7 cột.
              </p>
            </div>
            <div className="customer-wizard__excel-actions">
              <Button
                type="button"
                variant="secondary"
                disabled={excelBusy}
                onClick={() => studentFileInput.current?.click()}
              >
                <Upload aria-hidden="true" /> Nhập Excel
              </Button>
              <Button
                type="button"
                variant="text"
                disabled={excelBusy}
                onClick={downloadStudentTemplate}
              >
                <Download aria-hidden="true" /> Tải file mẫu
              </Button>
              <input
                ref={studentFileInput}
                type="file"
                accept=".xlsx"
                hidden
                aria-label="Chọn file Excel học sinh"
                disabled={excelBusy}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void importStudents(file);
                }}
              />
            </div>
            <p className="customer-caption">
              Dùng file .xlsx tối đa 5 MB, dữ liệu ở trang tính đầu tiên. Cột Họ tên là bắt buộc;
              các cột còn lại theo file mẫu. Dữ liệu được điền vào hàng trống, giữ nguyên các hàng
              đã nhập.
            </p>
            {excelError && (
              <p role="alert" className="customer-wizard__error">
                {excelError}
              </p>
            )}
            <p role="status" className="customer-caption">
              {excelStatus}
            </p>
            <StudentTable
              disabled={excelBusy}
              students={Array.from(
                { length: Math.min(1000, Math.max(0, Number(draft.members) || 0)) },
                (_, index) => draft.students[index] ?? createStudentDraft(),
              )}
              errors={errors}
              onChange={(index, key, value) => {
                setDraft((current) => {
                  const students = Array.from(
                    { length: Math.max(current.students.length, index + 1) },
                    (_, row) => current.students[row] ?? createStudentDraft(),
                  );
                  students[index] = { ...(students[index] ?? createStudentDraft()), [key]: value };
                  return { ...current, students };
                });
                setErrors((current) => ({ ...current, [`student-${index}-${key}`]: undefined }));
              }}
            />
            <div className="customer-wizard__actions">
              <Button
                type="button"
                variant="secondary"
                disabled={excelBusy}
                onClick={() => goToStep(2)}
              >
                <ArrowLeft aria-hidden="true" /> Quay lại
              </Button>
              <Button type="button" disabled={excelBusy} onClick={() => continueFrom(3)}>
                Xem lại yêu cầu <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </section>
        )}

        {draft.step === 4 && (
          <section className="customer-wizard__section" aria-labelledby="review-step-title">
            <div className="customer-wizard__section-intro">
              <h2 id="review-step-title" className="customer-section-title">
                Kiểm tra trước khi gửi
              </h2>
              <p className="customer-caption">
                Yêu cầu này chưa giữ lịch, chưa xác nhận dịch vụ và chưa thu tiền.
              </p>
            </div>
            <div className="customer-wizard__review-package">
              <div className="customer-wizard__heading-row">
                <h3 className="customer-wizard__title">Gói chụp</h3>
                <Button type="button" variant="text" onClick={() => goToStep(1)}>
                  Sửa
                </Button>
              </div>
              <p className="customer-wizard__title">{selectedPackage?.name || 'Chưa chọn gói'}</p>
              {selectedPackage?.description && (
                <p className="customer-caption">{selectedPackage.description}</p>
              )}
              {selectedPackage && (
                <>
                  <div className="customer-wizard__package-summary">
                    <CustomerPrice amount={selectedPackage.pricePerMember} unit="/ người" />
                    <p className="customer-caption">
                      {selectedPackage.duration
                        ? durationLabel[selectedPackage.duration]
                        : 'Thời lượng trao đổi với studio'}
                    </p>
                  </div>
                  <div>
                    <h4 className="customer-wizard__title">Trang phục đã bao gồm</h4>
                    <p className="customer-caption">
                      {selectedPackage.costumes?.length
                        ? selectedPackage.costumes.map((item) => item.name).join(', ')
                        : 'Studio sẽ tư vấn trang phục đi kèm'}
                    </p>
                    <p className="customer-caption">
                      Đã gồm trong giá gói. Studio sẽ tư vấn mẫu và size khi chốt lịch.
                    </p>
                  </div>
                </>
              )}
              {customerContext.length > 0 && (
                <ul className="customer-wizard__context-list">
                  {customerContext.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="customer-wizard__review">
              <div className="customer-wizard__review-details">
                <div className="customer-wizard__heading-row">
                  <h3 className="customer-wizard__title">Lớp & người liên hệ</h3>
                  <Button type="button" variant="text" onClick={() => goToStep(2)}>
                    Sửa
                  </Button>
                </div>
                <dl className="customer-wizard__details">
                  <div>
                    <dt>Lớp / nhóm</dt>
                    <dd>{draft.className}</dd>
                  </div>
                  {draft.school && (
                    <div>
                      <dt>Trường</dt>
                      <dd>{draft.school}</dd>
                    </div>
                  )}
                  <div>
                    <dt>Người liên hệ</dt>
                    <dd>{draft.contactName}</dd>
                  </div>
                  <div>
                    <dt>Điện thoại</dt>
                    <dd>{draft.phone}</dd>
                  </div>
                  <div>
                    <dt>Quy mô dự kiến</dt>
                    <dd>{draft.members} thành viên</dd>
                  </div>
                  <div>
                    <dt>Địa điểm</dt>
                    <dd>{draft.location}</dd>
                  </div>
                  <div>
                    <dt>Bắt đầu</dt>
                    <dd>{date(draft.startAt)}</dd>
                  </div>
                  <div>
                    <dt>Kết thúc</dt>
                    <dd>{date(draft.endAt)}</dd>
                  </div>
                </dl>
                {draft.note && (
                  <div className="customer-wizard__note">
                    <p className="customer-caption">Điều Yume nên biết thêm</p>
                    <p>{draft.note}</p>
                  </div>
                )}
              </div>
              <CustomerSurface as="div" className="customer-wizard__estimate">
                <aside aria-labelledby="booking-estimate-title">
                  <h3 id="booking-estimate-title" className="customer-wizard__title">
                    Tổng tiền gói
                  </h3>
                  {selectedPackage ? (
                    <>
                      <div className="customer-wizard__estimate-formula">
                        <CustomerPrice amount={selectedPackage.pricePerMember} />
                        <span className="customer-caption">× {draft.members} thành viên</span>
                      </div>
                      <CustomerPrice
                        amount={selectedPackage.pricePerMember * Number(draft.members)}
                        emphasis="total"
                      />
                      <p>
                        <CustomerPrice
                          label={`Tiền cọc ${selectedPackage.depositPercent ?? 30}%:`}
                          amount={Math.ceil(
                            (selectedPackage.pricePerMember *
                              Number(draft.members) *
                              (selectedPackage.depositPercent ?? 30)) /
                              100,
                          )}
                        />
                      </p>
                      <p className="customer-caption">
                        Giữ lịch {selectedPackage.depositHoldHours ?? 24} giờ sau khi studio duyệt,
                        tối đa đến giờ chụp.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="customer-caption">Chọn gói để xem ước tính</p>
                      <p>—</p>
                    </>
                  )}
                  <p className="customer-caption">
                    Giá và lịch đã chọn được lưu cùng yêu cầu. Studio duyệt sau khi kiểm tra phạm vi
                    phục vụ và ekip. Thay đổi giá hoặc lịch cần bạn xác nhận.
                  </p>
                </aside>
              </CustomerSurface>
            </div>
            {selectedPackage && (
              <div className="customer-order-surface">
                <p>
                  <Link
                    to={`/pricing/${selectedPackage._id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="customer-link"
                  >
                    Xem chi tiết gói và điều kiện dịch vụ
                  </Link>
                </p>
                <label className="flex items-start gap-3 mt-3">
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 shrink-0"
                    checked={packageAccepted}
                    onChange={(event) =>
                      updateDraft({
                        packageConsentKey: event.target.checked ? packageConsentKey : undefined,
                      })
                    }
                  />
                  <span>
                    Tôi đồng ý giá gói, tiền cọc và điều kiện dịch vụ. Hết hạn chưa đủ cọc, yêu cầu
                    tự hủy; khoản đã ghi nhận sẽ được đối soát hoàn lại.
                  </span>
                </label>
              </div>
            )}
            <div>
              <div className="customer-wizard__heading-row">
                <h3 className="customer-wizard__title">Danh sách học sinh</h3>
                <Button type="button" variant="text" onClick={() => goToStep(3)}>
                  Sửa học sinh
                </Button>
              </div>
              <p className="customer-caption">
                Đã nhập{' '}
                {draft.students.slice(0, Number(draft.members)).filter(hasStudentDetails).length} /{' '}
                {draft.members} học sinh.
              </p>
              {draft.students.some(hasStudentDetails) && (
                <StudentTable
                  students={draft.students
                    .slice(0, Number(draft.members))
                    .map((student, index) => ({ ...student, rowNumber: index + 1 }))
                    .filter(hasStudentDetails)}
                />
              )}
            </div>
            {submitError && (
              <CustomerSurface padding="compact">
                <p role="alert" className="customer-wizard__error">
                  {submitError}
                </p>
              </CustomerSurface>
            )}
            {!user && (
              <p className="customer-caption customer-wizard__auth-note">
                Bạn cần đăng nhập hoặc tạo tài khoản khách hàng ngay trước khi gửi yêu cầu. Bản nháp
                này sẽ được giữ lại.
              </p>
            )}
            {user && !isClient && (
              <CustomerSurface padding="compact">
                <p role="alert" className="customer-wizard__error">
                  {submitError || 'Tài khoản hiện tại không có quyền gửi yêu cầu khách hàng.'}
                </p>
              </CustomerSurface>
            )}
            <div className="customer-wizard__actions">
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => goToStep(2)}
              >
                <ArrowLeft aria-hidden="true" /> Sửa thông tin
              </Button>
              <div className="customer-wizard__actions-group">
                {!user && (
                  <Button asChild variant="secondary">
                    <Link to="/register" state={returnTo ? { from: returnTo } : undefined}>
                      Tạo tài khoản
                    </Link>
                  </Button>
                )}
                <Button type="button" disabled={submitting || loadingPackages} onClick={submit}>
                  {submitting ? (
                    <>
                      <LoaderCircle className="animate-spin" aria-hidden="true" /> Đang gửi…
                    </>
                  ) : user ? (
                    'Gửi yêu cầu tới Yume'
                  ) : (
                    'Đăng nhập để gửi'
                  )}
                </Button>
              </div>
            </div>
            <p className="customer-caption customer-wizard__footnote">
              Không cần thanh toán ở bước gửi yêu cầu. Studio sẽ phản hồi trong giờ làm việc.
            </p>
          </section>
        )}
      </ContentTag>
      <Dialog open={minMembersModalOpen} onOpenChange={setMinMembersModalOpen}>
        <DialogContent className="max-w-md bg-white text-neutral-900">
          <DialogTitle>Chưa đủ số lượng thành viên tối thiểu</DialogTitle>
          <DialogDescription className="text-sm text-neutral-600">
            Dịch vụ chụp kỷ yếu của Yume Studio chỉ nhận lớp có từ{' '}
            <strong>{MIN_YEARBOOK_MEMBERS} thành viên trở lên</strong> (bạn đang nhập{' '}
            <strong>{draft.members || 0}</strong> thành viên).
          </DialogDescription>
          <p className="text-sm text-neutral-600">
            Nếu nhóm của bạn dưới {MIN_YEARBOOK_MEMBERS} người, bạn có thể tham khảo dịch vụ{' '}
            <strong>Chụp concept</strong> để có gói chụp linh hoạt và tiết kiệm hơn.
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setMinMembersModalOpen(false);
                window.setTimeout(() => document.getElementById('members')?.focus(), 0);
              }}
            >
              Điều chỉnh sĩ số
            </Button>
            <Button asChild>
              <Link to="/concept-booking">Xem dịch vụ Chụp concept</Link>
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
