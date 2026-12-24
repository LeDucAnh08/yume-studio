import type { Request } from 'express';
import { integer, readSql, SqlProblem, transaction, type SqlUnit } from '../../mysql/database';
import type { SqlActor } from '../../mysql/http';
import { lockActor } from '../auth/auth.service';
import { text } from '../catalog/catalog.dto';
import { classRow, staffDate, staffPage } from './staffData.service';
import {
  categoryDto,
  isManualEditableTransaction,
  transactionDto,
  transactionSummaryDto,
} from './staffFinance.dto';
import {
  categoryRow,
  deleteFinanceCategory,
  deleteFinanceTransaction,
  findFinanceTransactionById,
  findUserExists,
  hasFinanceCategoryTransactions,
  insertFinanceCategory,
  insertFinanceTransaction,
  listFinanceCategories,
  queryFinanceTransactions,
  queryTransactionSummaryByClass,
  resolveFinanceFilterTarget,
  resolveFinanceTransactionId,
  resolveUserId,
  updateFinanceCategory,
  updateFinanceTransaction,
} from './staffFinance.repository';

export { categoryDto, transactionDto };

/** Kiểm tra loại giao dịch hợp lệ ('income' hoặc 'expense'), ném lỗi 400 nếu sai. */
function financeType(value: unknown) {
  if (!['income', 'expense'].includes(String(value)))
    throw new SqlProblem(400, 'Loại thu chi không hợp lệ.');
  return String(value);
}

/** Xây dựng điều kiện lọc SQL và danh sách tham số cho truy vấn giao dịch tài chính. */
async function financeFilter(unit: SqlUnit, query: Record<string, any>) {
  const where: string[] = ['1=1'],
    args: any[] = [];
  for (const [input, column, table, collections] of [
    ['customer', 'class_id', 'classYearbook', ['classes', 'customers']],
    ['categoryId', 'category_id', 'finance_categories', ['categories']],
    ['createdBy', 'created_by', 'users', ['users']],
  ] as const)
    if (query[input]) {
      where.push(`${column}=?`);
      args.push(await resolveFinanceFilterTarget(unit, table, collections, query[input]));
    }
  if (query.type) {
    where.push('type=?');
    args.push(financeType(query.type));
  }
  if (query.search) {
    where.push("LOCATE(?,COALESCE(description,''))>0");
    args.push(text(query.search, 200));
  }
  if (query.refundStatus) {
    if (!['refunded', 'unrefunded'].includes(String(query.refundStatus)))
      throw new SqlProblem(400, 'Trạng thái hoàn tiền không hợp lệ.');
    where.push("type='expense' AND refund_processed=?");
    args.push(query.refundStatus === 'refunded');
  }
  if (query.dateFrom) {
    where.push('transaction_at>=?');
    args.push(
      staffDate(
        /^\d{4}-\d{2}-\d{2}$/.test(String(query.dateFrom))
          ? query.dateFrom + 'T00:00:00+07:00'
          : query.dateFrom,
      ),
    );
  }
  if (query.dateTo) {
    where.push('transaction_at<?');
    args.push(
      /^\d{4}-\d{2}-\d{2}$/.test(String(query.dateTo))
        ? new Date(+staffDate(query.dateTo + 'T00:00:00+07:00') + 86400000)
        : new Date(+staffDate(query.dateTo) + 1),
    );
  }
  return { where: where.join(' AND '), args };
}

/** Trích xuất và kiểm tra dữ liệu đầu vào cho giao dịch tài chính. */
async function transactionInput(unit: SqlUnit, body: any) {
  const row: Record<string, any> = {};
  if ('customer' in body)
    row.class_id = body.customer ? (await classRow(unit, body.customer)).id : null;
  if ('type' in body) row.type = financeType(body.type);
  if ('amount' in body) row.amount = integer(body.amount, 'Số tiền', 0, 1000000000000);
  if ('categoryId' in body) row.category_id = (await categoryRow(unit, body.categoryId)).id;
  if ('description' in body) row.description = text(body.description, 10000, false);
  if ('date' in body) row.transaction_at = staffDate(body.date);
  if ('accountantRefunded' in body) {
    if (typeof body.accountantRefunded !== 'boolean')
      throw new SqlProblem(400, 'Trạng thái hoàn tiền không hợp lệ.');
    row.refund_processed = body.accountantRefunded;
  }
  if ('createdBy' in body) {
    row.created_by = body.createdBy ? await resolveUserId(unit, body.createdBy) : null;
    if (row.created_by && !(await findUserExists(unit, row.created_by)))
      throw new SqlProblem(400, 'Không tìm thấy người tạo.');
  }
  return row;
}

/** Lấy danh sách danh mục thu chi theo loại tùy chọn. */
export async function listCategories(rawType: unknown) {
  return readSql(async (unit) => {
    const type = rawType ? financeType(rawType) : null,
      rows = await listFinanceCategories(unit, type);
    return Promise.all(rows.map((row) => categoryDto(unit, row)));
  });
}

/** Tạo mới một danh mục thu chi. */
export async function createCategory(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1]),
      id = await insertFinanceCategory(unit, {
        name: text(body.name, 255),
        type: financeType(body.type),
        is_default: body.isDefault === true,
        created_by: user.sqlId,
        created_at: new Date(),
        updated_at: new Date(),
      });
    return categoryDto(unit, await categoryRow(unit, id));
  });
}

/** Cập nhật thông tin danh mục thu chi theo ID. */
export async function updateCategory(
  currentActor: SqlActor,
  categoryId: string,
  body: Record<string, any>,
) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await categoryRow(unit, categoryId, true),
      update: Record<string, any> = { updated_at: new Date() };
    if ('name' in body) update.name = text(body.name, 255);
    if ('type' in body) update.type = financeType(body.type);
    if ('isDefault' in body) update.is_default = body.isDefault === true;
    await updateFinanceCategory(unit, row.id, update);
    return categoryDto(unit, await categoryRow(unit, row.id));
  });
}

/** Xóa danh mục thu chi nếu chưa phát sinh giao dịch liên quan. */
export async function deleteCategory(currentActor: SqlActor, categoryId: string) {
  await transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await categoryRow(unit, categoryId, true);
    if (await hasFinanceCategoryTransactions(unit, row.id))
      throw new SqlProblem(409, 'Danh mục đang có giao dịch nên không thể xóa.');
    await deleteFinanceCategory(unit, row.id);
  });
}

/** Lấy thống kê tổng thu, chi và lợi nhuận nhóm theo lớp học. */
export async function getTransactionSummary(query: Record<string, any>) {
  return readSql(async (unit) => {
    const { where, args } = await financeFilter(unit, query),
      totals = await queryTransactionSummaryByClass(unit, where, args);
    return Promise.all(totals.map((row) => transactionSummaryDto(unit, row)));
  });
}

/** Lấy danh sách giao dịch tài chính có phân trang, lọc và tổng hợp số liệu. */
export async function listTransactions(req: Request) {
  const paging = staffPage(req);
  return readSql(async (unit) => {
    const { where, args } = await financeFilter(unit, req.query as Record<string, any>),
      sort = req.query.sort === 'date_asc' ? 'ASC' : 'DESC',
      { summary, rows } = await queryFinanceTransactions(
        unit,
        where,
        args,
        sort,
        paging.limit,
        paging.offset,
      ),
      totals = Object.fromEntries(
        Object.entries(summary!)
          .filter(([key]) => key !== 'total')
          .map(([key, value]) => [key, Number(value)]),
      );
    return {
      data: await Promise.all(rows.map((row) => transactionDto(unit, row))),
      pagination: {
        total: Number(summary!.total),
        page: paging.page,
        limit: paging.limit,
        totals: { ...totals, profit: totals.income - totals.expense },
      },
    };
  });
}

/** Resolve ID và lấy bản ghi finance_transactions (hỗ trợ FOR UPDATE), ném lỗi 404 nếu không tồn tại. */
async function loadTransaction(unit: SqlUnit, value: unknown, lock = false) {
  const id = await resolveFinanceTransactionId(unit, value),
    row = await findFinanceTransactionById(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy giao dịch.');
  return row;
}

/** Lấy thông tin chi tiết một giao dịch tài chính dưới dạng DTO. */
export async function getTransactionById(transactionId: string) {
  return readSql(async (unit) => transactionDto(unit, await loadTransaction(unit, transactionId)));
}

/** Tạo mới một giao dịch tài chính thủ công. */
export async function createTransaction(currentActor: SqlActor, body: Record<string, any>) {
  return transaction(async (unit) => {
    const user = await lockActor(unit, currentActor, [1]),
      row = await transactionInput(unit, body);
    for (const key of ['type', 'amount', 'category_id', 'transaction_at'])
      if (row[key] === undefined)
        throw new SqlProblem(400, 'Vui lòng nhập đầy đủ thông tin giao dịch.');
    const id = await insertFinanceTransaction(unit, {
      ...row,
      created_by: row.created_by ?? user.sqlId,
      refund_processed: row.refund_processed || false,
      created_at: new Date(),
      updated_at: new Date(),
    });
    return transactionDto(unit, await loadTransaction(unit, id), false);
  });
}

/** Cập nhật hoặc xóa giao dịch tài chính không gắn với bản ghi thanh toán đơn. */
export async function mutateTransaction(
  currentActor: SqlActor,
  method: 'put' | 'delete',
  transactionId: string,
  body: Record<string, any>,
) {
  return transaction(async (unit) => {
    await lockActor(unit, currentActor, [1]);
    const row = await loadTransaction(unit, transactionId, true);
    if (!isManualEditableTransaction(row))
      throw new SqlProblem(
        409,
        'Chỉ được phép sửa hoặc xóa các khoản thu chi nhập tay; các khoản chuyển khoản hoặc gắn với đơn hàng không thể tự chỉnh sửa.',
      );
    if (method === 'delete') {
      await deleteFinanceTransaction(unit, row.id);
      return null;
    }
    await updateFinanceTransaction(unit, row.id, {
      ...(await transactionInput(unit, body)),
      updated_at: new Date(),
    });
    return transactionDto(unit, await loadTransaction(unit, row.id), false);
  });
}
