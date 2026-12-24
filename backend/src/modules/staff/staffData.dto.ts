import { readJson, type SqlUnit } from '../../mysql/database';
import {
  CLASS_AFTER_SHOOT_STAGES,
  STUDIO_CONTRACT_REPRESENTATIVE,
  type ClassActivityEntry,
  type ClassPipelineStage,
} from './classCrm';
import { findUserSummaryById, findYearbookPackageSummaryById } from './staffData.repository';

/** Chuyển đổi thông tin nhân sự từ bảng users sang định dạng DTO tóm tắt. */
export async function staffPerson(unit: SqlUnit, id: any) {
  if (!id) return null;
  const row = await findUserSummaryById(unit, id);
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

/** Lấy thông tin tóm tắt gói chụp kỷ yếu đã chọn theo mã gói. */
async function selectedPackageSummary(unit: SqlUnit, packageId: any) {
  if (!packageId) return null;
  const row = await findYearbookPackageSummaryById(unit, packageId);
  if (!row) return null;
  return {
    _id: await unit.external('yearbook_packages', row.id, 'packages'),
    name: row.name,
    pricePerMember: Number(row.price_per_member || 0),
  };
}

/** Chuyển đổi bản ghi lớp học từ cơ sở dữ liệu sang định dạng DTO trả về API. */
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
  const rawContractData = readJson<any>(row.contract_data, null);
  const contractData =
    rawContractData && typeof rawContractData === 'object'
      ? {
          ...rawContractData,
          partyB: {
            ...(rawContractData.partyB || {}),
            ...STUDIO_CONTRACT_REPRESENTATIVE,
          },
        }
      : null;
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

/** Chuyển đổi bản ghi học sinh từ cơ sở dữ liệu sang định dạng DTO trả về API. */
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
