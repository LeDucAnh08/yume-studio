import type { SqlUnit } from '../../mysql/database';

export function portfolioStatsDto(row: Record<string, any>) {
  return { classes: Number(row.classes), schools: Number(row.schools) };
}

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

export async function publicCustomerInfoDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: await unit.external('classYearbook', row.id, 'classes'),
    className: row.class_name,
    school: row.school,
  };
}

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
