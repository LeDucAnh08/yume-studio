import { integer, readSql, SqlProblem, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import {
  adminOrStaffDashboardDto,
  dashboardMetrics,
  dashboardRange,
  dashboardUsersDto,
  financeBusinessRowDto,
  financeCashRowDto,
  financeReportDto,
  inventoryReportDto,
  inventoryReportRowDto,
  photographerDashboard,
  type DashboardMetric,
  type DashboardOrder,
  type DashboardPeriod,
} from './analytics.dto';
import {
  countDashboardClasses,
  countDashboardSchedules,
  externalBookingOrderId,
  externalCostumeId,
  externalFinanceOrderReferenceId,
  externalFinanceTransactionId,
  findAcceptedYearbookAndRentalOrderIds,
  findCostumeInventoryForReport,
  findDashboardTransactions,
  findFinanceReportTransactions,
  findReservationsForInventoryReport,
  findUnknownScheduleCostumes,
  findUpcomingDashboardSchedules,
  findUserDashboardCounts,
  findUserMonthlyCounts,
  resolveAnalyticsUserId,
} from './analytics.repository';
import {
  DAY,
  dayString,
  netRental,
  rentalCashRoundingSurplus,
  rentalCharge,
} from '../rentals/rentals.dto';
import { loadRental } from '../rentals/rentals.service';
import { shootRows } from '../shootFeed/shootFeed.service';
import { scheduleDto } from '../staff/staffSchedules.service';
import { yearbookCashRoundingSurplus } from '../yearbook/yearbook.dto';
import {
  loadYearbook,
  yearbookChanges,
  yearbookPayments,
  yearbookQuote,
} from '../yearbook/yearbook.repository';

const VN = 25200000;

/** Validate định dạng YYYY-MM-DD (giờ VN) và giới hạn 1–366 ngày để tạo khoảng ngày báo cáo. */
export function analyticsRange(from: unknown, to: unknown, now = new Date()) {
  const today = dayString(now),
    parse = (value: unknown, fallback: string) => {
      const text = value === undefined ? fallback : value;
      if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text))
        throw new SqlProblem(400, 'Ngày phải theo định dạng YYYY-MM-DD.');
      const date = new Date(text + 'T00:00:00+07:00');
      if (!Number.isFinite(+date) || dayString(date) !== text)
        throw new SqlProblem(400, 'Ngày không hợp lệ.');
      return date;
    };
  const start = parse(from, today.slice(0, 8) + '01'),
    end = parse(to, today),
    days = (+end - +start) / DAY + 1;
  if (days < 1 || days > 366) throw new SqlProblem(400, 'Khoảng báo cáo phải từ 1 đến 366 ngày.');
  return {
    from: dayString(start),
    to: dayString(end),
    start,
    end,
    until: new Date(+end + DAY),
    days,
  };
}

/** Tính số liệu tăng trưởng user cùng kỳ tháng trước và 6 tháng gần nhất cho dashboard admin. */
export async function sqlDashboardUsers(unit: SqlUnit, now = new Date()) {
  const local = new Date(+now + VN),
    start = (offset: number) =>
      new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + offset, 1) - VN),
    currentStart = start(0),
    previousStart = start(-1),
    previousEnd = new Date(Math.min(+currentStart, +previousStart + +now - +currentStart));
  const counts = await findUserDashboardCounts(unit, currentStart, now, previousStart, previousEnd);
  const monthly = await findUserMonthlyCounts(unit, start(-5), now);
  return dashboardUsersDto({
    now,
    currentStart,
    previousStart,
    previousEnd,
    counts: counts!,
    monthly,
    monthStart: start,
  });
}

/** Tổng hợp công nợ, giá trị dịch vụ và hoàn tiền từ các đơn yearbook và rental đã chấp nhận quote. */
async function businessRows(unit: SqlUnit) {
  const ids = await findAcceptedYearbookAndRentalOrderIds(unit),
    result: Record<string, any>[] = [];
  for (const item of ids) {
    let fee: number,
      target: number,
      net: number,
      security = 0,
      pending = false,
      canRefund = false,
      valueAt: any,
      status: string,
      service: string,
      id: string,
      cancelled = false,
      roundingSurplus = 0;
    if (item.service_type === 'yearbook') {
      const row = await loadYearbook(unit, String(item.id)),
        quote = await yearbookQuote(unit, String(item.id)),
        payments = await yearbookPayments(unit, String(item.id)),
        changes = await yearbookChanges(unit, String(item.id));
      const change = changes.current;
      fee =
        change?.status === 'applied' && change.finalPayable !== undefined
          ? change.finalPayable
          : quote.current?.total || 0;
      target = fee;
      net = payments.netReceived;
      canRefund = change?.status === 'applied';
      status = row.lifecycle;
      cancelled = status === 'cancelled';
      roundingSurplus = yearbookCashRoundingSurplus({
        entries: payments.entries,
        quote: quote.current,
        quoteHistory: quote.history,
        payable: target,
        cancelledOrExpired: cancelled || row.package_reservation_status === 'expired',
      });
      valueAt = cancelled ? change?.accepted_at : row.accepted_at;
      service = 'photography';
      id = await externalBookingOrderId(unit, item.id);
    } else {
      const row = await loadRental(unit, String(item.id));
      status = row.status;
      cancelled = status === 'cancelled';
      fee = cancelled
        ? Number(row.change?.finalFee || 0)
        : row.settlement?.acceptedAt
          ? row.settlement.total
          : row.quote.fee;
      net = netRental(row);
      target = cancelled ? fee : row.returnedAt ? fee : rentalCharge(row.quote);
      security =
        cancelled || row.returnedAt || row.quote.depositKind === 'advance' ? 0 : row.quote.deposit;
      pending = !!row.returnedAt && !row.settlement?.acceptedAt;
      canRefund = cancelled || !!row.settlement?.acceptedAt;
      roundingSurplus = rentalCashRoundingSurplus(row, target);
      valueAt = cancelled ? row.change?.acceptedAt : row.settlement?.acceptedAt;
      service = 'rental';
      id = row._id;
    }
    result.push(
      financeBusinessRowDto({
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
        roundingSurplus,
      }),
    );
  }
  return result;
}

/** Validate query filter và lấy dữ liệu dashboard công việc, lịch chụp cho photographer. */
export async function getPhotographerDashboardData(user: SqlActor, query: Record<string, any>) {
  const period = String(query.period || 'month'),
    service = String(query.service || ''),
    metric = query.metric === undefined ? undefined : String(query.metric);
  if (
    !['month', 'previous', 'quarter', 'year'].includes(period) ||
    !['', 'concept', 'yearbook'].includes(service) ||
    (metric && !(dashboardMetrics as readonly string[]).includes(metric))
  )
    throw new SqlProblem(400, 'Bộ lọc thống kê không hợp lệ.');
  const page = integer(query.page ?? 1, 'Trang', 1, 100000),
    group = integer(query.group ?? 0, 'Nhóm', 0, 4),
    now = Date.now(),
    range = dashboardRange(period as DashboardPeriod, now);
  const rows = await readSql((unit) => shootRows(unit, user, service, true, '', 1, 20, range));
  return photographerDashboard(
    rows.data as DashboardOrder[],
    period as DashboardPeriod,
    now,
    metric as DashboardMetric | undefined,
    group,
    page,
  );
}

/** Lấy dữ liệu dashboard thu chi, lớp học và lịch chụp cho admin hoặc staff (hỗ trợ lọc theo userId). */
export async function getAdminOrStaffDashboard(user: SqlActor, query: Record<string, any>) {
  const admin = user.roles.some((role) => role === 1),
    months = integer(query.months ?? 12, 'Số tháng', 1, 24),
    now = new Date(),
    local = new Date(+now + VN);
  const start = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - months, local.getUTCDate()) - VN,
    ),
    until = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1) - VN,
    );
  return readSql(async (unit) => {
    const selected = admin
      ? query.userId
        ? await resolveAnalyticsUserId(unit, query.userId)
        : null
      : user.sqlId;
    const rows = await findDashboardTransactions(unit, start, until, selected);
    const classes = await countDashboardClasses(unit, start, until, selected);
    const count = await countDashboardSchedules(unit, dayString(start), dayString(until), selected);
    const upcoming = await findUpcomingDashboardSchedules(unit, dayString(now), selected);
    return adminOrStaffDashboardDto({
      rows,
      customerCount: Number(classes!.count),
      scheduleCount: Number(count!.count),
      upcomingSchedules: await Promise.all(upcoming.map((row) => scheduleDto(unit, row))),
      ...(admin ? { users: await sqlDashboardUsers(unit, now) } : {}),
    });
  });
}

/** Tạo báo cáo tài chính gồm dòng tiền, snapshot công nợ, giá trị đã chấp nhận trong kỳ và danh sách phân trang. */
export async function getFinanceReport(query: Record<string, any>) {
  const range = analyticsRange(query.from, query.to),
    page = integer(query.page ?? 1, 'Trang', 1, 100000),
    view = String(query.view || 'cash'),
    service = String(query.service || 'all');
  if (
    !['cash', 'agreed', 'due', 'refund'].includes(view) ||
    !['all', 'photography', 'rental', 'unclassified'].includes(service)
  )
    throw new SqlProblem(400, 'Bộ lọc báo cáo không hợp lệ.');
  const result = await readSql(async (unit) => {
    const cashRaw = await findFinanceReportTransactions(unit, range.start, range.until);
    const cashRows = await Promise.all(
      cashRaw.map(async (row) =>
        financeCashRowDto(
          await externalFinanceTransactionId(unit, row.id),
          row,
          row.order_id && row.service_type !== 'concept'
            ? await externalFinanceOrderReferenceId(unit, row.order_id, row.service_type)
            : undefined,
        ),
      ),
    );
    const cash = [...new Set(cashRows.map((row) => row.service))].map((name) => ({
      _id: name,
      count: cashRows.filter((row) => row.service === name).length,
      income: cashRows
        .filter((row) => row.service === name && row.type === 'income')
        .reduce((sum, row) => sum + row.amount, 0),
      expense: cashRows
        .filter((row) => row.service === name && row.type === 'expense')
        .reduce((sum, row) => sum + row.amount, 0),
    }));
    const business = await businessRows(unit),
      inPeriod = (row: any) =>
        row.valueAt &&
        +new Date(row.valueAt) >= +range.start &&
        +new Date(row.valueAt) < +range.until;
    const snapshot = ['photography', 'rental']
      .filter((name) => business.some((row) => row.service === name))
      .map((name) => {
        const rows = business.filter((row) => row.service === name);
        return {
          _id: name,
          count: rows.length,
          ...Object.fromEntries(
            ['agreedValue', 'due', 'refundDue', 'depositHeld', 'unsettledSurplus'].map((key) => [
              key,
              rows.reduce((sum, row) => sum + row[key === 'agreedValue' ? 'fee' : key], 0),
            ]),
          ),
        };
      });
    const accepted = ['photography', 'rental']
      .filter((name) => business.some((row) => row.service === name && inPeriod(row)))
      .map((name) => {
        const rows = business.filter((row) => row.service === name && inPeriod(row));
        return {
          _id: name,
          count: rows.length,
          serviceValue: rows
            .filter((row) => row.valueKind === 'service')
            .reduce((sum, row) => sum + row.fee, 0),
          cancellationValue: rows
            .filter((row) => row.valueKind === 'cancellation')
            .reduce((sum, row) => sum + row.fee, 0),
        };
      });
    const rows = (
      view === 'cash'
        ? cashRows
        : business.filter((row) =>
            view === 'agreed' ? inPeriod(row) : view === 'due' ? row.due > 0 : row.refundDue > 0,
          )
    ).filter((row) => service === 'all' || row.service === service);
    if (view !== 'cash')
      rows.sort((a: any, b: any) =>
        view === 'agreed'
          ? +new Date(b.valueAt || 0) - +new Date(a.valueAt || 0)
          : view === 'due'
            ? b.due - a.due
            : b.refundDue - a.refundDue,
      );
    return {
      cash,
      snapshot,
      accepted,
      rows: rows.slice((page - 1) * 20, page * 20),
      total: rows.length,
    };
  });
  return financeReportDto({
    range,
    cash: result.cash,
    snapshot: result.snapshot,
    accepted: result.accepted,
    rows: result.rows,
    view,
    service,
    page,
    total: result.total,
  });
}

/** Tính toán công suất sử dụng, ngày quá tải và tồn kho trang phục theo khoảng ngày. */
export async function getInventoryReport(query: Record<string, any>) {
  const range = analyticsRange(query.from, query.to),
    page = integer(query.page ?? 1, 'Trang', 1, 100000),
    q = String(query.q || '');
  if (q.length > 100) throw new SqlProblem(400, 'Tên mẫu tìm kiếm không hợp lệ.');
  const result = await readSql(async (unit) => {
    const costumes = await findCostumeInventoryForReport(unit, q.trim());
    const rows = new Map<string, { row: Record<string, any>; days: number[] }>(),
      rowFor = (id: string, name: string, size: string) => {
        const key = id + ':' + size;
        if (!rows.has(key))
          rows.set(key, {
            row: {
              costumeSqlId: id,
              name,
              size,
              good: 0,
              photographyDays: 0,
              rentalDays: 0,
              peak: 0,
              overCapacityDays: 0,
              unknownSchedules: 0,
              invalidIntervals: 0,
              utilization: null,
              missingCostume: false,
            },
            days: Array(range.days).fill(0),
          });
        return rows.get(key)!;
      };
    for (const costume of costumes)
      if (costume.size) {
        const entry = rowFor(String(costume.id), costume.name, costume.size);
        if (costume.condition === 'good') entry.row.good += Number(costume.quantity);
      }
    const reservations = await findReservationsForInventoryReport(unit, q.trim());
    const overdue = new Set<string>();
    for (const reservation of reservations) {
      const rental = reservation.phase === 'rental',
        historical = rental && ['returned', 'completed'].includes(reservation.rental_status),
        late =
          rental &&
          reservation.rental_status === 'checked_out' &&
          reservation.return_date < dayString(new Date());
      const receive = historical ? dayString(reservation.checked_out_at) : reservation.receive_date,
        returned = historical
          ? dayString(reservation.returned_at)
          : late
            ? range.to
            : reservation.return_date;
      const first = Math.max(0, (+new Date(receive + 'T00:00:00+07:00') - +range.start) / DAY),
        last = Math.min(
          range.days - 1,
          (+new Date(returned + 'T00:00:00+07:00') - +range.start) / DAY,
        );
      if (last < first) continue;
      const entry = rowFor(String(reservation.costume_id), reservation.name, reservation.size),
        quantity = integer(reservation.quantity);
      entry.row[rental ? 'rentalDays' : 'photographyDays'] += quantity * (last - first + 1);
      for (let index = first; index <= last; index++) entry.days[index] += quantity;
      if (late) overdue.add(String(reservation.order_id));
    }
    const unknown = await findUnknownScheduleCostumes(unit, range.from, range.to, q.trim());
    for (const item of unknown)
      if (![...rows.values()].some((value) => value.row.costumeSqlId === String(item.costume_id))) {
        const costume = costumes.find((c) => String(c.id) === String(item.costume_id));
        rowFor(String(item.costume_id), costume?.name || 'Mẫu không còn trong kho', 'Chưa rõ size');
      }
    const data: Record<string, any>[] = [];
    for (const entry of rows.values()) {
      const row = entry.row;
      row.unknownSchedules = Number(
        unknown.find((item) => String(item.costume_id) === row.costumeSqlId)?.count || 0,
      );
      row.peak = Math.max(...entry.days);
      row.overCapacityDays = entry.days.filter((count) => count > row.good).length;
      row.utilization =
        row.good && !row.unknownSchedules
          ? ((row.photographyDays + row.rentalDays) / (row.good * range.days)) * 100
          : null;
      data.push(inventoryReportRowDto(await externalCostumeId(unit, row.costumeSqlId), row));
    }
    data.sort(
      (a, b) =>
        b.overCapacityDays - a.overCapacityDays ||
        b.peak - a.peak ||
        a.name.localeCompare(b.name, 'vi') ||
        a.size.localeCompare(b.size),
    );
    return {
      rows: data.slice((page - 1) * 20, page * 20),
      total: data.length,
      summary: {
        good: data.reduce((sum, row) => sum + row.good, 0),
        photographyDays: data.reduce((sum, row) => sum + row.photographyDays, 0),
        rentalDays: data.reduce((sum, row) => sum + row.rentalDays, 0),
        conflictRows: data.filter((row) => row.overCapacityDays > 0).length,
        unknownSchedules: unknown.reduce((sum, row) => sum + Number(row.count), 0),
        missingCostumes: 0,
        invalidIntervals: 0,
        overdueOrders: overdue.size,
      },
    };
  });
  return inventoryReportDto({
    range,
    rows: result.rows,
    summary: result.summary,
    page,
    total: result.total,
  });
}
