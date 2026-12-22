import { SqlProblem, type SqlUnit } from '../../mysql/database';

/** Resolve external ID của danh mục thu chi (categories) sang ID nội bộ trong finance_categories. */
export async function resolveFinanceCategoryId(unit: SqlUnit, value: unknown) {
  return unit.resolve('finance_categories', value, ['categories']);
}

/** Tìm bản ghi trong finance_categories theo ID, hỗ trợ FOR UPDATE khi lock=true. */
export async function findFinanceCategoryById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM finance_categories WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

/** Resolve ID và lấy bản ghi finance_categories (hỗ trợ FOR UPDATE), ném lỗi 404 nếu không tồn tại. */
export async function categoryRow(unit: SqlUnit, value: unknown, lock = false) {
  const id = await resolveFinanceCategoryId(unit, value),
    row = await findFinanceCategoryById(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy danh mục.');
  return row;
}

/** Tải các bản ghi lớp học, danh mục và đơn hàng liên quan của một giao dịch. */
export async function loadTransactionDtoRelations(unit: SqlUnit, row: Record<string, any>) {
  const cls = row.class_id
      ? await unit.one('SELECT * FROM classYearbook WHERE id=?', [row.class_id])
      : null,
    cat = await unit.one('SELECT * FROM finance_categories WHERE id=?', [row.category_id]),
    order = row.order_id
      ? await unit.one('SELECT service_type FROM orders WHERE id=?', [row.order_id])
      : null;
  return { cls, cat, order };
}

/** Resolve external ID của đối tượng lọc (lớp, danh mục hoặc user) sang ID nội bộ trong bảng tương ứng. */
export async function resolveFinanceFilterTarget(
  unit: SqlUnit,
  table: string,
  collections: readonly string[],
  value: unknown,
) {
  return unit.resolve(table, value, [...collections]);
}

/** Resolve external ID của user sang ID nội bộ trong bảng users. */
export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

/** Kiểm tra sự tồn tại của người dùng theo ID. */
export async function findUserExists(unit: SqlUnit, userId: string) {
  return unit.one('SELECT id FROM users WHERE id=?', [userId]);
}

/** Truy vấn danh sách danh mục thu chi theo loại thu hoặc chi. */
export async function listFinanceCategories(unit: SqlUnit, type: string | null) {
  return unit.rows(
    `SELECT * FROM finance_categories${type ? ' WHERE type=?' : ''} ORDER BY type,name,id`,
    type ? [type] : [],
  );
}

/** Thêm mới một bản ghi danh mục thu chi. */
export async function insertFinanceCategory(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_categories', data);
}

/** Cập nhật bản ghi danh mục thu chi theo ID. */
export async function updateFinanceCategory(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('finance_categories', 'id', id, data);
}

/** Kiểm tra danh mục đã có giao dịch tài chính nào sử dụng hay chưa. */
export async function hasFinanceCategoryTransactions(unit: SqlUnit, categoryId: unknown) {
  return unit.one('SELECT id FROM finance_transactions WHERE category_id=? LIMIT 1', [categoryId]);
}

/** Xóa danh mục thu chi khỏi cơ sở dữ liệu theo ID. */
export async function deleteFinanceCategory(unit: SqlUnit, categoryId: unknown) {
  return unit.execute('DELETE FROM finance_categories WHERE id=?', [categoryId]);
}

/** Truy vấn tổng tiền thu và chi được nhóm theo từng lớp học. */
export async function queryTransactionSummaryByClass(unit: SqlUnit, where: string, args: any[]) {
  return unit.rows(
    `SELECT class_id AS id,SUM(IF(type='income',amount,0)) AS income,SUM(IF(type='expense',amount,0)) AS expense FROM finance_transactions WHERE ${where} GROUP BY class_id`,
    args,
  );
}

/** Tìm thông tin lớp học theo ID để hiển thị trong báo cáo tổng hợp. */
export async function findClassByIdForSummary(unit: SqlUnit, classId: unknown) {
  return unit.one('SELECT * FROM classYearbook WHERE id=?', [classId]);
}

/** Truy vấn danh sách giao dịch phân trang kèm thống kê tổng thu, chi và hoàn tiền. */
export async function queryFinanceTransactions(
  unit: SqlUnit,
  where: string,
  args: any[],
  sort: 'ASC' | 'DESC',
  limit: number,
  offset: number,
) {
  const [summary, rows] = await Promise.all([
    unit.one(
      `SELECT COUNT(*) AS total,COALESCE(SUM(IF(type='income',amount,0)),0) AS income,COALESCE(SUM(type='income'),0) AS incomeCount,COALESCE(SUM(IF(type='expense',amount,0)),0) AS expense,COALESCE(SUM(type='expense'),0) AS expenseCount,COALESCE(SUM(IF(type='expense' AND refund_processed=0,amount,0)),0) AS unrefundedAmount,COALESCE(SUM(type='expense' AND refund_processed=0),0) AS unrefundedCount FROM finance_transactions WHERE ${where}`,
      args,
    ),
    unit.rows(
      `SELECT * FROM finance_transactions WHERE ${where} ORDER BY transaction_at ${sort},id ${sort} LIMIT ? OFFSET ?`,
      [...args, limit, offset],
    ),
  ]);
  return { summary, rows };
}

/** Resolve external ID của giao dịch (transactions) sang ID nội bộ trong finance_transactions. */
export async function resolveFinanceTransactionId(unit: SqlUnit, value: unknown) {
  return unit.resolve('finance_transactions', value, ['transactions']);
}

/** Tìm bản ghi trong finance_transactions theo ID, hỗ trợ FOR UPDATE khi lock=true. */
export async function findFinanceTransactionById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM finance_transactions WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [
    id,
  ]);
}

/** Thêm mới một bản ghi giao dịch tài chính. */
export async function insertFinanceTransaction(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_transactions', data);
}

/** Cập nhật bản ghi giao dịch tài chính theo ID. */
export async function updateFinanceTransaction(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('finance_transactions', 'id', id, data);
}

/** Xóa bản ghi giao dịch tài chính khỏi cơ sở dữ liệu theo ID. */
export async function deleteFinanceTransaction(unit: SqlUnit, id: unknown) {
  return unit.execute('DELETE FROM finance_transactions WHERE id=?', [id]);
}
