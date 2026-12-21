export const USERNAME_PATTERN = /^[a-z0-9._-]{3,40}$/;

/** Trim, lowercase và validate username theo USERNAME_PATTERN, trả null nếu không hợp lệ. */
export const normalizeUsername = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return USERNAME_PATTERN.test(normalized) ? normalized : null;
};

/** Trim chuỗi và kiểm tra độ dài tối đa (bắt buộc khác rỗng khi required=true), trả null nếu sai. */
export const trimmedText = (value: unknown, maxLength: number, required = true): string | null => {
  if (typeof value !== 'string') return required ? null : '';
  const normalized = value.trim();
  if ((required && !normalized) || normalized.length > maxLength) return null;
  return normalized;
};

/** Parse giá trị thành safe integer trong khoảng [minimum, maximum], trả null nếu ngoài phạm vi. */
export const boundedInteger = (value: unknown, minimum: number, maximum: number): number | null => {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) return null;
  return parsed;
};
