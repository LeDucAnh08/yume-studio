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
import { lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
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
import { classDto, staffPerson, studentDto } from './staffData.dto';
import {
  classRow,
  deleteClassYearbook,
  deleteLegacyClassStudents,
  deleteStudent,
  externalClassId,
  findClassById,
  findClassLatestSchedule,
  findClassYearbookOrderExists,
  findStudentByIdWithClass,
  findYearbookPackageById,
  findYearbookPackageExists,
  getNextStudentPosition,
  hasClassLinkedRecords,
  insertClassYearbook,
  insertStudent,
  listClassStudentRows,
  listClassYearbookOrders,
  listYearbookPackageCostumeNames,
  queryClasses,
  queryStudents,
  resolveOrderId,
  resolveStudentId,
  resolveUserId,
  resolveYearbookPackageId,
  updateClassYearbook,
  updateStudent,
} from './staffData.repository';

export { classDto, classRow, staffPerson, studentDto };

/** Đọc và chuẩn hóa tham số phân trang từ query của request. */
export function staffPage(req: Request, defaultLimit = 20) {
  const page = integer(req.query.page || 1, 'Trang', 1, 100000),
    limit = integer(req.query.limit || defaultLimit, 'Số dòng', 1, 5000);
  return { page, limit, offset: (page - 1) * limit };
}

/** Chuyển đổi giá trị đầu vào thành đối tượng Date hợp lệ hoặc báo lỗi 400. */
export function staffDate(value: unknown, label = 'Ngày') {
  const date = new Date(String(value));
  if (!Number.isFinite(+date)) throw new SqlProblem(400, `${label} không hợp lệ.`);
  return date;
}

/** Trích xuất và kiểm tra dữ liệu đầu vào cho hồ sơ lớp học. */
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

/** Thêm một mục nhật ký hoạt động mới vào chuỗi JSON lịch sử của lớp. */
function appendActivity(existing: any, entry: Omit<ClassActivityEntry, '_id'>): string {
  const parsed = readJson<ClassActivityEntry[]>(existing, []);
  const list = Array.isArray(parsed) ? parsed : [];
  const next: ClassActivityEntry = { _id: randomUUID(), ...entry };
  return json([next, ...list].slice(0, 200)) || '[]';
}

/** Trích xuất và kiểm tra dữ liệu đầu vào cho bản ghi học sinh. */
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

/** Lấy danh sách lớp học có lọc, tìm kiếm, phân trang và thống kê trạng thái. */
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
      const saleId = await resolveUserId(unit, query.assignedSale);
      parts.push('assigned_sale_id=?');
      args.push(saleId);
    }
    if (query.mine === 'true') {
      parts.push('(assigned_sale_id=? OR created_by=?)');
      args.push(currentActor.sqlId, currentActor.sqlId);
    }
    const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
    const { total, rows, countRows, schoolRows } = await queryClasses(
      unit,
      where,
      args,
      paging.limit,
      paging.offset,
    );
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

/** Lấy danh sách học sinh của lớp theo đơn kỷ yếu hoặc dữ liệu lớp cũ. */
export async function listClassStudents(classId: string, selectedOrder: unknown) {
  return readSql(async (unit) => {
    const row = await classRow(unit, classId);
    const orders = await listClassYearbookOrders(unit, row.id);
    let order: Record<string, any> | undefined = orders[0];
    if (selectedOrder) {
      const id = await resolveOrderId(unit, selectedOrder);
      order = orders.find((item) => String(item.order_id) === id);
      if (!order) throw new SqlProblem(404, 'Không tìm thấy đơn của lớp.');
    }
    const rows = await listClassStudentRows(unit, order ? order.order_id : row.id, !!order);
    return {
      source: order ? 'booking' : 'legacy',
      students: await Promise.all(rows.map((item) => studentDto(unit, item))),
    };
  });
}

/** Tạo token công khai (lưu SHA-256 hash) để nhập học sinh cho lớp chưa có đơn; ném lỗi 409 nếu đã có đơn. */
export async function createClassPublicLink(currentActor: SqlActor, classId: string) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await classRow(unit, classId, true);
    if (await findClassYearbookOrderExists(unit, row.id))
      throw new SqlProblem(409, 'Sử dụng liên kết nhập học sinh của đơn kỉ yếu.');
    const token = randomBytes(24).toString('hex');
    await updateClassYearbook(unit, row.id, {
      access_token_hash: createHash('sha256').update(token).digest('hex'),
      updated_at: new Date(),
    });
    return { token };
  });
}

/** Tạo hoặc lấy feedback_token và URL đánh giá cho lớp đã ở stage sau chụp; ném lỗi 400 nếu chưa chụp. */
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
      await updateClassYearbook(unit, row.id, {
        feedback_token: token,
        access_token_hash: createHash('sha256').update(token).digest('hex'),
        updated_at: new Date(),
      });
    }
    const extId = await externalClassId(unit, row.id);
    return { token, url: `/feedback/${extId}?access=${token}` };
  });
}

/** Lấy thông tin chi tiết lớp học theo ID dưới dạng DTO. */
export async function getClassById(classId: string) {
  return readSql(async (unit) => classDto(unit, await classRow(unit, classId)));
}

/** Tạo mới hồ sơ lớp học kèm nhật ký khởi tạo ban đầu. */
export async function createClass(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]),
      row = classInput(body);
    for (const key of ['class_name', 'contact_name', 'contact_phone', 'contact_address'])
      if (!row[key]) throw new SqlProblem(400, 'Vui lòng nhập đầy đủ thông tin lớp.');
    if ('assignedSale' in body) {
      row.assigned_sale_id = body.assignedSale
        ? await resolveUserId(unit, body.assignedSale)
        : null;
    }
    const now = new Date();
    const actorName = user.name || user.username;
    const id = await insertClassYearbook(unit, {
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
    return classDto(unit, (await findClassById(unit, id))!);
  });
}

/** Cập nhật thông tin lớp học và ghi nhận nhật ký chỉnh sửa. */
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
        ? await resolveUserId(unit, body.assignedSale)
        : null;
    }
    await updateClassYearbook(unit, row.id, {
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
    return classDto(unit, (await findClassById(unit, row.id))!);
  });
}

/** Chuyển trạng thái quy trình chăm sóc lớp và tự động tạo lịch chụp nếu cần. */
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
        ? await resolveUserId(unit, body.assignedSale)
        : null;
    }
    const requestedPackageExternal =
      (typeof body.packageId === 'string' && body.packageId.trim()) ||
      (typeof body.schedule?.packageId === 'string' && body.schedule.packageId.trim()) ||
      '';
    if (requestedPackageExternal) {
      const pkgId = await resolveYearbookPackageId(unit, requestedPackageExternal);
      if (!(await findYearbookPackageExists(unit, pkgId))) {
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

    await updateClassYearbook(unit, row.id, updates);

    if (requestedStage === 'deposited' && body.createSchedule && body.schedule?.shootDate) {
      // Lazy require avoids circular top-level module dependency with staffSchedulesService
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { parseSchedule, saveSchedule } = require('./staffSchedules.service');
      const extClassId = await externalClassId(unit, row.id);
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

    return classDto(unit, (await findClassById(unit, row.id))!);
  }, true);
}

/** Thêm ghi chú mới vào nhật ký hoạt động của lớp học. */
export async function addClassNote(currentActor: SqlActor, classId: string, rawNote: unknown) {
  const noteText = text(rawNote || '', 2000, true);
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1, 7]);
    const row = await classRow(unit, classId, true);
    await updateClassYearbook(unit, row.id, {
      activity_logs: appendActivity(row.activity_logs, {
        type: 'note',
        note: noteText,
        actorId: user._id,
        actorName: user.name || user.username,
        at: new Date().toISOString(),
      }),
      updated_at: new Date(),
    });
    return classDto(unit, (await findClassById(unit, row.id))!);
  });
}

/** Tạo tự động hoặc lưu liên kết thư mục Google Drive cho lớp học. */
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
    const latestSched = await readSql((unit) => findClassLatestSchedule(unit, cls.id));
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
    await updateClassYearbook(unit, row.id, {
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
    return classDto(unit, (await findClassById(unit, row.id))!);
  });
}

/** Tạo và lưu dữ liệu hợp đồng chụp kỷ yếu cho lớp đã đủ điều kiện. */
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
      const pkgId = await resolveYearbookPackageId(unit, body.packageId);
      const pkgRow = await findYearbookPackageById(unit, pkgId);
      if (!pkgRow) throw new SqlProblem(404, 'Không tìm thấy gói chụp đã chọn.');
      const costumeRows = await listYearbookPackageCostumeNames(unit, pkgId);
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

    await updateClassYearbook(unit, row.id, {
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
    return classDto(unit, (await findClassById(unit, row.id))!);
  }, true);
}

/** Xóa lớp học và học sinh cũ nếu lớp chưa liên kết đơn, lịch hoặc giao dịch. */
export async function deleteClass(currentActor: SqlActor, classId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await classRow(unit, classId, true);
    if (await hasClassLinkedRecords(unit, row.id))
      throw new SqlProblem(409, 'Lớp liên kết với đơn, lịch hoặc giao dịch nên không thể xóa.');
    await deleteLegacyClassStudents(unit, row.id);
    await deleteClassYearbook(unit, row.id);
  }, true);
}

/** Tìm bản ghi học sinh đã gắn lớp theo ID hoặc báo lỗi 404 nếu không có. */
async function loadStudent(unit: SqlUnit, id: unknown, lock = false) {
  const resolved = await resolveStudentId(unit, id),
    row = await findStudentByIdWithClass(unit, resolved, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy học sinh.');
  return row;
}

/** Lấy danh sách học sinh có lọc theo lớp, tìm kiếm tên và thống kê giới tính. */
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
      { total, rows } = await queryStudents(unit, where, args, paging.limit, paging.offset);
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

/** Lấy thông tin chi tiết một học sinh theo ID dưới dạng DTO. */
export async function getStudentById(studentId: string) {
  return readSql(async (unit) => studentDto(unit, await loadStudent(unit, studentId)));
}

/** Tạo mới một học sinh thuộc lớp học xác định. */
export async function createStudent(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const cls = await classRow(unit, body.customer, true),
      row = studentInput(body);
    if (!row.name) throw new SqlProblem(400, 'Vui lòng nhập họ tên học sinh.');
    const pos = await getNextStudentPosition(unit, cls.id),
      id = await insertStudent(unit, {
        ...row,
        class_id: cls.id,
        position: pos!.next,
        created_at: new Date(),
        updated_at: new Date(),
      });
    return studentDto(unit, await loadStudent(unit, id));
  });
}

/** Cập nhật hoặc xóa bản ghi học sinh không gắn với đơn kỷ yếu. */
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
      await deleteStudent(unit, row.id);
      return null;
    }
    const input = studentInput(body);
    if (body.customer) input.class_id = (await classRow(unit, body.customer)).id;
    await updateStudent(unit, row.id, { ...input, updated_at: new Date() });
    return studentDto(unit, await loadStudent(unit, row.id));
  });
}
