import { useCallback, useEffect, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  FileText,
  FolderOpen,
  Link2,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Phone,
  Plus,
  Trash2,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { customerService } from '../services/customerService';
import {
  CLASS_AFTER_SHOOT_STAGES,
  CLASS_DEPOSIT_CANCELLABLE_STAGES,
  CLASS_NEXT_STAGE,
  CLASS_PIPELINE_LABELS,
  CLASS_PIPELINE_STEPS,
  CLASS_PRE_DEPOSIT_STAGES,
  CONTRACT_ELIGIBLE_STAGES,
} from '../utils/classCrmConstants';
import { scheduleService } from '../services/scheduleService';
import { packageService } from '../services/packageService';

const apiError = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
import { userService } from '../services/userService';
import { formatDate } from '../utils/format';
import type { ClassPipelineStage, Customer, Package, ScheduleResponse, User } from '../types';
import { SCHEDULE_STATUS_COLOR, SCHEDULE_STATUS_LABEL } from '../utils/scheduleConstants';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  DatePicker,
  FormField,
  Input,
  Modal,
  PageLoader,
  Textarea,
} from '@/components/ui';
import type { Column } from '@/components/ui';
import { cn } from '@/lib/utils';
import ClassStudents from '../components/ClassStudents';
import { ClassContractDocument } from '../components/ClassContractDocument';
import { useAuth } from '../context/AuthContext';

const crewName = (person: ScheduleResponse['leadPhotographer']) =>
  person?.name?.trim() || person?.username || 'Chưa phân công';

const money = (value: number) => `${Math.round(Number(value || 0)).toLocaleString('vi-VN')} đ`;

function copyTextSynchronously(value: string): boolean {
  if (!value) return false;
  let copied = false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, value.length);
    copied = document.execCommand('copy');
    document.body.removeChild(textarea);
  } catch {
    copied = false;
  }
  if (!copied && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(value).catch(() => {});
    return true;
  }
  return copied;
}

interface ExtraRowForm {
  name: string;
  quantity: number;
  unitPrice: number;
  note: string;
}

const CustomerDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canOpenOrders = !!user?.roles.some((role) => [0, 1, 3].includes(role));
  const canManageCrm = !!user?.roles.some((role) => [0, 1, 7].includes(role));
  const isAdmin = !!user?.roles.some((role) => [0, 1].includes(role));

  const savedReturnTo = location.state?.classListReturnTo;
  const returnTo =
    typeof savedReturnTo === 'string' && savedReturnTo.startsWith('/customers?')
      ? savedReturnTo
      : '/customers';

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [schedules, setSchedules] = useState<ScheduleResponse[]>([]);
  const [scheduleState, setScheduleState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [activeTab, setActiveTab] = useState<'overview' | 'schedules' | 'students'>('overview');

  const [packages, setPackages] = useState<Package[]>([]);
  const [coordinators, setCoordinators] = useState<User[]>([]);
  const [photographers, setPhotographers] = useState<User[]>([]);
  const [feedbackUrl, setFeedbackUrl] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit info modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    className: '',
    school: '',
    total: 0,
    totalMale: 0,
    totalFemale: 0,
    contactName: '',
    contactPhone: '',
    contactAddress: '',
    customerSource: '',
    assignedSale: '',
    expectedShootDate: '',
    notes: '',
  });

  // Stage transition modal
  const [stageModal, setStageModal] = useState<{
    open: boolean;
    targetStage: ClassPipelineStage;
    adminOverride: boolean;
  }>({ open: false, targetStage: 'contacting', adminOverride: false });
  const [stageSaleId, setStageSaleId] = useState('');
  const [stageNote, setStageNote] = useState('');
  const [depositAmount, setDepositAmount] = useState('500000');
  const [depositDate, setDepositDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [createSchedOnDeposit, setCreateSchedOnDeposit] = useState(true);
  const [schedPackageId, setSchedPackageId] = useState('');
  const [schedDate, setSchedDate] = useState('');
  const [schedStartTime, setSchedStartTime] = useState('07:00');
  const [schedEndTime, setSchedEndTime] = useState('17:00');
  const [schedLocation, setSchedLocation] = useState('');
  const [schedLeadId, setSchedLeadId] = useState('');

  // Note modal
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteText, setNoteText] = useState('');

  // Folder modal
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [manualFolderUrl, setManualFolderUrl] = useState('');

  // Contract modal + Document viewer modal
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [contractViewOpen, setContractViewOpen] = useState(false);
  const [cPackageId, setCPackageId] = useState('');
  const [cPricePerMember, setCPricePerMember] = useState(0);
  const [cShootDate, setCShootDate] = useState('');
  const [cLocation, setCLocation] = useState('');
  const [cTotal, setCTotal] = useState(0);
  const [cMale, setCMale] = useState(0);
  const [cFemale, setCFemale] = useState(0);
  const [cPhotographerCount, setCPhotographerCount] = useState(1);
  const [cVideographerCount, setCVideographerCount] = useState(0);
  const [cExtras, setCExtras] = useState<ExtraRowForm[]>([]);

  const loadData = useCallback(() => {
    if (!id) return;
    let active = true;
    setError(false);
    setScheduleState('loading');
    customerService.getOne(id).then(
      (result) => {
        if (active) setCustomer(result);
      },
      () => {
        if (active) setError(true);
      },
    );
    scheduleService.getAll({ customer: id, limit: 100 }).then(
      (result) => {
        if (!active) return;
        setSchedules(result.data);
        setScheduleState('ready');
      },
      () => {
        if (active) setScheduleState('error');
      },
    );
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    setCustomer(null);
    return loadData();
  }, [loadData, reload]);

  useEffect(() => {
    if (!canManageCrm) return;
    packageService
      ?.getAll?.()
      .then((list) => setPackages(list || []))
      .catch(() => setPackages([]));
    userService
      ?.getCoordinators?.()
      .then((list) => setCoordinators(list || []))
      .catch(() => setCoordinators([]));
    userService
      ?.getPhotographers?.()
      .then((res) => setPhotographers(res || []))
      .catch(() => setPhotographers([]));
  }, [canManageCrm]);

  const feedbackAllowedForStage = CLASS_AFTER_SHOOT_STAGES.has(
    customer?.pipelineStage || 'not_started',
  );

  useEffect(() => {
    if (!canManageCrm || !id) return;
    if (!feedbackAllowedForStage) {
      setFeedbackUrl('');
      return;
    }
    if (customer?.feedbackUrl) {
      setFeedbackUrl(`${window.location.origin}${customer.feedbackUrl}`);
    } else if (customer && customerService.getFeedbackLink) {
      let active = true;
      Promise.resolve(customerService.getFeedbackLink(id))
        .then((res) => {
          if (active && res?.url) setFeedbackUrl(`${window.location.origin}${res.url}`);
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }
  }, [canManageCrm, feedbackAllowedForStage, id, customer?._id, customer?.feedbackUrl]);

  const handleCopyFeedbackLink = async () => {
    if (!feedbackAllowedForStage) {
      toast.error('Chỉ tạo được link feedback sau khi lớp hoàn tất buổi chụp.');
      return;
    }
    if (feedbackUrl) {
      if (copyTextSynchronously(feedbackUrl)) {
        toast.success('Đã sao chép link feedback của lớp!');
      } else {
        toast.error('Trình duyệt chặn tự động sao chép, vui lòng chọn link và Ctrl+C.');
      }
      return;
    }
    if (!id || !customerService.getFeedbackLink) return;
    try {
      const res = await customerService.getFeedbackLink(id);
      const fullUrl = `${window.location.origin}${res.url}`;
      setFeedbackUrl(fullUrl);
      if (copyTextSynchronously(fullUrl)) {
        toast.success('Đã tạo và sao chép link feedback của lớp!');
      } else {
        toast.success('Đã tạo link feedback. Nhấn nút Copy để sao chép.');
      }
    } catch (err) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Không tạo được link feedback.';
      toast.error(message);
    }
  };

  if (error)
    return (
      <div role="alert" className="space-y-3">
        <Link to={returnTo} className="app-back-link inline-flex items-center gap-1">
          <ArrowLeft className="h-4 w-4" />
          Danh sách lớp
        </Link>
        <p>Không tải được thông tin lớp. Vui lòng thử lại.</p>
        <Button variant="outline" onClick={() => setReload((value) => value + 1)}>
          Thử lại
        </Button>
      </div>
    );
  if (!customer) return <PageLoader />;

  const stage: ClassPipelineStage = customer.pipelineStage || 'not_started';
  const nextStage = CLASS_NEXT_STAGE[stage];
  const isPreDeposit = CLASS_PRE_DEPOSIT_STAGES.has(stage);
  const canCancelDeposit = CLASS_DEPOSIT_CANCELLABLE_STAGES.has(stage);
  const canCreateFeedbackLink = CLASS_AFTER_SHOOT_STAGES.has(stage);
  const currentStepOrder =
    CLASS_PIPELINE_STEPS.find((s) => s.key === stage)?.order ??
    (stage === 'lost' || stage === 'deposit_cancelled' ? 0 : 1);
  const canCreateContract =
    CONTRACT_ELIGIBLE_STAGES.has(stage) || Number(customer.depositAmount || 0) > 0;

  const orderState = {
    bookingOrdersReturnTo: location.pathname,
    classListReturnTo: returnTo,
  };

  const openEditInfo = () => {
    setEditForm({
      className: customer.className || '',
      school: customer.school || '',
      total: customer.total || 0,
      totalMale: customer.totalMale ?? 0,
      totalFemale: customer.totalFemale ?? 0,
      contactName: customer.contactName || '',
      contactPhone: customer.contactPhone || '',
      contactAddress: customer.contactAddress || '',
      customerSource: customer.customerSource || '',
      assignedSale: customer.assignedSale?._id || '',
      expectedShootDate: customer.expectedShootDate ? customer.expectedShootDate.slice(0, 10) : '',
      notes: customer.notes || '',
    });
    setEditModalOpen(true);
  };

  const saveEditInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerService.update) return;
    setBusy(true);
    try {
      const updated = await customerService.update(customer._id, {
        ...editForm,
        assignedSale: editForm.assignedSale || null,
        expectedShootDate: editForm.expectedShootDate || null,
      });
      setCustomer(updated);
      setEditModalOpen(false);
      toast.success('Đã cập nhật thông tin lớp.');
    } catch {
      toast.error('Không thể cập nhật thông tin lớp.');
    } finally {
      setBusy(false);
    }
  };

  const openStageModal = (targetStage: ClassPipelineStage, adminOverride = false) => {
    setStageModal({ open: true, targetStage, adminOverride });
    setStageSaleId(customer.assignedSale?._id || '');
    setStageNote('');
    setDepositAmount(String(customer.depositAmount || 500000));
    setDepositDate(
      customer.depositDate
        ? customer.depositDate.slice(0, 10)
        : new Date().toISOString().slice(0, 10),
    );
    setCreateSchedOnDeposit(schedules.length === 0);
    setSchedPackageId(
      customer.selectedPackage?._id ||
        customer.contractData?.packageId ||
        schedules[0]?.package?._id ||
        packages[0]?._id ||
        '',
    );
    setSchedDate(
      customer.expectedShootDate
        ? customer.expectedShootDate.slice(0, 10)
        : new Date(Date.now() + 86400_000).toISOString().slice(0, 10),
    );
    setSchedStartTime('07:00');
    setSchedEndTime('17:00');
    setSchedLocation(customer.contactAddress || '');
    setSchedLeadId('');
  };

  const submitStageChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerService.updateStage) return;
    if (stageModal.targetStage === 'deposited' && packages.length > 0 && !schedPackageId) {
      toast.error('Vui lòng chọn gói kỷ yếu cho lớp.');
      return;
    }
    setBusy(true);
    try {
      const updated = await customerService.updateStage(customer._id, {
        stage: stageModal.targetStage,
        adminOverride: stageModal.adminOverride,
        note: stageNote.trim(),
        assignedSale: stageSaleId || null,
        ...(stageModal.targetStage === 'deposited'
          ? {
              depositAmount: Number(depositAmount || 0),
              depositDate,
              packageId: schedPackageId || undefined,
              createSchedule: createSchedOnDeposit && schedules.length === 0,
              schedule:
                createSchedOnDeposit && schedules.length === 0
                  ? {
                      packageId: schedPackageId || undefined,
                      shootDate: schedDate,
                      startTime: schedStartTime,
                      endTime: schedEndTime,
                      location: schedLocation,
                      leadPhotographer: schedLeadId || undefined,
                    }
                  : undefined,
            }
          : {}),
      });
      setCustomer(updated);
      setStageModal((prev) => ({ ...prev, open: false }));
      toast.success('Đã chuyển trạng thái lớp!');
      loadData();
    } catch (err) {
      toast.error(apiError(err, 'Không thể chuyển trạng thái.'));
    } finally {
      setBusy(false);
    }
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() || !customerService.addNote) return;
    setBusy(true);
    try {
      const updated = await customerService.addNote(customer._id, noteText.trim());
      setCustomer(updated);
      setNoteText('');
      setNoteModalOpen(false);
      toast.success('Đã lưu ghi chú.');
    } catch (err) {
      toast.error(apiError(err, 'Không thể lưu ghi chú.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAutoFolder = async () => {
    if (!customerService.createFolder) return;
    setBusy(true);
    try {
      const updated = await customerService.createFolder(customer._id, {});
      setCustomer(updated);
      toast.success('Đã tạo folder Google Drive cho lớp!');
    } catch {
      setManualFolderUrl(customer.driveFolderUrl || '');
      setFolderModalOpen(true);
    } finally {
      setBusy(false);
    }
  };

  const submitManualFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualFolderUrl.trim() || !customerService.createFolder) return;
    setBusy(true);
    try {
      const updated = await customerService.createFolder(customer._id, {
        driveFolderUrl: manualFolderUrl.trim(),
      });
      setCustomer(updated);
      setFolderModalOpen(false);
      toast.success('Đã lưu liên kết Google Drive.');
    } catch (err) {
      toast.error(apiError(err, 'Không thể lưu folder Drive.'));
    } finally {
      setBusy(false);
    }
  };

  const selectedPkg = packages.find((p) => p._id === cPackageId);
  const studentsPerCrew = selectedPkg?.studentsPerCrew || 15;
  const recommendedCrew = Math.max(1, Math.ceil((cTotal || 1) / Math.max(1, studentsPerCrew)));
  const extrasTotal = cExtras.reduce(
    (sum, item) =>
      sum + Math.max(0, Number(item.quantity || 0)) * Math.max(0, Number(item.unitPrice || 0)),
    0,
  );
  const contractTotal = Math.max(0, cTotal * cPricePerMember + extrasTotal);
  const contractDeposit = Number(customer.depositAmount || 0);
  const contractRemaining = Math.max(0, contractTotal - contractDeposit);

  const openContractCreator = () => {
    const existing = customer.contractData;
    const latestSchedule = schedules[0];
    const pkgMatch =
      packages.find(
        (p) =>
          p._id ===
          (existing?.packageId || customer.selectedPackage?._id || latestSchedule?.package?._id),
      ) || packages[0];
    const total = existing?.total ?? (customer.total || 0);
    const ratio = pkgMatch?.studentsPerCrew || 15;
    const rec = Math.max(1, Math.ceil((total || 1) / Math.max(1, ratio)));

    setCPackageId(pkgMatch?._id || '');
    setCPricePerMember(existing?.pricePerMember ?? pkgMatch?.pricePerMember ?? 0);
    setCShootDate(
      existing?.shootDate
        ? existing.shootDate.slice(0, 10)
        : latestSchedule?.shootDate
          ? latestSchedule.shootDate.slice(0, 10)
          : customer.expectedShootDate
            ? customer.expectedShootDate.slice(0, 10)
            : '',
    );
    setCLocation(existing?.location || latestSchedule?.location || customer.contactAddress || '');
    setCTotal(total);
    setCMale(existing?.totalMale ?? customer.totalMale ?? 0);
    setCFemale(existing?.totalFemale ?? customer.totalFemale ?? 0);
    setCPhotographerCount(existing?.photographerCount ?? rec);
    setCVideographerCount(existing?.videographerCount ?? 0);
    setCExtras(
      existing?.extraServices?.length
        ? existing.extraServices.map((e) => ({
            name: e.name,
            quantity: e.quantity,
            unitPrice: e.unitPrice,
            note: e.note || '',
          }))
        : [],
    );
    setContractModalOpen(true);
  };

  const submitContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerService.createContract) return;
    setBusy(true);
    try {
      const updated = await customerService.createContract(customer._id, {
        packageId: cPackageId || undefined,
        packageName: selectedPkg?.name || 'Gói chụp kỷ yếu',
        pricePerMember: cPricePerMember,
        shootDate: cShootDate || null,
        location: cLocation,
        total: cTotal,
        totalMale: cMale,
        totalFemale: cFemale,
        photographerCount: cPhotographerCount,
        videographerCount: cVideographerCount,
        extraServices: cExtras,
        depositAmount: contractDeposit,
        depositDate: customer.depositDate,
      });
      setCustomer(updated);
      setContractModalOpen(false);
      setContractViewOpen(true);
      toast.success('Đã tạo hợp đồng thành công!');
    } catch (err) {
      toast.error(apiError(err, 'Không thể tạo hợp đồng.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={returnTo}
          className="app-back-link text-sm text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-4 w-4" />
          Danh sách lớp
        </Link>
        {canManageCrm && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={openEditInfo}>
              <Pencil size={14} /> Sửa thông tin
            </Button>
            <Button
              size="sm"
              onClick={() => navigate(`/schedules?customer=${encodeURIComponent(customer._id)}`)}
            >
              <CalendarPlus size={14} /> Thêm lịch
            </Button>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold">{customer.className}</h1>
          <Badge variant={stage === 'lost' ? 'destructive' : 'secondary'}>
            {CLASS_PIPELINE_LABELS[stage]}
          </Badge>
          {customer.updatedAt && (
            <span className="text-xs text-muted-foreground">
              Cập nhật{' '}
              {new Date(customer.updatedAt).toLocaleString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
              })}
            </span>
          )}
        </div>
        {customer.school && (
          <p className="text-sm uppercase tracking-wide text-muted-foreground">{customer.school}</p>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {[
          { key: 'overview', label: 'Tổng quan' },
          { key: 'schedules', label: `Lịch chụp (${schedules.length})` },
          { key: 'students', label: 'Học sinh' },
        ].map((tabItem) => (
          <button
            key={tabItem.key}
            type="button"
            onClick={() => setActiveTab(tabItem.key as typeof activeTab)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${
              activeTab === tabItem.key
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted'
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <Card>
              <CardContent className="p-5 space-y-5">
                <h2 className="font-semibold text-base">Quy trình chăm sóc</h2>

                <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
                  {CLASS_PIPELINE_STEPS.map((step) => {
                    const done = currentStepOrder > step.order;
                    const active = currentStepOrder === step.order;
                    return (
                      <div
                        key={step.key}
                        className="flex flex-col items-center text-center gap-1.5"
                      >
                        <span
                          className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs font-semibold ${
                            done
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : active
                                ? 'border-amber-500 text-amber-600 dark:text-amber-400 ring-2 ring-amber-500/25'
                                : 'border-border text-muted-foreground'
                          }`}
                        >
                          {done ? <Check size={14} /> : step.order}
                        </span>
                        <span
                          className={`text-[11px] leading-tight ${
                            active || done ? 'font-medium text-foreground' : 'text-muted-foreground'
                          }`}
                        >
                          {step.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {canManageCrm && (
                  <div className="rounded-lg border bg-muted/30 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-muted-foreground">
                        Link form feedback của lớp
                      </p>
                      {canCreateFeedbackLink ? (
                        <input
                          type="text"
                          readOnly
                          aria-label="Link form feedback của lớp"
                          value={feedbackUrl || 'Nhấn Tạo link để lấy đường dẫn gửi lớp'}
                          onFocus={(e) => e.currentTarget.select()}
                          className="w-full bg-transparent text-sm text-primary outline-none truncate"
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Chỉ tạo được link feedback sau khi lớp hoàn tất buổi chụp.
                        </p>
                      )}
                    </div>
                    {canCreateFeedbackLink && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleCopyFeedbackLink()}
                      >
                        {feedbackUrl ? <Copy size={14} /> : <Link2 size={14} />}
                        {feedbackUrl ? 'Copy' : 'Tạo & Copy link'}
                      </Button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-3 rounded-lg border p-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderOpen className="h-5 w-5 shrink-0 text-amber-500" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {customer.driveFolderUrl ? 'Folder ảnh' : 'Chưa có folder'}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {customer.driveFolderUrl
                            ? `Google Drive · ${customer.className}`
                            : 'Tạo folder Google Drive cho lớp'}
                        </p>
                      </div>
                    </div>
                    {customer.driveFolderUrl ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button size="sm" variant="outline" asChild>
                          <a
                            href={customer.driveFolderUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Mở <ExternalLink size={13} />
                          </a>
                        </Button>
                        {canManageCrm && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setManualFolderUrl(customer.driveFolderUrl || '');
                              setFolderModalOpen(true);
                            }}
                          >
                            Sửa
                          </Button>
                        )}
                      </div>
                    ) : canManageCrm ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleAutoFolder()}
                      >
                        Tạo folder
                      </Button>
                    ) : null}
                  </div>

                  <div
                    className={`flex items-center justify-between gap-3 rounded-lg border p-3.5 ${
                      canCreateContract ? 'border-amber-500/40 bg-amber-500/5' : 'opacity-80'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="h-5 w-5 shrink-0 text-emerald-500" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">
                          {customer.contractData ? 'Hợp đồng' : 'Chưa có hợp đồng'}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {customer.contractData
                            ? `${customer.contractData.packageName} · ${money(customer.contractData.totalAmount)}`
                            : canCreateContract
                              ? 'Sẵn sàng tạo hợp đồng cho lớp'
                              : 'Cần chuyển sang Đã cọc trước'}
                        </p>
                      </div>
                    </div>
                    {customer.contractData ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setContractViewOpen(true)}
                        >
                          Mở <ExternalLink size={13} />
                        </Button>
                        {canManageCrm && (
                          <Button size="sm" variant="ghost" onClick={openContractCreator}>
                            Sửa
                          </Button>
                        )}
                      </div>
                    ) : canManageCrm ? (
                      <Button
                        size="sm"
                        disabled={!canCreateContract || busy}
                        onClick={openContractCreator}
                      >
                        <Plus size={14} /> Tạo
                      </Button>
                    ) : null}
                  </div>
                </div>

                {canManageCrm && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {nextStage && (
                        <Button disabled={busy} onClick={() => openStageModal(nextStage, false)}>
                          Chuyển sang: {CLASS_PIPELINE_LABELS[nextStage]} <ArrowRight size={14} />
                        </Button>
                      )}
                      {isPreDeposit && (
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => openStageModal('lost', false)}
                        >
                          <Ban size={14} /> Không chốt
                        </Button>
                      )}
                      {canCancelDeposit && (
                        <Button
                          variant="outline"
                          className="border-destructive/40 text-destructive hover:bg-destructive/10"
                          disabled={busy}
                          onClick={() => openStageModal('deposit_cancelled', false)}
                        >
                          <Ban size={14} /> Lớp huỷ cọc
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => setNoteModalOpen(true)}
                      >
                        <MessageSquarePlus size={14} /> Thêm ghi chú
                      </Button>
                    </div>

                    {isAdmin && (
                      <select
                        aria-label="Đặt trạng thái (admin)"
                        className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                        value=""
                        onChange={(e) => {
                          if (e.target.value) {
                            openStageModal(e.target.value as ClassPipelineStage, true);
                          }
                        }}
                      >
                        <option value="">Đặt trạng thái (admin)</option>
                        {CLASS_PIPELINE_STEPS.map((s) => (
                          <option key={s.key} value={s.key}>
                            {s.order}. {s.label}
                          </option>
                        ))}
                        {isPreDeposit && <option value="lost">Không chốt</option>}
                        {canCancelDeposit && <option value="deposit_cancelled">Lớp huỷ cọc</option>}
                      </select>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5">
                <h2 className="font-semibold text-base mb-4">Thông tin lớp</h2>
                <div className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                  <div>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <UserIcon size={12} /> Liên hệ
                    </span>
                    <span className="font-medium">{customer.contactName}</span>
                  </div>
                  <div>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Phone size={12} /> SĐT
                    </span>
                    <span className="font-medium">{customer.contactPhone}</span>
                  </div>
                  <div>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin size={12} /> Địa chỉ
                    </span>
                    <span className="font-medium">{customer.contactAddress}</span>
                  </div>
                  <div>
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Users size={12} /> Sĩ số
                    </span>
                    <span className="font-medium">
                      {customer.total} (Nam {customer.totalMale ?? 0} · Nữ{' '}
                      {customer.totalFemale ?? 0})
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Sale phụ trách</span>
                    <span className="font-medium">
                      {customer.assignedSale?.name || customer.assignedSale?.username || 'Chưa có'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Nguồn khách</span>
                    <span className="font-medium">{customer.customerSource || '—'}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Ngày dự kiến chụp</span>
                    <span className="font-medium">
                      {customer.expectedShootDate ? formatDate(customer.expectedShootDate) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Tiền cọc</span>
                    <span className="font-medium">
                      {(customer.depositAmount || 0) > 0
                        ? `${money(customer.depositAmount || 0)}${
                            customer.depositDate ? ` · ${formatDate(customer.depositDate)}` : ''
                          }`
                        : 'Chưa cọc'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-muted-foreground">Gói kỷ yếu</span>
                    <span className="font-medium">
                      {customer.selectedPackage?.name
                        ? `${customer.selectedPackage.name}${
                            customer.selectedPackage.pricePerMember
                              ? ` (${money(customer.selectedPackage.pricePerMember)}/HS)`
                              : ''
                          }`
                        : customer.contractData?.packageName || 'Chưa chọn'}
                    </span>
                  </div>
                </div>
                {customer.notes && (
                  <p className="mt-4 border-t pt-3 text-sm text-muted-foreground">
                    Ghi chú: {customer.notes}
                  </p>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card>
              <CardContent className="p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-base">Buổi chụp</h2>
                  {schedules.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('schedules')}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Xem {schedules.length} buổi →
                    </button>
                  )}
                </div>
                {schedules.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Lớp chưa có lịch chụp.</p>
                ) : (
                  <div className="space-y-2.5">
                    {schedules.slice(0, 3).map((s) => (
                      <div key={s._id} className="rounded-lg border p-3 text-sm">
                        <p className="font-medium">
                          {formatDate(s.shootDate)}
                          {s.startTime ? ` · ${s.startTime}` : ''}
                          {s.endTime ? ` – ${s.endTime}` : ''}
                        </p>
                        {s.location && (
                          <p className="text-xs text-muted-foreground">{s.location}</p>
                        )}
                        {s.package?.name && (
                          <p className="text-xs text-muted-foreground">{s.package.name}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-5 space-y-3">
                <h2 className="font-semibold text-base">Nhật ký</h2>
                {!customer.activityLogs?.length ? (
                  <p className="text-sm text-muted-foreground">Chưa có hoạt động nào.</p>
                ) : (
                  <ul className="max-h-96 space-y-3 overflow-y-auto pr-1 text-xs">
                    {customer.activityLogs.map((log) => (
                      <li
                        key={log._id}
                        className="border-l-2 border-amber-500/40 pl-3 py-0.5 space-y-0.5"
                      >
                        <div className="font-medium text-foreground">
                          {log.type === 'stage_change' && log.toStage ? (
                            <span>
                              {log.fromStage ? `${CLASS_PIPELINE_LABELS[log.fromStage]} → ` : ''}
                              <strong>{CLASS_PIPELINE_LABELS[log.toStage]}</strong>
                            </span>
                          ) : log.type === 'contract_created' ? (
                            'Hệ thống · Đã tạo hợp đồng'
                          ) : log.type === 'folder_created' ? (
                            'Hệ thống · Folder ảnh'
                          ) : log.type === 'created' ? (
                            'Tạo mới hồ sơ lớp'
                          ) : (
                            'Ghi chú chăm sóc'
                          )}
                        </div>
                        {log.note && (
                          <p className="text-muted-foreground whitespace-pre-wrap">{log.note}</p>
                        )}
                        <p className="text-[11px] text-muted-foreground">
                          {log.actorName} ·{' '}
                          {new Date(log.at).toLocaleString('vi-VN', {
                            timeZone: 'Asia/Ho_Chi_Minh',
                          })}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {(activeTab === 'overview' || activeTab === 'students') && (
        <ClassStudents key={customer._id} customerId={customer._id} />
      )}

      {(activeTab === 'overview' || activeTab === 'schedules') && (
        <>
          {scheduleState === 'error' && (
            <p role="status" className="text-sm text-muted-foreground">
              Chưa tải được lịch chụp của lớp.
            </p>
          )}
          {scheduleState === 'ready' && (
            <DataTable<ScheduleResponse>
              title="Lịch chụp"
              data={schedules}
              keyExtractor={(s) => s._id}
              emptyTitle="Chưa có lịch"
              onRowClick={
                canOpenOrders
                  ? (schedule) => {
                      if (schedule.workflowBooking)
                        navigate(
                          `/workflow-bookings/${encodeURIComponent(schedule.workflowBooking)}`,
                          { state: orderState },
                        );
                    }
                  : undefined
              }
              rowClassName={(schedule) => (schedule.workflowBooking ? '' : '!cursor-default')}
              columns={[
                {
                  key: 'date',
                  header: 'Ngày',
                  render: (s) =>
                    s.workflowBooking && canOpenOrders ? (
                      <Link
                        to={`/workflow-bookings/${encodeURIComponent(s.workflowBooking)}`}
                        state={orderState}
                        className="font-medium text-primary hover:underline"
                        aria-label={`Xem đơn chụp ngày ${formatDate(s.shootDate)}`}
                      >
                        {formatDate(s.shootDate)}
                      </Link>
                    ) : (
                      formatDate(s.shootDate)
                    ),
                },
                {
                  key: 'time',
                  header: 'Giờ',
                  render: (s) => (
                    <span className="text-muted-foreground">
                      {s.startTime}
                      {s.endTime ? ` – ${s.endTime}` : ''}
                    </span>
                  ),
                },
                {
                  key: 'location',
                  header: 'Địa điểm',
                  render: (s) => <span className="text-muted-foreground">{s.location}</span>,
                },
                {
                  key: 'crew',
                  header: 'Ekip',
                  render: (s) => (
                    <div className="min-w-[180px] text-muted-foreground">
                      <p>Chính: {crewName(s.leadPhotographer)}</p>
                      {s.supportPhotographers.length > 0 && (
                        <p className="mt-1 text-xs">
                          Hỗ trợ: {s.supportPhotographers.map(crewName).join(', ')}
                        </p>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: 'Trạng thái',
                  render: (s) => (
                    <Badge
                      variant="outline"
                      className={cn('border-transparent', SCHEDULE_STATUS_COLOR[s.status])}
                    >
                      {SCHEDULE_STATUS_LABEL[s.status]}
                    </Badge>
                  ),
                } satisfies Column<ScheduleResponse>,
              ]}
            />
          )}
        </>
      )}

      {/* Modal: Edit Class Info */}
      <Modal
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        title="Sửa thông tin lớp"
        size="lg"
      >
        <form onSubmit={(e) => void saveEditInfo(e)} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Tên lớp *" htmlFor="ed-class">
              <Input
                id="ed-class"
                required
                value={editForm.className}
                onChange={(e) => setEditForm((f) => ({ ...f, className: e.target.value }))}
              />
            </FormField>
            <FormField label="Trường" htmlFor="ed-school">
              <Input
                id="ed-school"
                value={editForm.school}
                onChange={(e) => setEditForm((f) => ({ ...f, school: e.target.value }))}
              />
            </FormField>
            <FormField label="Tổng sĩ số" htmlFor="ed-total">
              <Input
                id="ed-total"
                type="number"
                min={0}
                value={editForm.total}
                onChange={(e) => setEditForm((f) => ({ ...f, total: Number(e.target.value) || 0 }))}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Số nam" htmlFor="ed-male">
                <Input
                  id="ed-male"
                  type="number"
                  min={0}
                  value={editForm.totalMale}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, totalMale: Number(e.target.value) || 0 }))
                  }
                />
              </FormField>
              <FormField label="Số nữ" htmlFor="ed-female">
                <Input
                  id="ed-female"
                  type="number"
                  min={0}
                  value={editForm.totalFemale}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, totalFemale: Number(e.target.value) || 0 }))
                  }
                />
              </FormField>
            </div>
            <FormField label="Người liên hệ *" htmlFor="ed-contact">
              <Input
                id="ed-contact"
                required
                value={editForm.contactName}
                onChange={(e) => setEditForm((f) => ({ ...f, contactName: e.target.value }))}
              />
            </FormField>
            <FormField label="Số điện thoại *" htmlFor="ed-phone">
              <Input
                id="ed-phone"
                required
                value={editForm.contactPhone}
                onChange={(e) => setEditForm((f) => ({ ...f, contactPhone: e.target.value }))}
              />
            </FormField>
            <FormField label="Địa chỉ *" htmlFor="ed-addr" className="sm:col-span-2">
              <Input
                id="ed-addr"
                required
                value={editForm.contactAddress}
                onChange={(e) => setEditForm((f) => ({ ...f, contactAddress: e.target.value }))}
              />
            </FormField>
            <FormField label="Nguồn khách" htmlFor="ed-src">
              <Input
                id="ed-src"
                value={editForm.customerSource}
                onChange={(e) => setEditForm((f) => ({ ...f, customerSource: e.target.value }))}
              />
            </FormField>
            <FormField label="Sale phụ trách" htmlFor="ed-sale">
              <select
                id="ed-sale"
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                value={editForm.assignedSale}
                onChange={(e) => setEditForm((f) => ({ ...f, assignedSale: e.target.value }))}
              >
                <option value="">Chưa có</option>
                {coordinators.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name || u.username}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Ngày dự kiến chụp" htmlFor="ed-exp" className="sm:col-span-2">
              <DatePicker
                id="ed-exp"
                value={editForm.expectedShootDate}
                onChange={(v) => setEditForm((f) => ({ ...f, expectedShootDate: v || '' }))}
                placeholder="Chọn ngày dự kiến chụp"
              />
            </FormField>
            <FormField label="Ghi chú" htmlFor="ed-notes" className="sm:col-span-2">
              <Textarea
                id="ed-notes"
                rows={2}
                value={editForm.notes}
                onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditModalOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={busy}>
              Lưu thay đổi
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Stage transition */}
      <Modal
        open={stageModal.open}
        onOpenChange={(o) => !o && setStageModal((p) => ({ ...p, open: false }))}
        title="Chuyển trạng thái"
        size="lg"
      >
        <form onSubmit={(e) => void submitStageChange(e)} className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {CLASS_PIPELINE_LABELS[stage]} →{' '}
            <strong className="text-foreground">
              {CLASS_PIPELINE_LABELS[stageModal.targetStage]}
            </strong>{' '}
            · {customer.className} {customer.school ? `— ${customer.school}` : ''}
          </p>
          {!stageModal.adminOverride && stageModal.targetStage === 'deposited' && (
            <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Sau khi xác nhận tiền cọc, lớp sẽ tự động chuyển sang trạng thái{' '}
              <strong>Chưa chụp</strong>.
            </p>
          )}
          {!stageModal.adminOverride && stageModal.targetStage === 'shot' && (
            <p className="rounded-md bg-sky-500/10 px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
              Sau khi xác nhận đã chụp, lớp sẽ tự động chuyển sang trạng thái{' '}
              <strong>Chưa trả ảnh in</strong>.
            </p>
          )}
          {stageModal.targetStage === 'deposit_cancelled' && (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-xs text-destructive">
              Xác nhận lớp huỷ cọc. Lịch sử đặt cọc vẫn được lưu lại trong hồ sơ lớp.
            </p>
          )}

          {stageModal.targetStage === 'deposited' && (
            <div className="space-y-4 rounded-lg border p-3.5 bg-muted/20">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Tiền cọc
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <FormField label="Số tiền cọc (VNĐ) *" htmlFor="st-dep-amt">
                  <Input
                    id="st-dep-amt"
                    type="number"
                    min={1000}
                    step={1000}
                    required
                    value={depositAmount}
                    onChange={(e) => setDepositAmount(e.target.value)}
                  />
                </FormField>
                <FormField label="Ngày cọc *" htmlFor="st-dep-date">
                  <DatePicker
                    id="st-dep-date"
                    value={depositDate}
                    onChange={(v) => setDepositDate(v || '')}
                    placeholder="Chọn ngày cọc"
                  />
                </FormField>
              </div>

              <FormField label="Gói kỷ yếu *" htmlFor="st-pkg">
                <select
                  id="st-pkg"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={schedPackageId}
                  onChange={(e) => setSchedPackageId(e.target.value)}
                >
                  <option value="">-- Chọn gói kỷ yếu --</option>
                  {packages.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} ({money(p.pricePerMember)}/HS)
                    </option>
                  ))}
                </select>
                {(() => {
                  const chosen = packages.find((p) => p._id === schedPackageId);
                  if (!chosen) return null;
                  const est = (customer.total || 0) * (chosen.pricePerMember || 0);
                  return (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Đơn giá {money(chosen.pricePerMember)}/HS · Dự kiến tổng gói ({customer.total}{' '}
                      HS): <strong>{money(est)}</strong>
                    </p>
                  );
                })()}
              </FormField>

              {schedules.length === 0 && (
                <div className="space-y-3 border-t pt-3">
                  <label className="flex items-start gap-2 cursor-pointer text-sm">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 accent-primary"
                      checked={createSchedOnDeposit}
                      onChange={(e) => setCreateSchedOnDeposit(e.target.checked)}
                    />
                    <span>
                      <strong className="block">Tạo lịch chụp luôn</strong>
                      <span className="text-xs text-muted-foreground">
                        Lớp chưa có lịch chụp. Tạo lịch ngay để điều phối ekip & thư mục ảnh.
                      </span>
                    </span>
                  </label>

                  {createSchedOnDeposit && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <FormField label="Ngày chụp *" htmlFor="st-sdate">
                        <DatePicker
                          id="st-sdate"
                          value={schedDate}
                          onChange={(v) => setSchedDate(v || '')}
                          placeholder="Chọn ngày chụp"
                        />
                      </FormField>
                      <FormField label="Giờ bắt đầu" htmlFor="st-start">
                        <Input
                          id="st-start"
                          type="time"
                          value={schedStartTime}
                          onChange={(e) => setSchedStartTime(e.target.value)}
                        />
                      </FormField>
                      <FormField label="Giờ kết thúc" htmlFor="st-end">
                        <Input
                          id="st-end"
                          type="time"
                          value={schedEndTime}
                          onChange={(e) => setSchedEndTime(e.target.value)}
                        />
                      </FormField>
                      <FormField label="Địa điểm" htmlFor="st-loc">
                        <Input
                          id="st-loc"
                          value={schedLocation}
                          onChange={(e) => setSchedLocation(e.target.value)}
                        />
                      </FormField>
                      <FormField label="Thợ chụp chính" htmlFor="st-lead">
                        <select
                          id="st-lead"
                          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                          value={schedLeadId}
                          onChange={(e) => setSchedLeadId(e.target.value)}
                        >
                          <option value="">Chưa phân công</option>
                          {photographers.map((p) => (
                            <option key={p._id} value={p._id}>
                              {p.name || p.username}
                            </option>
                          ))}
                        </select>
                      </FormField>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <FormField label="Sale phụ trách" htmlFor="st-sale">
            <select
              id="st-sale"
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              value={stageSaleId}
              onChange={(e) => setStageSaleId(e.target.value)}
            >
              <option value="">Chưa có sale phụ trách</option>
              {coordinators.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name || u.username}
                </option>
              ))}
            </select>
          </FormField>

          <FormField
            label={`Ghi chú ${stageModal.adminOverride || stageModal.targetStage === 'lost' ? '' : '*'}`}
            htmlFor="st-note"
          >
            <Textarea
              id="st-note"
              required={!stageModal.adminOverride && stageModal.targetStage !== 'lost'}
              rows={3}
              value={stageNote}
              onChange={(e) => setStageNote(e.target.value)}
              placeholder="Ghi chú lý do / nội dung trao đổi..."
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setStageModal((p) => ({ ...p, open: false }))}
            >
              Huỷ
            </Button>
            <Button type="submit" disabled={busy}>
              Xác nhận
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Add Note */}
      <Modal open={noteModalOpen} onOpenChange={setNoteModalOpen} title="Thêm ghi chú chăm sóc">
        <form onSubmit={(e) => void submitNote(e)} className="space-y-4">
          <FormField label="Nội dung ghi chú *" htmlFor="crm-note">
            <Textarea
              id="crm-note"
              required
              rows={3}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="Nội dung đã trao đổi với lớp..."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setNoteModalOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={busy}>
              Lưu ghi chú
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Manual Folder Drive Link */}
      <Modal
        open={folderModalOpen}
        onOpenChange={setFolderModalOpen}
        title="Liên kết folder Google Drive"
      >
        <form onSubmit={(e) => void submitManualFolder(e)} className="space-y-4">
          <FormField label="Đường dẫn folder Google Drive *" htmlFor="folder-url">
            <Input
              id="folder-url"
              type="url"
              required
              value={manualFolderUrl}
              onChange={(e) => setManualFolderUrl(e.target.value)}
              placeholder="https://drive.google.com/drive/folders/..."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setFolderModalOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={busy}>
              Lưu liên kết
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal: Create Contract */}
      <Modal
        open={contractModalOpen}
        onOpenChange={setContractModalOpen}
        title="Tạo hợp đồng"
        description={`${customer.className}${customer.school ? ` · ${customer.school}` : ''}`}
        size="lg"
      >
        <form
          onSubmit={(e) => void submitContract(e)}
          className="max-h-[78vh] space-y-5 overflow-y-auto pr-1"
        >
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Buổi chụp
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label="Gói chụp *" htmlFor="ct-pkg">
                <select
                  id="ct-pkg"
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  value={cPackageId}
                  onChange={(e) => {
                    const idVal = e.target.value;
                    setCPackageId(idVal);
                    const p = packages.find((item) => item._id === idVal);
                    if (p) {
                      setCPricePerMember(p.pricePerMember);
                      const rec = Math.max(
                        1,
                        Math.ceil((cTotal || 1) / Math.max(1, p.studentsPerCrew || 15)),
                      );
                      setCPhotographerCount(rec);
                    }
                  }}
                >
                  <option value="">-- Chọn gói chụp --</option>
                  {packages.map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name} · {money(p.pricePerMember)}/HS · {p.studentsPerCrew || 15} HS/thợ
                    </option>
                  ))}
                </select>
              </FormField>
              <FormField label="Giá / thành viên (VNĐ) *" htmlFor="ct-price">
                <Input
                  id="ct-price"
                  type="number"
                  min={0}
                  step={1000}
                  required
                  value={cPricePerMember}
                  onChange={(e) => setCPricePerMember(Math.max(0, Number(e.target.value) || 0))}
                />
              </FormField>
              <FormField label="Ngày chụp" htmlFor="ct-date">
                <DatePicker
                  id="ct-date"
                  value={cShootDate}
                  onChange={(v) => setCShootDate(v || '')}
                  placeholder="Chọn ngày chụp"
                />
              </FormField>
              <FormField label="Địa điểm (Không bắt buộc)" htmlFor="ct-loc">
                <Input
                  id="ct-loc"
                  value={cLocation}
                  onChange={(e) => setCLocation(e.target.value)}
                />
              </FormField>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Sĩ số
            </p>
            <div className="grid grid-cols-3 gap-3">
              <FormField label="Tổng sĩ số *" htmlFor="ct-total">
                <Input
                  id="ct-total"
                  type="number"
                  min={1}
                  required
                  value={cTotal}
                  onChange={(e) => {
                    const nextTotal = Math.max(1, Number(e.target.value) || 1);
                    setCTotal(nextTotal);
                    setCPhotographerCount(
                      Math.max(1, Math.ceil(nextTotal / Math.max(1, studentsPerCrew))),
                    );
                  }}
                />
              </FormField>
              <FormField label="Nam *" htmlFor="ct-male">
                <Input
                  id="ct-male"
                  type="number"
                  min={0}
                  value={cMale}
                  onChange={(e) => setCMale(Math.max(0, Number(e.target.value) || 0))}
                />
              </FormField>
              <FormField label="Nữ *" htmlFor="ct-female">
                <Input
                  id="ct-female"
                  type="number"
                  min={0}
                  value={cFemale}
                  onChange={(e) => setCFemale(Math.max(0, Number(e.target.value) || 0))}
                />
              </FormField>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Dịch vụ thêm
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setCExtras((prev) => [...prev, { name: '', quantity: 1, unitPrice: 0, note: '' }])
                }
              >
                <Plus size={14} /> Thêm dịch vụ
              </Button>
            </div>
            {cExtras.map((extra, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center rounded-md border p-2">
                <Input
                  className="col-span-4"
                  placeholder="Tên dịch vụ"
                  value={extra.name}
                  onChange={(e) =>
                    setCExtras((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row)),
                    )
                  }
                />
                <Input
                  className="col-span-2"
                  type="number"
                  min={1}
                  placeholder="SL"
                  value={extra.quantity}
                  onChange={(e) =>
                    setCExtras((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, quantity: Number(e.target.value) || 1 } : row,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-3"
                  type="number"
                  min={0}
                  step={1000}
                  placeholder="Đơn giá"
                  value={extra.unitPrice}
                  onChange={(e) =>
                    setCExtras((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, unitPrice: Number(e.target.value) || 0 } : row,
                      ),
                    )
                  }
                />
                <Input
                  className="col-span-2"
                  placeholder="Ghi chú"
                  value={extra.note}
                  onChange={(e) =>
                    setCExtras((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, note: e.target.value } : row)),
                    )
                  }
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="col-span-1 text-destructive"
                  onClick={() => setCExtras((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Ekip
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-md border bg-muted/30 p-3 text-sm">
                <span className="block text-xs text-muted-foreground">Số thợ (hệ thống tính)</span>
                <strong className="block mt-1">{recommendedCrew} thợ</strong>
                <span className="text-[11px] text-muted-foreground">
                  {cTotal} HS ÷ {studentsPerCrew} HS/thợ → {recommendedCrew} thợ
                </span>
              </div>
              <div className="rounded-md border p-3 text-sm">
                <span className="block text-xs text-muted-foreground">Số thợ chụp *</span>
                <div className="mt-1 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCPhotographerCount((n) => Math.max(1, n - 1))}
                  >
                    −
                  </Button>
                  <strong className="w-8 text-center">{cPhotographerCount}</strong>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCPhotographerCount((n) => n + 1)}
                  >
                    +
                  </Button>
                </div>
              </div>
              <div className="rounded-md border p-3 text-sm">
                <span className="block text-xs text-muted-foreground">Số thợ quay</span>
                <div className="mt-1 flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCVideographerCount((n) => Math.max(0, n - 1))}
                  >
                    −
                  </Button>
                  <strong className="w-8 text-center">{cVideographerCount}</strong>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setCVideographerCount((n) => n + 1)}
                  >
                    +
                  </Button>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Thanh toán
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border bg-muted/30 p-3 text-sm">
                <span className="block text-xs text-muted-foreground">Tiền cọc (đợt 1)</span>
                <strong className="block mt-1">{money(contractDeposit)}</strong>
                <span className="text-[11px] text-muted-foreground">
                  {customer.depositDate
                    ? formatDate(customer.depositDate)
                    : 'Lấy từ giao dịch cọc của lớp'}
                </span>
              </div>
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <span className="block text-xs text-muted-foreground">Đợt 2 (còn lại)</span>
                <strong className="block mt-1 text-amber-600 dark:text-amber-400">
                  {money(contractRemaining)}
                </strong>
                <span className="text-[11px] text-muted-foreground">Tự tính = Tổng - tiền cọc</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <div className="text-sm">
              <span className="text-muted-foreground">
                {cTotal} × {money(cPricePerMember)}
                {extrasTotal > 0 ? ` + ${money(extrasTotal)}` : ''} ·{' '}
              </span>
              <strong>Tổng cộng: {money(contractTotal)}</strong>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setContractModalOpen(false)}>
                Huỷ
              </Button>
              <Button type="submit" disabled={busy}>
                <FileText size={14} /> Tạo hợp đồng
              </Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal: View & Print / Export Contract */}
      <Modal
        open={contractViewOpen && !!customer.contractData}
        onOpenChange={setContractViewOpen}
        title={`Hợp đồng · ${customer.className} ${customer.school ? `— ${customer.school}` : ''}`}
        size="lg"
      >
        {customer.contractData && (
          <div className="max-h-[82vh] overflow-y-auto pr-1">
            <ClassContractDocument customer={customer} contract={customer.contractData} />
          </div>
        )}
      </Modal>
    </div>
  );
};

export default CustomerDetailPage;
