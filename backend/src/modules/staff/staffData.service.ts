import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import {
  integer,
  json,
  readJson,
  readSql,
  SqlProblem,
  transaction,
  type SqlUnit,
} from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../accounts/accounts.service';
import { text } from '../catalog/catalog';
import {
  buildClassContractData,
  CLASS_AFTER_SHOOT_STAGES,
  CLASS_PIPELINE_STAGES,
  CONTRACT_ELIGIBLE_STAGES,
  normalizePipelineStage,
  resolveStageTransition,
  type ClassActivityEntry,
  type ClassPipelineStage,
} from './classCrm';
import { createFolderAndLog } from './googleSheet.service';

export function staffPage(req: Request, defaultLimit = 20) {
  const page = integer(req.query.page || 1, 'Trang', 1, 100000),
    limit = integer(req.query.limit || defaultLimit, 'Số dòng', 1, 5000);
  return { page, limit, offset: (page - 1) * limit };
}

export function staffDate(value: unknown, label = 'Ngày') {
  const date = new Date(String(value));
  if (!Number.isFinite(+date)) throw new SqlProblem(400, `${label} không hợp lệ.`);
  return date;
}

export async function staffPerson(unit: SqlUnit, id: any) {
  if (!id) return null;
  const row = await unit.one(
    'SELECT id,username,name,role_id,is_active,created_at FROM users WHERE id=?',
    [id],
  );
  return row
    ? {
        _id: await unit.external('users', row.id, 'users'),
        username: row.username,
        name: row.name,
        roles: [row.role_id],
        isActive: !!row.is_active,
        createdAt: row.created_at,
      }
    : null;
}

async function selectedPackageSummary(unit: SqlUnit, packageId: any) {
  if (!packageId) return null;
  const row = await unit.one('SELECT id,name,price_per_member FROM yearbook_packages WHERE id=?', [
    packageId,
  ]);
  if (!row) return null;
  return {
    _id: await unit.external('yearbook_packages', row.id, 'packages'),
    name: row.name,
    pricePerMember: Number(row.price_per_member || 0),
  };
}

export async function classDto(unit: SqlUnit, row: Record<string, any>) {
  const [extId, createdByUser, assignedSale, selectedPackage] = await Promise.all([
    unit.external('classYearbook', row.id, 'classes'),
    row.created_by ? staffPerson(unit, row.created_by) : Promise.resolve(null),
    row.assigned_sale_id ? staffPerson(unit, row.assigned_sale_id) : Promise.resolve(null),
    row.selected_package_id
      ? selectedPackageSummary(unit, row.selected_package_id)
      : Promise.resolve(null),
  ]);
  const logs = readJson<ClassActivityEntry[]>(row.activity_logs, []);
  const contractData = readJson<any>(row.contract_data, null);
  const stage = (row.pipeline_stage || 'not_started') as ClassPipelineStage;
  const feedbackToken = row.feedback_token ? String(row.feedback_token) : '';
  return {
    _id: extId,
    className: row.class_name,
    school: row.school,
    contactName: row.contact_name,
    contactPhone: row.contact_phone,
    contactAddress: row.contact_address,
    total: row.total,
    totalMale: row.total_male,
    totalFemale: row.total_female,
    notes: row.notes,
    pipelineStage: stage,
    customerSource: row.customer_source || '',
    assignedSale,
    expectedShootDate: row.expected_shoot_date || null,
    depositAmount: Number(row.deposit_amount || 0),
    depositDate: row.deposit_date || null,
    selectedPackage,
    driveFolderId: row.drive_folder_id || '',
    driveFolderUrl: row.drive_folder_url || '',
    contractUrl: row.contract_url || '',
    contractData,
    feedbackUrl:
      feedbackToken && CLASS_AFTER_SHOOT_STAGES.has(stage)
        ? `/feedback/${extId}?access=${feedbackToken}`
        : '',
    activityLogs: Array.isArray(logs) ? logs : [],
    createdBy: row.created_by ? await unit.external('users', row.created_by, 'users') : undefined,
    createdByUser,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function classRow(unit: SqlUnit, value: unknown, lock = false) {
  const id = await unit.resolve('classYearbook', value, ['classes', 'customers']),
    row = await unit.one(`SELECT * FROM classYearbook WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [
      id,
    ]);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy lớp học.');
  return row;
}

export async function studentDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: await unit.external(
      'studentYearbook',
      row.id,
      row.order_id ? 'bookingworkflows' : 'students',
    ),
    customer: row.class_id ? await unit.external('classYearbook', row.class_id, 'classes') : null,
    name: row.name,
    gender: row.gender,
    contact: row.contact,
    height: row.height_cm === null ? undefined : Number(row.height_cm),
    weight: row.weight_kg === null ? undefined : Number(row.weight_kg),
    pantsSize: row.pants_size,
    shirtSize: row.shirt_size,
    notes: row.notes,
    costumes: [],
    costumeSizes: [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function classInput(body: any) {
  const row: Record<string, any> = {};
  for (const [input, column, max, required] of [
    ['className', 'class_name', 255, true],
    ['school', 'school', 255, false],
    ['contactName', 'contact_name', 255, true],
    ['contactPhone', 'contact_phone', 40, true],
    ['contactAddress', 'contact_address', 5000, true],
    ['customerSource', 'customer_source', 255, false],
    ['notes', 'notes', 10000, false],
  ] as const)
    if (input in body) row[column] = text(body[input], max, required);
  for (const [input, column] of [
    ['total', 'total'],
    ['totalMale', 'total_male'],
    ['totalFemale', 'total_female'],
  ])
    if (input in body) row[column] = integer(body[input], input, 0, 1000000);
  if ('expectedShootDate' in body) {
    row.expected_shoot_date = body.expectedShootDate
      ? staffDate(body.expectedShootDate, 'Ngày dự kiến chụp')
      : null;
  }
  if ('depositAmount' in body) {
    const val = Number(body.depositAmount || 0);
    if (!Number.isFinite(val) || val < 0) throw new SqlProblem(400, 'Tiền cọc không hợp lệ.');
    row.deposit_amount = Math.round(val);
  }
  if ('depositDate' in body) {
    row.deposit_date = body.depositDate ? staffDate(body.depositDate, 'Ngày cọc') : null;
  }
  if ('pipelineStage' in body && body.pipelineStage) {
    row.pipeline_stage = normalizePipelineStage(body.pipelineStage);
  }
  return row;
}

function appendActivity(existing: any, entry: Omit<ClassActivityEntry, '_id'>): string {
  const parsed = readJson<ClassActivityEntry[]>(existing, []);
  const list = Array.isArray(parsed) ? parsed : [];
  const next: ClassActivityEntry = { _id: randomUUID(), ...entry };
  return json([next, ...list].slice(0, 200)) || '[]';
}

function studentInput(body: any) {
  const row: Record<string, any> = {};
  for (const [input, column, max, required] of [
    ['name', 'name', 255, true],
    ['contact', 'contact', 255, false],
    ['shirtSize', 'shirt_size', 20, false],
    ['pantsSize', 'pants_size', 20, false],
    ['notes', 'notes', 10000, false],
  ] as const)
    if (input in body) row[column] = text(body[input], max, required);
  if ('gender' in body) {
    if (body.gender && !['male', 'female', 'other'].includes(body.gender))
      throw new SqlProblem(400, 'Giới tính không hợp lệ.');
    row.gender = body.gender || null;
  }
  for (const [input, column, max] of [
    ['height', 'height_cm', 250],
    ['weight', 'weight_kg', 500],
  ] as const)
    if (input in body) {
      const value = body[input] == null || body[input] === '' ? null : Number(body[input]);
      if (value !== null && (!Number.isFinite(value) || value <= 0 || value > max))
        throw new SqlProblem(400, `${input === 'height' ? 'Chiều cao' : 'Cân nặng'} không hợp lệ.`);
      row[column] = value;
    }
  return row;
}

export async function listClasses(
  currentActor: SqlActor,
  paging: { page: number; limit: number; offset: number },
  query: Record<string, any>,
) {
  return readSql(async (unit) => {
    const parts: string[] = [];
    const args: any[] = [];
    const search = text(query.search || '', 100, false);
    if (search) {
      parts.push(
        "LOCATE(?,CONCAT(class_name,' ',COALESCE(school,''),' ',contact_name,' ',contact_phone))>0",
      );
      args.push(search);
    }
    if (
      query.stage &&
      typeof query.stage === 'string' &&
      (CLASS_PIPELINE_STAGES as readonly string[]).includes(query.stage)
    ) {
      parts.push('pipeline_stage=?');
      args.push(query.stage);
    }
    if (query.school && typeof query.school === 'string' && query.school.trim()) {
      parts.push('school=?');
      args.push(query.school.trim());
    }
    if (query.assignedSale && typeof query.assignedSale === 'string') {
      const saleId = await unit.resolve('users', query.assignedSale, ['users']);
      parts.push('assigned_sale_id=?');
      args.push(saleId);
    }
    if (query.mine === 'true') {
      parts.push('(assigned_sale_id=? OR created_by=?)');
      args.push(currentActor.sqlId, currentActor.sqlId);
    }
    const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
    const [total, rows, countRows, schoolRows] = await Promise.all([
      unit.one(`SELECT COUNT(*) AS total FROM classYearbook ${where}`, args),
      unit.rows(
        `SELECT * FROM classYearbook ${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
        [...args, paging.limit, paging.offset],
      ),
      unit.rows('SELECT pipeline_stage,COUNT(*) AS cnt FROM classYearbook GROUP BY pipeline_stage'),
      unit.rows(
        "SELECT DISTINCT TRIM(school) AS school FROM classYearbook WHERE school IS NOT NULL AND TRIM(school)<>'' ORDER BY school",
      ),
    ]);
    const stageCounts: Record<string, number> = {};
    for (const st of CLASS_PIPELINE_STAGES) stageCounts[st] = 0;
    for (const r of countRows) {
      stageCounts[String(r.pipeline_stage || 'not_started')] = Number(r.cnt || 0);
    }
    return {
      data: await Promise.all(rows.map((row) => classDto(unit, row))),
      total: Number(total!.total),
      stageCounts,
      schools: schoolRows.map((r) => String(r.school)),
    };
  });
}

export async function listClassStudents(classId: string, selectedOrder: unknown) {
  return readSql(async (unit) => {
    const row = await classRow(unit, classId);
    const orders = await unit.rows(
      'SELECT order_id FROM yearbook_orders WHERE class_id=? AND workflow_created_at IS NOT NULL ORDER BY workflow_created_at DESC,order_id DESC',
      [row.id],
    );
    let order: Record<string, any> | undefined = orders[0];
    if (selectedOrder) {
      const id = await unit.resolve('orders', selectedOrder, ['bookings', 'bookingworkflows']);
      order = orders.find((item) => String(item.order_id) === id);
      if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn của lớp.');
    }
    const rows = await unit.rows(
      `SELECT * FROM studentYearbook WHERE ${order ? 'order_id=?' : 'class_id=? AND order_id IS NULL'} ORDER BY position,id`,
      [order ? order.order_id : row.id],
    );
    return {
      source: order ? 'booking' : 'legacy',
      students: await Promise.all(rows.map((item) => studentDto(unit, item))),
    };
  });
}

export async function createClassPublicLink(currentActor: SqlActor, classId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await classRow(unit, classId, true);
    if (await unit.one('SELECT order_id FROM yearbook_orders WHERE class_id=? LIMIT 1', [row.id]))
      throw new SqlProblem(409, 'Sử dụng liên kết nhập học sinh của đơn kỉ yếu.');
    const token = randomBytes(24).toString('hex');
    await unit.update('classYearbook', 'id', row.id, {
      access_token_hash: createHash('sha256').update(token).digest('hex'),
      updated_at: new Date(),
    });
    return { token };
  });
}

export async function createClassFeedbackLink(currentActor: SqlActor, classId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    const stage = (row.pipeline_stage || 'not_started') as ClassPipelineStage;
    if (!CLASS_AFTER_SHOOT_STAGES.has(stage)) {
      throw new SqlProblem(400, 'Chỉ có thể tạo link feedback sau khi lớp đã hoàn tất buổi chụp.');
    }
    let token = row.feedback_token ? String(row.feedback_token) : '';
    if (!token) {
      token = randomBytes(24).toString('hex');
      await unit.update('classYearbook', 'id', row.id, {
        feedback_token: token,
        access_token_hash: createHash('sha256').update(token).digest('hex'),
        updated_at: new Date(),
      });
    }
    const extId = await unit.external('classYearbook', row.id, 'classes');
    return { token, url: `/feedback/${extId}?access=${token}` };
  });
}

export async function getClassById(classId: string) {
  return readSql(async (unit) => classDto(unit, await classRow(unit, classId)));
}

export async function createClass(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]),
      row = classInput(body);
    for (const key of ['class_name', 'contact_name', 'contact_phone', 'contact_address'])
      if (!row[key]) throw new SqlProblem(400, 'Vui lòng nhập đầy đủ thông tin lớp.');
    if ('assignedSale' in body) {
      row.assigned_sale_id = body.assignedSale
        ? await unit.resolve('users', body.assignedSale, ['users'])
        : null;
    }
    const now = new Date();
    const actorName = user.name || user.username;
    const id = await unit.insert('classYearbook', {
      ...row,
      total: row.total || 0,
      total_male: row.total_male || 0,
      total_female: row.total_female || 0,
      pipeline_stage: row.pipeline_stage || 'not_started',
      activity_logs: appendActivity([], {
        type: 'created',
        toStage: (row.pipeline_stage || 'not_started') as ClassPipelineStage,
        note: 'Tạo hồ sơ lớp mới',
        actorId: user._id,
        actorName,
        at: now.toISOString(),
      }),
      created_by: user.sqlId,
      created_at: now,
      updated_at: now,
    });
    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [id]))!);
  });
}

export async function updateClass(
  currentActor: SqlActor,
  classId: string,
  body: Record<string, any>,
) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    const updates = classInput(body);
    if ('assignedSale' in body) {
      updates.assigned_sale_id = body.assignedSale
        ? await unit.resolve('users', body.assignedSale, ['users'])
        : null;
    }
    await unit.update('classYearbook', 'id', row.id, {
      ...updates,
      activity_logs: appendActivity(row.activity_logs, {
        type: 'updated',
        note: 'Cập nhật thông tin lớp',
        actorId: user._id,
        actorName: user.name || user.username,
        at: new Date().toISOString(),
      }),
      updated_at: new Date(),
    });
    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.id]))!);
  });
}

export async function updateClassStage(
  currentActor: SqlActor,
  classId: string,
  body: Record<string, any>,
) {
  const requestedStage = normalizePipelineStage(body.stage);
  const isOverride = body.adminOverride === true;
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, isOverride ? [1] : [1, 7]);
    const row = await classRow(unit, classId, true);
    const fromStage = (row.pipeline_stage || 'not_started') as ClassPipelineStage;
    const noteText = text(body.note || '', 2000, false);

    const { finalStage, autoNextFrom } = resolveStageTransition({
      fromStage,
      requestedStage,
      isOverride,
      note: noteText,
    });

    const updates: Record<string, any> = {
      pipeline_stage: finalStage,
      updated_at: new Date(),
    };
    if ('assignedSale' in body) {
      updates.assigned_sale_id = body.assignedSale
        ? await unit.resolve('users', body.assignedSale, ['users'])
        : null;
    }
    const requestedPackageExternal =
      (typeof body.packageId === 'string' && body.packageId.trim()) ||
      (typeof body.schedule?.packageId === 'string' && body.schedule.packageId.trim()) ||
      '';
    if (requestedPackageExternal) {
      const pkgId = await unit.resolve('yearbook_packages', requestedPackageExternal, ['packages']);
      if (!(await unit.one('SELECT id FROM yearbook_packages WHERE id=?', [pkgId]))) {
        throw new SqlProblem(400, 'Gói kỷ yếu không tồn tại.');
      }
      updates.selected_package_id = pkgId;
    } else if (body.packageId === null) {
      updates.selected_package_id = null;
    }
    if (requestedStage === 'deposited') {
      const depAmount = Number(body.depositAmount ?? row.deposit_amount ?? 0);
      if (!Number.isFinite(depAmount) || depAmount <= 0) {
        throw new SqlProblem(400, 'Vui lòng nhập số tiền cọc hợp lệ.');
      }
      updates.deposit_amount = Math.round(depAmount);
      updates.deposit_date = body.depositDate
        ? staffDate(body.depositDate, 'Ngày cọc')
        : row.deposit_date || new Date();
    }

    const actorName = user.name || user.username;
    const nowIso = new Date().toISOString();
    let nextLogs = appendActivity(row.activity_logs, {
      type: 'stage_change',
      fromStage,
      toStage: requestedStage,
      note: noteText,
      actorId: user._id,
      actorName,
      at: nowIso,
    });
    if (autoNextFrom && finalStage !== requestedStage) {
      nextLogs = appendActivity(nextLogs, {
        type: 'stage_change',
        fromStage: autoNextFrom,
        toStage: finalStage,
        note:
          autoNextFrom === 'deposited'
            ? 'Tự động chuyển sang Chưa chụp sau khi xác nhận tiền cọc'
            : 'Tự động chuyển sang Chưa trả ảnh in sau khi hoàn tất chụp',
        actorId: user._id,
        actorName: 'Hệ thống',
        at: nowIso,
      });
    }
    updates.activity_logs = nextLogs;

    await unit.update('classYearbook', 'id', row.id, updates);

    if (requestedStage === 'deposited' && body.createSchedule && body.schedule?.shootDate) {
      // Lazy require avoids circular top-level module dependency with staffSchedulesService
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { parseSchedule, saveSchedule } = require('./staffSchedules.service');
      const extClassId = await unit.external('classYearbook', row.id, 'classes');
      const schedInput = {
        customer: extClassId,
        package: body.schedule.packageId || body.packageId || undefined,
        shootDate: body.schedule.shootDate,
        startTime: body.schedule.startTime || '07:00',
        endTime: body.schedule.endTime || '17:00',
        location: body.schedule.location || row.contact_address || '',
        leadPhotographer: body.schedule.leadPhotographer || undefined,
        bookedBy: body.assignedSale || user._id,
        status: 'confirmed',
        notes: noteText || '',
      };
      await saveSchedule(unit, await parseSchedule(unit, schedInput));
    }

    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.id]))!);
  }, true);
}

export async function addClassNote(currentActor: SqlActor, classId: string, rawNote: unknown) {
  const noteText = text(rawNote || '', 2000, true);
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    await unit.update('classYearbook', 'id', row.id, {
      activity_logs: appendActivity(row.activity_logs, {
        type: 'note',
        note: noteText,
        actorId: user._id,
        actorName: user.name || user.username,
        at: new Date().toISOString(),
      }),
      updated_at: new Date(),
    });
    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.id]))!);
  });
}

export async function linkClassFolder(
  currentActor: SqlActor,
  classId: string,
  body: Record<string, any>,
) {
  const cls = await readSql(async (unit) => classRow(unit, classId));
  const manualUrl = text(body?.driveFolderUrl || '', 2000, false);
  let folderId = text(body?.driveFolderId || '', 255, false);
  let folderUrl = manualUrl;

  if (!folderUrl) {
    const latestSched = await readSql((unit) =>
      unit.one(
        'SELECT * FROM schedules WHERE class_id=? ORDER BY shoot_date DESC,id DESC LIMIT 1',
        [cls.id],
      ),
    );
    const drive = await createFolderAndLog({
      scheduleId: String(latestSched?.id || cls.id),
      school: cls.school || '',
      className: cls.class_name,
      shootDate: latestSched?.shoot_date
        ? new Date(latestSched.shoot_date).toLocaleDateString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
          })
        : cls.expected_shoot_date
          ? new Date(cls.expected_shoot_date).toLocaleDateString('vi-VN', {
              timeZone: 'Asia/Ho_Chi_Minh',
            })
          : new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
      location: latestSched?.location || cls.contact_address || '',
    });
    if (!drive) {
      throw new SqlProblem(
        400,
        'Chưa cấu hình Google Apps Script (GAS_WEBHOOK_URL) hoặc tạo tự động không thành công. Bạn có thể dán trực tiếp link Google Drive để lưu.',
      );
    }
    folderId = drive.folderId;
    folderUrl = drive.folderUrl;
  }

  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    await unit.update('classYearbook', 'id', row.id, {
      drive_folder_id: folderId || row.drive_folder_id || '',
      drive_folder_url: folderUrl,
      activity_logs: appendActivity(row.activity_logs, {
        type: 'folder_created',
        note: `Đã liên kết folder Drive (${folderUrl})`,
        actorId: user._id,
        actorName: user.name || user.username,
        at: new Date().toISOString(),
      }),
      updated_at: new Date(),
    });
    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.id]))!);
  });
}

export async function createClassContract(
  currentActor: SqlActor,
  classId: string,
  body: Record<string, any>,
) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    const stage = (row.pipeline_stage || 'not_started') as ClassPipelineStage;
    if (!CONTRACT_ELIGIBLE_STAGES.has(stage) && Number(row.deposit_amount || 0) <= 0) {
      throw new SqlProblem(
        400,
        'Lớp cần hoàn tất bước Đã cọc (hoặc ghi nhận tiền cọc) trước khi tạo hợp đồng.',
      );
    }

    let pkg: any = null;
    if (body.packageId) {
      const pkgId = await unit.resolve('yearbook_packages', body.packageId, ['packages']);
      const pkgRow = await unit.one('SELECT * FROM yearbook_packages WHERE id=?', [pkgId]);
      if (!pkgRow) throw new SqlProblem(404, 'Không tìm thấy gói chụp đã chọn.');
      const costumeRows = await unit.rows(
        'SELECT ct.name FROM yearbook_package_costume_types yp JOIN costume_types ct ON ct.id=yp.costume_type_id WHERE yp.package_id=?',
        [pkgId],
      );
      pkg = {
        _id: body.packageId,
        name: pkgRow.name,
        pricePerMember: Number(pkgRow.price_per_member),
        duration: pkgRow.duration,
        editingScope: pkgRow.editing_scope,
        deliveryDays: pkgRow.delivery_days,
        studentsPerCrew: pkgRow.students_per_crew,
        costumes: costumeRows.map((c) => ({ name: c.name })),
        printGift: readJson(pkgRow.print_gift, undefined),
      };
    }

    const actorName = user.name || user.username;
    const contract = buildClassContractData({
      classRecord: {
        className: row.class_name,
        school: row.school,
        contactAddress: row.contact_address,
        total: Number(row.total || 0),
        totalMale: Number(row.total_male || 0),
        totalFemale: Number(row.total_female || 0),
        depositAmount: Number(row.deposit_amount || 0),
        depositDate: row.deposit_date,
      },
      pkg,
      input: body,
      actorName,
    });

    await unit.update('classYearbook', 'id', row.id, {
      total: contract.total,
      total_male: contract.totalMale,
      total_female: contract.totalFemale,
      deposit_amount: contract.depositAmount,
      deposit_date: contract.depositDate ? new Date(contract.depositDate) : row.deposit_date,
      contract_url: text(body.contractUrl || row.contract_url || '', 2000, false),
      contract_data: json(contract),
      activity_logs: appendActivity(row.activity_logs, {
        type: 'contract_created',
        note: `Đã tạo hợp đồng (${contract.packageName} · ${contract.totalAmount.toLocaleString('vi-VN')} đ)`,
        actorId: user._id,
        actorName,
        at: new Date().toISOString(),
      }),
      updated_at: new Date(),
    });
    return classDto(unit, (await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.id]))!);
  }, true);
}

export async function deleteClass(currentActor: SqlActor, classId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await classRow(unit, classId, true);
    if (
      await unit.one(
        'SELECT order_id FROM yearbook_orders WHERE class_id=? UNION ALL SELECT id FROM schedules WHERE class_id=? UNION ALL SELECT id FROM finance_transactions WHERE class_id=? LIMIT 1',
        [row.id, row.id, row.id],
      )
    )
      throw new SqlProblem(409, 'Lớp liên kết với đơn, lịch hoặc giao dịch nên không thể xóa.');
    await unit.execute('DELETE FROM studentYearbook WHERE class_id=? AND order_id IS NULL', [
      row.id,
    ]);
    await unit.execute('DELETE FROM classYearbook WHERE id=?', [row.id]);
  }, true);
}

async function loadStudent(unit: SqlUnit, id: unknown, lock = false) {
  const resolved = await unit.resolve('studentYearbook', id, ['students', 'bookingworkflows']),
    row = await unit.one(
      `SELECT * FROM studentYearbook WHERE id=? AND class_id IS NOT NULL${lock ? ' FOR UPDATE' : ''}`,
      [resolved],
    );
  if (!row) throw new SqlProblem(404, 'Không tìm thấy học sinh.');
  return row;
}

export async function listStudents(
  paging: { page: number; limit: number; offset: number },
  query: Record<string, any>,
) {
  return readSql(async (unit) => {
    const parts = ['class_id IS NOT NULL'],
      args: any[] = [];
    if (query.customer) {
      parts.push('class_id=?');
      args.push((await classRow(unit, query.customer)).id);
    }
    if (query.search) {
      parts.push('LOCATE(?,name)>0');
      args.push(text(query.search, 100));
    }
    const where = parts.join(' AND '),
      total = await unit.one(
        `SELECT COUNT(*) AS total,SUM(gender='male') AS totalMale,SUM(gender='female') AS totalFemale FROM studentYearbook WHERE ${where}`,
        args,
      ),
      rows = await unit.rows(
        `SELECT * FROM studentYearbook WHERE ${where} ORDER BY name,id LIMIT ? OFFSET ?`,
        [...args, paging.limit, paging.offset],
      );
    return {
      data: await Promise.all(rows.map((row) => studentDto(unit, row))),
      pagination: {
        total: Number(total!.total),
        totalMale: Number(total!.totalMale || 0),
        totalFemale: Number(total!.totalFemale || 0),
        page: paging.page,
        limit: paging.limit,
      },
    };
  });
}

export async function getStudentById(studentId: string) {
  return readSql(async (unit) => studentDto(unit, await loadStudent(unit, studentId)));
}

export async function createStudent(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const cls = await classRow(unit, body.customer, true),
      row = studentInput(body);
    if (!row.name) throw new SqlProblem(400, 'Vui lòng nhập họ tên học sinh.');
    const pos = await unit.one(
        'SELECT COALESCE(MAX(position),-1)+1 AS next FROM studentYearbook WHERE class_id=?',
        [cls.id],
      ),
      id = await unit.insert('studentYearbook', {
        ...row,
        class_id: cls.id,
        position: pos!.next,
        created_at: new Date(),
        updated_at: new Date(),
      });
    return studentDto(unit, await loadStudent(unit, id));
  });
}

export async function mutateStudent(
  currentActor: SqlActor,
  method: 'put' | 'delete',
  studentId: string,
  body: Record<string, any>,
) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await loadStudent(unit, studentId, true);
    if (row.order_id)
      throw new SqlProblem(409, 'Học sinh liên kết với đơn phải sửa qua luồng kỉ yếu.');
    if (method === 'delete') {
      await unit.execute('DELETE FROM studentYearbook WHERE id=?', [row.id]);
      return null;
    }
    const input = studentInput(body);
    if (body.customer) input.class_id = (await classRow(unit, body.customer)).id;
    await unit.update('studentYearbook', 'id', row.id, { ...input, updated_at: new Date() });
    return studentDto(unit, await loadStudent(unit, row.id));
  });
}
