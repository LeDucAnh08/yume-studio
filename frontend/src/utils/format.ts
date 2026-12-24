export const formatCurrency = (amount: number): string =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

export const parseMoneyDigits = (raw: string): string =>
  raw.replace(/\D/g, '').replace(/^0+(?=\d)/, '');

export const formatMoneyInput = (value: string | number | null | undefined): string => {
  if (value === null || value === undefined || value === '') return '';
  const digits = parseMoneyDigits(String(value));
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

export const roundUpThousand = (amount: number): number =>
  amount > 0 ? Math.ceil(amount / 1000) * 1000 : 0;

export const maxManualCollectAmount = (due: number, method: string): number =>
  due > 0 && (method === 'cash' || method === 'other') ? roundUpThousand(due) : Math.max(0, due);

export const formatDate = (dateStr: string): string => {
  const d = new Date(dateStr);
  return d.toLocaleDateString('vi-VN');
};

export const formatDateTime = (dateStr: string): string => {
  const d = new Date(dateStr);
  return d.toLocaleString('vi-VN');
};
