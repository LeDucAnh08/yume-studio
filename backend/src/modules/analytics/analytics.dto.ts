import { integer } from '../../mysql/database';

const VN = 25200000;

/** Lấy khung giờ chụp của đơn hàng nếu có. */
const bookingShootWindow = (row: DashboardOrder) => row.shootWindow || null;

export const dashboardMetrics = [
  'shoots',
  'upcoming',
  'editing',
  'review',
  'completed',
  'overdue',
  'group',
] as const;
export type DashboardMetric = (typeof dashboardMetrics)[number];
export type DashboardPeriod = 'month' | 'previous' | 'quarter' | 'year';
export interface DashboardOrder {
  _id: string;
  service: 'concept' | 'yearbook';
  title: string;
  packageName: string;
  stage: string;
  role: 'lead' | 'support' | 'editor';
  shootDate: Date | string;
  startTime?: string;
  endTime?: string;
  shootWindow?: { startAt: string | Date; endAt: string | Date } | null;
  actualShoot: boolean;
  location?: string;
  deadline?: Date | string | null;
  completedAt?: Date | string | null;
  acceptedAt?: Date | string | null;
  albumStatus?: string;
}

/** Định dạng giá trị thời gian thành chuỗi ngày YYYY-MM-DD theo giờ Việt Nam. */
export const vietnamDay = (value: Date | string | number | null | undefined) => {
  const date = value == null ? new Date(NaN) : new Date(value);
  return Number.isFinite(+date)
    ? new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date)
    : '';
};

/** Tính khoảng ngày (from/to và start/end theo giờ VN) cho kỳ thống kê dashboard. */
export function dashboardRange(period: DashboardPeriod, now: number) {
  const [year, month] = vietnamDay(now).split('-').map(Number);
  const firstMonth =
    period === 'year'
      ? 0
      : period === 'quarter'
        ? Math.floor((month - 1) / 3) * 3
        : period === 'previous'
          ? month - 2
          : month - 1;
  const count = period === 'year' ? 12 : period === 'quarter' ? 3 : 1;
  const from = new Date(Date.UTC(year, firstMonth, 1)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(year, firstMonth + count, 0)).toISOString().slice(0, 10);
  return {
    from,
    to,
    start: new Date(from + 'T00:00:00+07:00'),
    end: new Date(Date.parse(to + 'T00:00:00+07:00') + 86400000),
  };
}

/** Tổng hợp số đếm, chart, việc ưu tiên và danh sách chi tiết phân trang cho dashboard photographer. */
export function photographerDashboard(
  rows: DashboardOrder[],
  period: DashboardPeriod,
  now: number,
  metric?: DashboardMetric,
  group = 0,
  page = 1,
) {
  const range = dashboardRange(period, now),
    today = vietnamDay(now);
  const within = (value: Date | string | null | undefined) => {
    const day = vietnamDay(value);
    return !!day && day >= range.from && day <= range.to;
  };
  const active = rows.filter((row) => !['cancelled', 'rejected'].includes(row.stage));
  const pool = active.filter((row) => within(row.shootDate));
  const windows = new Map(
    active.map((row) => [
      row.service + ':' + row._id,
      row.service === 'yearbook' ? bookingShootWindow(row) : row.shootWindow,
    ]),
  );
  const windowFor = (row: DashboardOrder) => windows.get(row.service + ':' + row._id);
  const isReview = (row: DashboardOrder) =>
    row.service === 'concept'
      ? row.albumStatus === 'delivered'
      : row.stage === 'delivered' && !row.acceptedAt;
  const editing = pool.filter((row) => row.stage === 'editing' && !isReview(row));
  const shoots = pool.filter(
    (row) =>
      row.actualShoot &&
      row.role !== 'editor' &&
      !['pending', 'awaiting_confirmation'].includes(row.stage),
  );
  const upcoming = shoots.filter((row) => {
    const start = Date.parse(String(windowFor(row)?.startAt || ''));
    return (
      start >= now && start < now + 7 * 86400000 && ['confirmed', 'active'].includes(row.stage)
    );
  });
  const overdue = editing.filter((row) => {
    const day = vietnamDay(row.deadline);
    return day && day < today;
  });
  const sets = {
    shoots,
    upcoming,
    editing,
    review: pool.filter(isReview),
    completed: active.filter((row) => row.stage === 'completed' && within(row.completedAt)),
    overdue,
  };
  const bucketCount =
    period === 'year' ? 4 : period === 'quarter' ? 3 : Math.ceil(Number(range.to.slice(8)) / 7);
  const chart = Array.from({ length: bucketCount }, (_, index) => ({
    key: String(index),
    label:
      period === 'year'
        ? `Quý ${index + 1}`
        : period === 'quarter'
          ? `Tháng ${Number(range.from.slice(5, 7)) + index}`
          : `${index * 7 + 1}–${Math.min(index * 7 + 7, Number(range.to.slice(8)))}`,
    concept: 0,
    yearbook: 0,
  }));
  const groupOf = (row: DashboardOrder) => {
    const day = vietnamDay(row.shootDate);
    return period === 'year'
      ? Math.floor((Number(day.slice(5, 7)) - 1) / 3)
      : period === 'quarter'
        ? Number(day.slice(5, 7)) - Number(range.from.slice(5, 7))
        : Math.floor((Number(day.slice(8)) - 1) / 7);
  };
  shoots.forEach((row) => {
    chart[groupOf(row)][row.service]++;
  });
  const publicRow = (row: DashboardOrder) => ({
    _id: row._id,
    service: row.service,
    title: row.title || row.packageName,
    packageName: row.packageName,
    stage: row.stage,
    role: row.role,
    shootDate: row.shootDate,
    startTime: row.startTime,
    endTime: row.endTime,
    deadline: row.deadline || null,
    location: row.location || '',
    shootWindow: windowFor(row) || null,
  });
  const priority = [...editing].sort(
    (a, b) =>
      (vietnamDay(a.deadline) || '9999').localeCompare(vietnamDay(b.deadline) || '9999') ||
      a._id.localeCompare(b._id),
  );
  const selected =
    metric === 'group'
      ? shoots.filter((row) => groupOf(row) === group)
      : metric
        ? sets[metric]
        : [];
  const sorted =
    metric === 'overdue' || metric === 'editing'
      ? [...selected].sort(
          (a, b) =>
            (vietnamDay(a.deadline) || '9999').localeCompare(vietnamDay(b.deadline) || '9999') ||
            a._id.localeCompare(b._id),
        )
      : [...selected].sort(
          (a, b) =>
            Date.parse(String(a.shootDate)) - Date.parse(String(b.shootDate)) ||
            (a.startTime || '').localeCompare(b.startTime || '') ||
            a._id.localeCompare(b._id),
        );
  const midnight = Date.parse(today + 'T00:00:00+07:00') + 86400000;
  const changes = active
    .flatMap((row) => {
      const window = windowFor(row);
      return [
        Date.parse(String(window?.startAt || '')),
        Date.parse(String(window?.endAt || '')),
        Date.parse(String(window?.startAt || '')) - 7 * 86400000 + 1,
      ];
    })
    .filter((time) => time > now);
  return {
    from: range.from,
    to: range.to,
    now: new Date(now).toISOString(),
    nextRefreshAt: new Date(Math.min(midnight, ...changes)).toISOString(),
    counts: Object.fromEntries(Object.entries(sets).map(([key, value]) => [key, value.length])),
    breakdown: {
      concept: shoots.filter((row) => row.service === 'concept').length,
      yearbook: shoots.filter((row) => row.service === 'yearbook').length,
    },
    chart,
    priority: priority.slice(0, 3).map(publicRow),
    ...(metric
      ? {
          detail: {
            rows: sorted.slice((page - 1) * 20, page * 20).map(publicRow),
            total: selected.length,
            page,
            limit: 20,
          },
        }
      : {}),
  };
}

/** Tạo DTO thống kê tăng trưởng tài khoản người dùng theo kỳ và 6 tháng gần nhất. */
export function dashboardUsersDto(params: {
  now: Date;
  currentStart: Date;
  previousStart: Date;
  previousEnd: Date;
  counts: Record<string, any>;
  monthly: Record<string, any>[];
  monthStart: (offset: number) => Date;
}) {
  const { now, currentStart, previousStart, previousEnd, counts, monthly, monthStart } = params;
  const current = Number(counts.current || 0);
  const previous = Number(counts.previous || 0);
  return {
    asOf: now.toISOString(),
    total: Number(counts.total),
    current,
    previous,
    difference: current - previous,
    percent: previous ? Math.round(((current - previous) / previous) * 1000) / 10 : null,
    currentFrom: currentStart.toISOString(),
    previousFrom: previousStart.toISOString(),
    previousTo: previousEnd.toISOString(),
    monthly: Array.from({ length: 6 }, (_, index) => {
      const label = new Date(+monthStart(index - 5) + VN).toISOString().slice(0, 7);
      return { label, count: Number(monthly.find((row) => row.label === label)?.count || 0) };
    }),
  };
}

/** Tạo DTO dashboard tổng hợp thu chi theo ngày, số lớp, lịch chụp và tăng trưởng user. */
export function adminOrStaffDashboardDto(params: {
  rows: Record<string, any>[];
  customerCount: number;
  scheduleCount: number;
  upcomingSchedules: any[];
  users?: ReturnType<typeof dashboardUsersDto>;
}) {
  const { rows, customerCount, scheduleCount, upcomingSchedules, users } = params;
  const income = rows
      .filter((row) => row.type === 'income')
      .reduce((sum, row) => sum + integer(row.amount), 0),
    expense = rows
      .filter((row) => row.type === 'expense')
      .reduce((sum, row) => sum + integer(row.amount), 0);
  const daily = [...new Set(rows.map((row) => row.label))].map((label) => ({
    label,
    income: integer(rows.find((row) => row.label === label && row.type === 'income')?.amount || 0),
    expense: integer(
      rows.find((row) => row.label === label && row.type === 'expense')?.amount || 0,
    ),
  }));
  return {
    totals: { income, expense, profit: income - expense },
    daily,
    customerCount,
    scheduleCount,
    showSchedules: true,
    upcomingSchedules,
    ...(users ? { users } : {}),
  };
}

/** Chuyển đổi một giao dịch dòng tiền thành DTO hiển thị trong báo cáo tài chính. */
export function financeCashRowDto(
  externalId: string,
  row: Record<string, any>,
  referenceId: string | undefined,
) {
  return {
    _id: externalId,
    date: row.transaction_at,
    type: row.type,
    amount: integer(row.amount),
    service:
      row.service_type === 'yearbook'
        ? 'photography'
        : row.service_type === 'rental'
          ? 'rental'
          : 'unclassified',
    referenceId,
  };
}

/** Tạo DTO công nợ và giá trị dịch vụ của một đơn hàng trong báo cáo tài chính. */
export function financeBusinessRowDto(params: {
  id: string;
  service: string;
  status: string;
  fee: number;
  net: number;
  target: number;
  security: number;
  pending: boolean;
  canRefund: boolean;
  valueAt: any;
  cancelled: boolean;
  roundingSurplus?: number;
}) {
  const {
    id,
    service,
    status,
    fee,
    net,
    target,
    security,
    pending,
    canRefund,
    valueAt,
    cancelled,
    roundingSurplus = 0,
  } = params;
  return {
    _id: id,
    referenceId: id,
    service,
    status,
    fee,
    netReceived: net,
    target,
    due: Math.max(0, target - net),
    refundDue: canRefund ? Math.max(0, net - target - roundingSurplus) : 0,
    depositHeld: Math.min(security, Math.max(0, net)),
    unsettledSurplus: pending ? Math.max(0, net - fee - roundingSurplus) : 0,
    valueAt,
    valueKind: cancelled ? 'cancellation' : 'service',
  };
}

/** Tạo DTO phản hồi gồm số liệu tổng hợp, danh sách dòng và pagination cho báo cáo tài chính. */
export function financeReportDto(params: {
  range: { from: string; to: string; days: number };
  cash: any[];
  snapshot: any[];
  accepted: any[];
  rows: any[];
  view: string;
  service: string;
  page: number;
  total: number;
}) {
  const { range, cash, snapshot, accepted, rows, view, service, page, total } = params;
  return {
    data: {
      range: { from: range.from, to: range.to, days: range.days },
      generatedAt: new Date(),
      cash,
      snapshot,
      accepted,
      rows,
      view,
      service,
    },
    pagination: { page, limit: 20, total },
  };
}

/** Tạo DTO một dòng báo cáo tồn kho trang phục, ẩn costumeSqlId nội bộ và gắn costumeId công khai. */
export function inventoryReportRowDto(costumeId: string, row: Record<string, any>) {
  const { costumeSqlId: _costumeSqlId, ...publicRow } = row;
  return {
    ...publicRow,
    costumeId,
  };
}

/** Tạo DTO phản hồi gồm danh sách chi tiết, tổng hợp summary và pagination cho báo cáo tồn kho. */
export function inventoryReportDto(params: {
  range: { from: string; to: string; days: number };
  rows: any[];
  summary: Record<string, number>;
  page: number;
  total: number;
}) {
  const { range, rows, summary, page, total } = params;
  return {
    data: {
      range: { from: range.from, to: range.to, days: range.days },
      generatedAt: new Date(),
      rows,
      summary,
    },
    pagination: { page, limit: 20, total },
  };
}
