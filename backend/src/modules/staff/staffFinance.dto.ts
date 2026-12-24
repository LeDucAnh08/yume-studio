import { integer, type SqlUnit } from '../../mysql/database';
import { classDto, staffPerson } from './staffData.dto';
import { findClassByIdForSummary, loadTransactionDtoRelations } from './staffFinance.repository';

/** Chuyển đổi bản ghi danh mục thu chi sang định dạng DTO trả về API. */
export async function categoryDto(unit: SqlUnit, row: Record<string, any>) {
  return {
    _id: await unit.external('finance_categories', row.id, 'categories'),
    name: row.name,
    type: row.type,
    isDefault: !!row.is_default,
    createdBy: row.created_by ? await unit.external('users', row.created_by, 'users') : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Kiểm tra bản ghi thu chi có phải giao dịch nhập tay được phép tự chỉnh sửa/xóa hay không. */
export function isManualEditableTransaction(row: Record<string, any>): boolean {
  if (row.payment_id) return false;
  if (row.provider_receipt_id) return false;
  if (row.order_id) return false;
  if (row.payment_source && row.payment_source !== 'manual') return false;
  return true;
}

/** Chuyển đổi bản ghi giao dịch tài chính sang định dạng DTO kèm thông tin liên kết. */
export async function transactionDto(unit: SqlUnit, row: Record<string, any>, populate = true) {
  const { cls, cat, order } = await loadTransactionDtoRelations(unit, row);
  const service = order?.service_type,
    paymentField =
      service === 'yearbook'
        ? 'workflowPayment'
        : service === 'rental'
          ? 'rentalPayment'
          : 'conceptPayment',
    orderField =
      service === 'yearbook'
        ? 'workflowBooking'
        : service === 'rental'
          ? 'rentalOrder'
          : 'conceptOrder';
  return {
    _id: await unit.external('finance_transactions', row.id, 'transactions'),
    customer: cls
      ? populate
        ? await classDto(unit, cls)
        : await unit.external('classYearbook', row.class_id, 'classes')
      : null,
    type: row.type,
    amount: integer(row.amount),
    categoryId: cat
      ? populate
        ? await categoryDto(unit, cat)
        : await unit.external('finance_categories', cat.id, 'categories')
      : null,
    description: row.description,
    date: row.transaction_at,
    createdBy: populate
      ? await staffPerson(unit, row.created_by)
      : row.created_by
        ? await unit.external('users', row.created_by, 'users')
        : undefined,
    accountantRefunded: !!row.refund_processed,
    paymentSource: row.payment_source,
    isManualEditable: isManualEditableTransaction(row),
    providerReceipt: row.provider_receipt_id
      ? await unit.external('sepay_receipts', row.provider_receipt_id, 'sepayreceipts')
      : undefined,
    ...(row.order_id
      ? {
          [orderField]: await unit.external(
            'orders',
            row.order_id,
            service === 'yearbook'
              ? 'bookings'
              : service === 'rental'
                ? 'rentalorders'
                : 'conceptorders',
          ),
        }
      : {}),
    ...(row.payment_id ? { [paymentField]: await unit.external('payments', row.payment_id) } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Chuyển đổi dữ liệu tổng hợp thu, chi và lợi nhuận theo lớp sang DTO. */
export async function transactionSummaryDto(unit: SqlUnit, row: Record<string, any>) {
  const cls = row.id ? await findClassByIdForSummary(unit, row.id) : null;
  return {
    _id: cls ? await unit.external('classYearbook', cls.id, 'classes') : null,
    customer: cls ? await classDto(unit, cls) : undefined,
    income: Number(row.income),
    expense: Number(row.expense),
    profit: Number(row.income) - Number(row.expense),
  };
}
