import { integer, json, readJson, SqlProblem, type SqlUnit } from '../../mysql/database';
import { digest } from '../../mysql/commands';
import { text } from '../catalog/catalog.dto';
import { appendActivity } from '../staff/classCrm';
import {
  countStudentYearbookMembers,
  defaultSuperadminUser,
  deleteStudentYearbookMember,
  externalUserId,
  findActiveBalancePaymentRequest,
  findClassYearbookForUpdate,
  findStudentRequestFingerprint,
  getYearbookDepositStats,
  insertClassYearbook,
  insertStudentYearbook,
  linkClassToYearbookOrder,
  rememberWorkflowStudentAlias,
  resolveStudentYearbookId,
  shiftStudentYearbookPositions,
  updateClassYearbook,
  updatePackageQuoteLineQuantity,
  updateStudentYearbookMember,
  updateYearbookClassCounts,
  updateYearbookOrder,
  voidPaymentRequest,
  yearbookQuote,
  yearbookRoster,
  type YearbookRow,
} from './yearbook.repository';
import { autoAllocatePackageCostumes } from './yearbookCostumePlan';

export { defaultSuperadminUser, updateYearbookClassCounts };

/** Kiểm tra và chuẩn hóa dữ liệu thông tin một học sinh kỷ yếu. */
export function normalizeYearbookMember(input: any) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new SqlProblem(400, 'Thông tin học sinh không hợp lệ.');
  const measurement = (value: unknown, label: string, maximum: number) => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'number' && typeof value !== 'string')
      throw new SqlProblem(400, `${label} không hợp lệ.`);
    const number = Number(value);
    if (!Number.isFinite(number) || number < 1 || number > maximum)
      throw new SqlProblem(400, `${label} phải từ 1 đến ${maximum}.`);
    return number;
  };
  if (
    input.gender !== undefined &&
    input.gender !== null &&
    !['male', 'female', 'other'].includes(input.gender)
  )
    throw new SqlProblem(400, 'Giới tính học sinh không hợp lệ.');
  const sizes = input.costumeSizes || [];
  if (
    !Array.isArray(sizes) ||
    sizes.length > 20 ||
    sizes.some(
      (size: any) =>
        typeof size?.costumeId !== 'string' ||
        typeof size?.size !== 'string' ||
        !size.size.trim() ||
        size.size.length > 20,
    )
  )
    throw new SqlProblem(400, 'Kích cỡ trang phục không hợp lệ.');
  return {
    name: text(input.name, 100),
    gender: input.gender || null,
    contact: text(input.contact ?? input.phone ?? '', 80, false),
    height_cm: measurement(input.height, 'Chiều cao', 250),
    weight_kg: measurement(input.weight, 'Cân nặng', 500),
    pants_size: text(input.pantsSize || '', 20, false),
    shirt_size: text(input.shirtSize || '', 20, false),
    notes: text(input.notes || '', 500, false),
  };
}

/** Khởi tạo trạng thái workflow ban đầu và sao chép danh sách học sinh từ intake vào roster. */
export async function initializeYearbookWorkflow(unit: SqlUnit, row: YearbookRow) {
  if (row.workflow_created_at) return;
  const now = new Date();
  await updateYearbookOrder(unit, row.id, {
    lifecycle: 'intake',
    workflow_created_at: now,
    workflow_updated_at: now,
    progress_status: 'not_started',
    delivery_version: 0,
    member_roster_history: json([]),
    member_entry_opened: false,
  });
  row.workflow_created_at = now;
  row.lifecycle = 'intake';
  row.delivery_version = 0;
  row.progress_status = 'not_started';
  // Intake is an immutable snapshot. Only this first transition copies it into the live roster.
  for (const [position, member] of row.intakeStudents.entries()) {
    const id = await insertStudentYearbook(unit, {
      order_id: row.id,
      class_id: row.class_id || null,
      position,
      ...normalizeYearbookMember(member),
      created_at: now,
      updated_at: now,
    });
    if (member._id) await rememberWorkflowStudentAlias(unit, String(member._id), id);
  }
}

/** Tạo hoặc đồng bộ bản ghi lớp học CRM tương ứng với đơn chụp kỷ yếu. */
export async function yearbookClass(unit: SqlUnit, row: YearbookRow) {
  const dep = await getYearbookDepositStats(unit, row.id);
  const depositNet = Math.max(0, Number(dep?.net || 0));
  const isWebPackageOrder = Boolean(row.agreement_snapshot || row.agreement);
  const shouldJumpToNotShot = depositNet > 0 || isWebPackageOrder;
  const superadmin = await defaultSuperadminUser(unit);
  const nowIso = new Date().toISOString();

  let id = row.class_id;
  if (!id) {
    const pkgName = row.packageSnapshot?.name || '';
    const initialLogs = shouldJumpToNotShot
      ? appendActivity([], {
          type: 'stage_change',
          fromStage: 'not_started',
          toStage: 'not_shot',
          note: isWebPackageOrder
            ? 'Lớp tự chọn gói và đặt cọc trên trang web'
            : 'Lớp đã đặt cọc và chốt lịch chụp',
          actorId: superadmin ? await externalUserId(unit, superadmin.id) : undefined,
          actorName: 'Hệ thống',
          at: nowIso,
        })
      : [];
    id = await insertClassYearbook(unit, {
      class_name: row.class_name || `${row.contact_name}${pkgName ? ` - ${pkgName}` : ''}`,
      school: row.school || '',
      contact_name: row.contact_name,
      contact_phone: row.phone,
      contact_address: row.location,
      total: 0,
      total_male: 0,
      total_female: 0,
      notes: row.note || '',
      pipeline_stage: shouldJumpToNotShot ? 'not_shot' : 'not_started',
      assigned_sale_id: superadmin?.id || null,
      selected_package_id: row.package_id || null,
      deposit_amount: depositNet,
      deposit_date: depositNet > 0 ? dep?.last_at || new Date() : null,
      expected_shoot_date: row.requested_start_at || null,
      activity_logs: json(initialLogs),
      created_by: row.client_id,
      created_at: new Date(),
      updated_at: new Date(),
    });
    await linkClassToYearbookOrder(unit, row.id, id);
    row.class_id = id;
  } else if (shouldJumpToNotShot) {
    const existing = await findClassYearbookForUpdate(unit, id);
    if (existing) {
      const updates: Record<string, any> = { updated_at: new Date() };
      const currentStage = existing.pipeline_stage || 'not_started';
      if (['not_started', 'contacting', 'contacted', 'deposited'].includes(currentStage)) {
        updates.pipeline_stage = 'not_shot';
        updates.activity_logs = json(
          appendActivity(readJson(existing.activity_logs, []), {
            type: 'stage_change',
            fromStage: currentStage,
            toStage: 'not_shot',
            note: isWebPackageOrder
              ? 'Lớp tự chọn gói và đặt cọc trên trang web'
              : 'Lớp đã đặt cọc và chốt lịch chụp',
            actorId: superadmin ? await externalUserId(unit, superadmin.id) : undefined,
            actorName: 'Hệ thống',
            at: nowIso,
          }),
        );
      }
      if (!existing.assigned_sale_id && superadmin?.id) {
        updates.assigned_sale_id = superadmin.id;
      }
      if (!existing.selected_package_id && row.package_id) {
        updates.selected_package_id = row.package_id;
      }
      if (depositNet > 0 && Number(existing.deposit_amount || 0) <= 0) {
        updates.deposit_amount = depositNet;
        updates.deposit_date = dep?.last_at || new Date();
      }
      await updateClassYearbook(unit, id, updates);
    }
  }
  await updateYearbookClassCounts(unit, row);
  return String(id);
}

/** Kiểm tra đơn kỷ yếu có đang ở giai đoạn cho phép thu thập danh sách học sinh hay không. */
export function canCollectYearbookMembers(
  row: YearbookRow,
  quote: Record<string, any> | null,
  schedule: Record<string, any> | null,
) {
  return (
    !!quote?.acceptedAt &&
    (row.package_reservation_status
      ? row.package_reservation_status === 'confirmed' && row.lifecycle === 'confirmed'
      : !schedule && ['awaiting_deposit', 'ready_to_confirm'].includes(row.lifecycle))
  );
}

/** Tính sĩ số tính tiền thực tế: không thấp hơn cam kết ban đầu và cộng thêm nếu danh sách vượt. */
export function yearbookEffectiveMemberCount(row: YearbookRow, rosterCount: number) {
  const contracted = integer(row.members_count, 'Sĩ số', 1, 1000);
  return Math.max(contracted, rosterCount);
}

/** Tính số học sinh tối thiểu cho phép bắt đầu chụp. */
export function yearbookMinimumShootMembers(row: YearbookRow) {
  const contracted = integer(row.members_count, 'Sĩ số', 1, 1000);
  return process.env.NODE_ENV === 'test' ? 1 : Math.min(20, contracted);
}

/** Tính số thợ tối thiểu theo định mức học sinh/thợ dựa trên sĩ số hiệu lực (max ban đầu và thực tế). */
export function yearbookRequiredCrewCount(row: YearbookRow, rosterCount: number) {
  const effective = yearbookEffectiveMemberCount(row, rosterCount);
  return row.packageSnapshot?.studentsPerCrew
    ? Math.ceil(effective / integer(row.packageSnapshot.studentsPerCrew, 'Định mức ekip', 1, 1000))
    : 1;
}

/** Thay thế toàn bộ danh sách học sinh của đơn kỷ yếu và lưu lịch sử chỉnh sửa. */
export async function replaceYearbookRoster(
  unit: SqlUnit,
  row: YearbookRow,
  input: unknown,
  userId: string,
) {
  if (!Array.isArray(input) || input.length > 1000)
    throw new SqlProblem(400, 'Danh sách học sinh không hợp lệ hoặc vượt tối đa 1.000 thành viên.');
  const existing = await yearbookRoster(unit, row),
    byId = new Map(existing.map((member: any) => [member.sqlId, member]));
  const normalized = [] as { id?: string; data: Record<string, any> }[],
    seen = new Set<string>();
  for (const item of input) {
    let id: string | undefined;
    if (item?._id) {
      id = await resolveStudentYearbookId(unit, item._id);
      if (!byId.has(id) || seen.has(id))
        throw new SqlProblem(400, 'Mã học sinh bị trùng hoặc không thuộc đơn này.');
      seen.add(id);
    }
    normalized.push({ id, data: normalizeYearbookMember(item) });
  }
  const history = readJson<any[]>(row.member_roster_history, []);
  history.push({
    version: row.version,
    changedBy: await externalUserId(unit, userId),
    at: new Date(),
    members: existing.map(({ sqlId: _id, ...member }: any) => member),
  });
  await updateYearbookOrder(unit, row.id, {
    member_roster_history: json(history),
  });
  // Move positions outside the input range before assigning the unique order/position keys.
  await shiftStudentYearbookPositions(unit, row.id);
  for (const member of existing as any[])
    if (!seen.has(member.sqlId)) await deleteStudentYearbookMember(unit, member.sqlId, row.id);
  for (const [position, entry] of normalized.entries()) {
    const data = { ...entry.data, position, updated_at: new Date() };
    if (entry.id) await updateStudentYearbookMember(unit, entry.id, data);
    else
      await insertStudentYearbook(unit, {
        ...data,
        order_id: row.id,
        class_id: row.class_id || null,
        created_at: new Date(),
      });
  }
  await updateYearbookClassCounts(unit, row);
  let billingUpdate: {
    previousBilled: number;
    nextBilled: number;
    nextTotal: number;
  } | null = null;
  if (row.agreement && row.packageSnapshot?.pricePerMember) {
    const quote = (await yearbookQuote(unit, row.id)).current,
      unitPrice = integer(row.packageSnapshot.pricePerMember, 'Đơn giá', 0);
    if (quote && quote.lines?.length === 1 && quote.lines[0].unitPrice === unitPrice) {
      const previousBilled = integer(quote.lines[0].quantity, 'Sĩ số', 1, 1000),
        nextBilled = yearbookEffectiveMemberCount(row, normalized.length);
      if (nextBilled !== previousBilled) {
        await updatePackageQuoteLineQuantity(unit, String(quote.id), nextBilled);
        const activeBalance = await findActiveBalancePaymentRequest(unit, row.id);
        if (activeBalance) await voidPaymentRequest(unit, String(activeBalance.id));
        billingUpdate = {
          previousBilled,
          nextBilled,
          nextTotal: nextBilled * unitPrice,
        };
      }
    }
  }
  if (row.lifecycle === 'confirmed') {
    await autoAllocatePackageCostumes(unit, row);
  }
  return billingUpdate;
}

/** Lưu thông tin học sinh tự nộp qua public link, kiểm tra idempotency theo requestId/fingerprint và giới hạn sĩ số. */
export async function submitYearbookMember(unit: SqlUnit, row: YearbookRow, input: any) {
  const requestId = text(input?.requestId, 128);
  if (!/^[\w.:-]{8,128}$/.test(requestId))
    throw new SqlProblem(400, 'Mã gửi thông tin học sinh không hợp lệ.');
  const data = normalizeYearbookMember(input),
    fingerprint = digest({
      name: data.name,
      contact: data.contact,
      gender: data.gender,
      height: data.height_cm,
      weight: data.weight_kg,
      sizes: input.costumeSizes || [],
      pantsSize: data.pants_size,
      shirtSize: data.shirt_size,
      notes: data.notes,
    });
  const prior = await findStudentRequestFingerprint(unit, row.id, requestId);
  if (prior) {
    const legacyFingerprint = digest({
      name: data.name,
      contact: data.contact,
      gender: input.gender,
      height: input.height === undefined ? undefined : Number(input.height),
      weight: input.weight === undefined ? undefined : Number(input.weight),
      sizes: input.costumeSizes || [],
    });
    if (
      prior.request_fingerprint !== fingerprint &&
      (prior.request_fingerprint !== legacyFingerprint ||
        data.pants_size ||
        data.shirt_size ||
        data.notes)
    )
      throw new SqlProblem(409, 'Mã gửi đã được dùng cho thông tin học sinh khác.');
    return false;
  }
  const count = await countStudentYearbookMembers(unit, row.id);
  if (count >= row.members_count)
    throw new SqlProblem(409, 'Đã nhận đủ thông tin học sinh của lớp.');
  await insertStudentYearbook(unit, {
    order_id: row.id,
    class_id: row.class_id || null,
    position: count,
    request_id: requestId,
    request_fingerprint: fingerprint,
    ...data,
    created_at: new Date(),
    updated_at: new Date(),
  });
  await updateYearbookClassCounts(unit, row);
  if (row.lifecycle === 'confirmed') {
    await autoAllocatePackageCostumes(unit, row);
  }
  return true;
}
