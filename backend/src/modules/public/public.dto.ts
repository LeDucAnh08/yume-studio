import type { SqlUnit } from '../../mysql/database';

/** Chuyển đổi số lượng lớp và trường sang DTO thống kê portfolio. */
export function portfolioStatsDto(row: Record<string, any>) {
  return { classes: Number(row.classes), schools: Number(row.schools) };
}

/** Tạo DTO trang phục cho thuê công khai kèm tồn kho theo kích cỡ. */
export function publicCostumeDto(
  row: Record<string, any>,
  dto: Record<string, any>,
  availableBySize: Record<string, number>,
  rentalDays: number,
) {
  return {
    _id: dto._id,
    name: dto.name,
    description: dto.description,
    imageUrl: row.image_url || undefined,
    gender: dto.gender,
    itemKind: dto.itemKind,
    categoryId: dto.type?._id || null,
    category: dto.type?.name || null,
    rentalPrice: dto.rentalPrice,
    rentalDailyPrice: dto.rentalDailyPrice,
    rentalSecurityDeposit: dto.rentalSecurityDeposit,
    compensationPrice: dto.compensationPrice,
    rentalDays,
    availableBySize,
    sizes: Object.keys(availableBySize).sort(),
  };
}

/** Tạo DTO trang phục thuộc gói chụp kỷ yếu kèm số lượng khả dụng theo size. */
export function publicPackageCostumeDto(
  dto: Record<string, any>,
  availableBySize: Record<string, number>,
) {
  return {
    _id: dto._id,
    name: dto.name,
    description: dto.description,
    gender: dto.gender,
    typeId: dto.type?._id,
    typeName: dto.type?.name,
    availableBySize,
    sizes: Object.keys(availableBySize),
  };
}

/** Tạo DTO thông tin lớp học cho cổng truy cập công khai. */
export async function publicCustomerInfoDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: await unit.external('classYearbook', row.id, 'classes'),
    className: row.class_name,
    school: row.school,
  };
}

/** Tạo DTO lịch chụp của lớp để hiển thị ở trang công khai. */
export async function publicCustomerScheduleDto(
  unit: SqlUnit,
  cls: Record<string, any>,
  dto: Record<string, any>,
) {
  return {
    _id: dto._id,
    shootDate: dto.shootDate,
    startTime: dto.startTime,
    endTime: dto.endTime,
    location: dto.location,
    status: dto.status,
    package: dto.package ? { _id: dto.package._id, name: dto.package.name } : null,
    customer: {
      _id: await unit.external('classYearbook', cls.id, 'classes'),
      className: cls.class_name,
      school: cls.school,
    },
    costumes: dto.costumes.map(({ inventory: _inventory, ...value }: Record<string, any>) => value),
  };
}

/** Tạo DTO trạng thái rảnh hoặc bận của thợ chụp trong khung giờ được chọn. */
export async function photographerAvailabilityDto(
  unit: SqlUnit,
  row: Record<string, any>,
  available: boolean,
) {
  return {
    _id: await unit.external('users', row.id, 'users'),
    name: row.name || row.username,
    status: available ? 'available' : 'busy',
    conflicts: available ? [] : ['Thợ có lịch hoặc đang giữ lịch trong khoảng này.'],
    schedules: [],
  };
}
