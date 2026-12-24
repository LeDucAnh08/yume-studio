import type { SqlActor } from '../../mysql/http';

/** Kiểm tra người dùng có phải nhân viên vận hành (Admin hoặc Sale) hay không. */
export const isOperator = (user: Pick<SqlActor, 'roles'>) =>
  user.roles.some((role) => [1, 7].includes(role));
export const saleYearbookActions = [
  'package.approve',
  'photographer.assign',
  'quote.propose',
  'resources.confirm',
  'resources.costumes',
  'change.propose',
  'change.decline',
  'member-link.open',
  'member-link.close',
] as const;
export const saleConceptActions = ['assign', 'wardrobe'] as const;
export const saleRentalActions = [
  'quote.propose',
  'reject',
  'resources.confirm',
  'handover',
  'return',
  'change.propose',
  'overdue.cancel',
] as const;
