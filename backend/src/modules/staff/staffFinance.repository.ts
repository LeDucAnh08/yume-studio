import { SqlProblem, type SqlUnit } from '../../mysql/database';

export async function resolveFinanceCategoryId(unit: SqlUnit, value: unknown) {
  return unit.resolve('finance_categories', value, ['categories']);
}

export async function findFinanceCategoryById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM finance_categories WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [id]);
}

export async function categoryRow(unit: SqlUnit, value: unknown, lock = false) {
  const id = await resolveFinanceCategoryId(unit, value),
    row = await findFinanceCategoryById(unit, id, lock);
  if (!row) throw new SqlProblem(404, 'Không tìm thấy danh mục.');
  return row;
}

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

export async function resolveFinanceFilterTarget(
  unit: SqlUnit,
  table: string,
  collections: readonly string[],
  value: unknown,
) {
  return unit.resolve(table, value, [...collections]);
}

export async function resolveUserId(unit: SqlUnit, value: unknown) {
  return unit.resolve('users', value, ['users']);
}

export async function findUserExists(unit: SqlUnit, userId: string) {
  return unit.one('SELECT id FROM users WHERE id=?', [userId]);
}

export async function listFinanceCategories(unit: SqlUnit, type: string | null) {
  return unit.rows(
    `SELECT * FROM finance_categories${type ? ' WHERE type=?' : ''} ORDER BY type,name,id`,
    type ? [type] : [],
  );
}

export async function insertFinanceCategory(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_categories', data);
}

export async function updateFinanceCategory(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('finance_categories', 'id', id, data);
}

export async function hasFinanceCategoryTransactions(unit: SqlUnit, categoryId: unknown) {
  return unit.one('SELECT id FROM finance_transactions WHERE category_id=? LIMIT 1', [categoryId]);
}

export async function deleteFinanceCategory(unit: SqlUnit, categoryId: unknown) {
  return unit.execute('DELETE FROM finance_categories WHERE id=?', [categoryId]);
}

export async function queryTransactionSummaryByClass(unit: SqlUnit, where: string, args: any[]) {
  return unit.rows(
    `SELECT class_id AS id,SUM(IF(type='income',amount,0)) AS income,SUM(IF(type='expense',amount,0)) AS expense FROM finance_transactions WHERE ${where} GROUP BY class_id`,
    args,
  );
}

export async function findClassByIdForSummary(unit: SqlUnit, classId: unknown) {
  return unit.one('SELECT * FROM classYearbook WHERE id=?', [classId]);
}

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

export async function resolveFinanceTransactionId(unit: SqlUnit, value: unknown) {
  return unit.resolve('finance_transactions', value, ['transactions']);
}

export async function findFinanceTransactionById(unit: SqlUnit, id: string, lock = false) {
  return unit.one(`SELECT * FROM finance_transactions WHERE id=?${lock ? ' FOR UPDATE' : ''}`, [
    id,
  ]);
}

export async function insertFinanceTransaction(unit: SqlUnit, data: Record<string, unknown>) {
  return unit.insert('finance_transactions', data);
}

export async function updateFinanceTransaction(
  unit: SqlUnit,
  id: string,
  data: Record<string, unknown>,
) {
  return unit.update('finance_transactions', 'id', id, data);
}

export async function deleteFinanceTransaction(unit: SqlUnit, id: unknown) {
  return unit.execute('DELETE FROM finance_transactions WHERE id=?', [id]);
}
