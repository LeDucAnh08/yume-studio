import type { Package, PrintGiftConfig } from '../types';
import { DEFAULT_PRINT_GIFT } from './PrintGiftFields';

export interface PackageFormValues {
  name: string;
  pricePerMember: number;
  depositPercent: number;
  depositHoldHours: number;
  duration?: 'full_day' | 'half_day' | 'two_thirds_day';
  crewRatio?: string;
  editingScope?: 'full' | 'partial';
  deliveryDays?: number;
  studentsPerCrew?: number;
  description?: string;
  isPopular?: boolean;
}

export const emptyPackageValues = (): PackageFormValues => ({
  name: '',
  pricePerMember: undefined as unknown as number,
  depositPercent: 30,
  depositHoldHours: 24,
  duration: undefined,
  crewRatio: '',
  editingScope: 'full',
  deliveryDays: undefined,
  studentsPerCrew: undefined,
  description: '',
  isPopular: false,
});

export const packageToValues = (pkg: Package): PackageFormValues => ({
  name: pkg.name,
  pricePerMember: pkg.pricePerMember,
  depositPercent: pkg.depositPercent ?? 30,
  depositHoldHours: pkg.depositHoldHours ?? 24,
  duration: pkg.duration,
  crewRatio: pkg.crewRatio ?? '',
  editingScope: pkg.editingScope ?? 'full',
  deliveryDays: pkg.deliveryDays,
  studentsPerCrew: pkg.studentsPerCrew,
  description: pkg.description ?? '',
  isPopular: pkg.isPopular ?? false,
});

export const packagePrintGift = (pkg?: Package | null): PrintGiftConfig => ({
  ...DEFAULT_PRINT_GIFT,
  ...(pkg?.printGift || {}),
});
