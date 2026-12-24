// Role IDs are stable: retired IDs 2, 4 and 5 must never be reassigned.
export type UserRole = 0 | 1 | 3 | 6 | 7;

export const ROLE_LABELS: Record<UserRole, string> = {
  0: 'Admin',
  1: 'Admin',
  3: 'Thợ chụp ảnh',
  6: 'Khách hàng',
  7: 'Sale',
};

export interface User {
  _id: string;
  username: string;
  name?: string;
  email?: string;
  emailVerifiedAt?: string | null;
  roles: UserRole[];
  isActive: boolean;
  createdAt?: string;
}

export type ClassPipelineStage =
  | 'not_started'
  | 'contacting'
  | 'contacted'
  | 'deposited'
  | 'not_shot'
  | 'shot'
  | 'printing_pending'
  | 'completed'
  | 'lost'
  | 'deposit_cancelled';

export interface ClassActivityEntry {
  _id: string;
  type: 'created' | 'stage_change' | 'note' | 'folder_created' | 'contract_created' | 'updated';
  fromStage?: ClassPipelineStage;
  toStage?: ClassPipelineStage;
  note?: string;
  actorId?: string;
  actorName: string;
  at: string;
}

export interface ContractExtraService {
  name: string;
  quantity: number;
  unitPrice: number;
  total: number;
  note?: string;
}

export interface ClassContractData {
  contractNumber: string;
  signedDate: string;
  packageId?: string;
  packageName: string;
  pricePerMember: number;
  shootDate?: string | null;
  location?: string;
  total: number;
  totalMale: number;
  totalFemale: number;
  studentsPerCrew?: number | null;
  recommendedPhotographers: number;
  photographerCount: number;
  videographerCount: number;
  durationLabel: string;
  editingScopeLabel: string;
  deliveryDays?: number | null;
  costumeSummary?: string[];
  printGiftSummary?: string;
  extraServices: ContractExtraService[];
  extraServicesTotal: number;
  packageSubtotal: number;
  totalAmount: number;
  totalAmountInWords: string;
  depositAmount: number;
  depositDate?: string | null;
  remainingAmount: number;
  depositMethodText: string;
  partyB: {
    companyName: string;
    address: string;
    representative: string;
    role: string;
    cccd: string;
    phone: string;
    bankAccountName: string;
    bankAccountNumber: string;
    bankName: string;
  };
  createdAt: string;
  createdByName: string;
}

export interface Customer {
  _id: string;
  className: string;
  school?: string;
  contactName: string;
  contactPhone: string;
  contactAddress: string;
  total: number;
  totalMale?: number;
  totalFemale?: number;
  notes?: string;
  pipelineStage?: ClassPipelineStage;
  customerSource?: string;
  assignedSale?: { _id: string; name?: string; username: string } | null;
  createdBy?: string;
  createdByUser?: { _id: string; name?: string; username: string } | null;
  expectedShootDate?: string | null;
  depositAmount?: number;
  depositDate?: string | null;
  selectedPackage?: { _id: string; name: string; pricePerMember?: number } | null;
  driveFolderId?: string;
  driveFolderUrl?: string;
  contractUrl?: string;
  contractData?: ClassContractData | null;
  feedbackUrl?: string;
  activityLogs?: ClassActivityEntry[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CostumeType {
  _id: string;
  name: string;
  description?: string;
  createdAt?: string;
}

export interface Costume {
  _id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  gender: 'male' | 'female' | 'unisex';
  type?: string;
  itemKind?: 'clothing' | 'accessory';
  isRentalItem?: boolean;
  rentalPrice?: number;
  rentalDailyPrice?: number | null;
  rentalSecurityDeposit?: number | null;
  compensationPrice?: number | null;
  inventory?: CostumeInventory[];
  createdAt?: string;
}

export interface CostumeInventory {
  size: string;
  quantity: number;
  condition: 'good' | 'repair' | 'damaged' | 'retired';
}

export interface RentalCatalogItem {
  _id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  gender: 'male' | 'female' | 'unisex';
  itemKind: 'clothing' | 'accessory';
  categoryId?: string | null;
  category?: string | null;
  rentalPrice: number;
  rentalDailyPrice?: number | null;
  rentalSecurityDeposit?: number | null;
  compensationPrice?: number | null;
  availableBySize?: Record<string, number>;
  rentalDays?: number;
  sizes: string[];
}

export interface RentalCatalogFilters {
  receiveDate?: string;
  returnDate?: string;
  itemKind?: 'clothing' | 'accessory';
  categoryId?: string;
  size?: string;
  minPrice?: number;
  maxPrice?: number;
}

/** Populated Costume returned by GET endpoints (type is populated). */
export interface CostumeResponse extends Omit<Costume, 'type'> {
  type?: CostumeType;
}

export interface PackageImage {
  id: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}

export interface PackageDetails {
  audience: string;
  deliverables?: string;
  shootScope?: string;
  pricingConditions?: string;
  benefits: string[];
  exclusions: string[];
  itinerary: Array<{ time: string; title: string; description: string }>;
  process: Array<{ title: string; description: string }>;
  extraCosts: Array<{ name: string; priceLabel: string; condition: string }>;
  preparationNotes: string;
  depositPolicy: string;
  cancellationPolicy: string;
  priceNotes: string;
  gallery: PackageImage[];
}

export interface PrintGiftConfig {
  enabled: boolean;
  quantity: number;
  sizeId?: string;
  sizeName?: string;
  materialId?: string;
  materialName?: string;
  includeFrame: boolean;
  includeGlass: boolean;
  allowCustomConfig: boolean;
  extraPrintPrice: number;
  validDays?: number | null;
}

export interface Package {
  _id: string;
  name: string;
  pricePerMember: number;
  depositPercent?: number;
  depositHoldHours?: number;
  updatedAt?: string;
  duration?: 'full_day' | 'half_day' | 'two_thirds_day';
  costumes?: CostumeType[];
  crewRatio?: string;
  editingScope?: 'full' | 'partial';
  deliveryDays?: number;
  studentsPerCrew?: number;
  description?: string;
  isPopular?: boolean;
  details?: PackageDetails;
  detailsVersion?: number;
  printGift?: PrintGiftConfig;
  createdAt?: string;
}

/**
 * Schedule model — relations are stored as ObjectId strings.
 * Use this type for create/update payloads.
 * For populated GET responses, use `ScheduleResponse` instead.
 */
export interface Schedule {
  _id: string;
  customer: string;
  package: string | null;
  costumes: string[];
  workflowBooking?: string;
  conceptOrder?: string;
  conceptTitle?: string;
  costumeReservations?: ScheduleCostumeReservation[];
  shootDate: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  leadPhotographer: string | null;
  supportPhotographers: string[];
  bookedBy: string | null;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled';
  notes?: string;
  contractUrl?: string;
  driveFolderUrl?: string;
  driveFolderId?: string;
  createdAt?: string;
}

export interface ScheduleCostumeReservation {
  costume: string;
  size: string;
  quantity: number;
  receiveDate: string;
  returnDate: string;
}

/** Populated Schedule returned by GET endpoints (backend uses `.populate`). */
export interface ScheduleResponse extends Omit<
  Schedule,
  'customer' | 'package' | 'costumes' | 'leadPhotographer' | 'supportPhotographers' | 'bookedBy'
> {
  customer: Customer;
  package: Package | null;
  costumes: Costume[];
  leadPhotographer: User | null;
  supportPhotographers: User[];
  bookedBy: User | null;
}

export interface Category {
  _id: string;
  name: string;
  type: 'income' | 'expense';
  isDefault: boolean;
  createdBy?: string;
}

/**
 * Transaction model — relations are stored as ObjectId strings.
 * Use this type for create/update payloads.
 * For populated GET responses, use `TransactionResponse` instead.
 */
export interface Transaction {
  _id: string;
  customer: string | null;
  type: 'income' | 'expense';
  amount: number;
  categoryId: string;
  description?: string;
  date: string;
  createdBy: string | null;
  accountantRefunded?: boolean;
  createdAt?: string;
}

/** Populated Transaction returned by GET endpoints. */
export interface TransactionResponse extends Omit<
  Transaction,
  'customer' | 'categoryId' | 'createdBy'
> {
  customer: Customer | null;
  categoryId: Category;
  createdBy: User | null;
  paymentSource?: string | null;
  providerReceipt?: string;
  workflowPayment?: string;
  rentalPayment?: string;
  conceptPayment?: string;
  workflowBooking?: string;
  rentalOrder?: string;
  conceptOrder?: string;
  isManualEditable?: boolean;
}

export interface TransactionTotals {
  income: number;
  incomeCount: number;
  expense: number;
  expenseCount: number;
  profit: number;
  unrefundedAmount: number;
  unrefundedCount: number;
}

export interface TransactionSummaryRow {
  _id: string | null;
  customer?: Customer;
  income: number;
  expense: number;
  profit: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalMale?: number;
  totalFemale?: number;
}

export interface Student {
  _id: string;
  customer: string;
  name: string;
  gender: 'male' | 'female';
  height?: number;
  weight?: number;
  notes?: string;
  costumes: string[];
  createdAt?: string;
}

/** Populated Student returned by GET endpoints. */
export interface StudentResponse extends Omit<Student, 'costumes'> {
  costumes: Costume[];
}

export interface FeedbackItem {
  rating: number;
  description?: string;
}

export interface Feedback {
  _id: string;
  customer: string | null;
  phone?: string;
  crewFeedback?: FeedbackItem;
  albumFeedback?: FeedbackItem;
  content?: string;
  suggestion?: string;
  rating?: number;
  comment?: string;
  targetType?: 'studio' | 'package' | 'concept';
  targetId?: string;
  targetName?: string;
  imageUrl?: string;
  isPublished?: boolean;
  displayOrder?: number;
  isRead: boolean;
  createdAt: string;
}

/** Populated Feedback returned by GET endpoints. */
export interface FeedbackResponse extends Omit<Feedback, 'customer'> {
  customer: Customer | null;
}

/**
 * Public (unauthenticated) schedule shape returned by `/public/schedules/:customer`.
 * Intentionally narrower than `ScheduleResponse` to avoid leaking staff / booking info.
 */
export interface PublicScheduleResponse {
  _id: string;
  shootDate: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  status: Schedule['status'];
  customer: Pick<Customer, '_id' | 'className' | 'school'>;
  costumes: Costume[];
  package: {
    _id: string;
    name: string;
  } | null;
}

// ---------------------------------------------------------------------------
// Standard API response envelopes (matches backend sendResponse utility)
// ---------------------------------------------------------------------------

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalMale?: number;
  totalFemale?: number;
  totalRead?: number;
  totalUnread?: number;
}

export interface PaginatedApiResponse<T> {
  success: boolean;
  message: string;
  data: T[];
  pagination: PaginationMeta;
}
