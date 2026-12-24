import * as React from 'react';
import { Input, type InputProps } from './input';
import { formatMoneyInput, parseMoneyDigits } from '@/utils/format';

export interface MoneyInputProps extends Omit<
  InputProps,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max'
> {
  value: string | number;
  onValueChange: (digits: string) => void;
  min?: number | string;
  max?: number | string;
  inputComponent?: React.ComponentType<InputProps>;
}

const caretOffsetForDigits = (formatted: string, digitCount: number): number => {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    if (formatted[i] >= '0' && formatted[i] <= '9') {
      seen += 1;
      if (seen === digitCount) return i + 1;
    }
  }
  return formatted.length;
};

const assignRef = <T,>(ref: React.ForwardedRef<T>, value: T | null) => {
  if (typeof ref === 'function') {
    ref(value);
  } else if (ref) {
    ref.current = value;
  }
};

export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(
  (
    {
      value,
      onValueChange,
      min,
      max,
      inputComponent: InputComponent = Input,
      onKeyDown,
      inputMode = 'numeric',
      ...props
    },
    forwardedRef,
  ) => {
    const innerRef = React.useRef<HTMLInputElement | null>(null);
    const pendingDigitsBeforeCaretRef = React.useRef<number | null>(null);

    const rawDigits =
      value === '' || value === null || value === undefined ? '' : parseMoneyDigits(String(value));
    const displayValue = formatMoneyInput(rawDigits);

    const setRef = React.useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node;
        assignRef(forwardedRef, node);
      },
      [forwardedRef],
    );

    React.useLayoutEffect(() => {
      const targetDigits = pendingDigitsBeforeCaretRef.current;
      if (targetDigits === null) return;
      pendingDigitsBeforeCaretRef.current = null;
      const el = innerRef.current;
      if (!el || document.activeElement !== el) return;
      const nextCaret = caretOffsetForDigits(displayValue, targetDigits);
      el.setSelectionRange(nextCaret, nextCaret);
    }, [displayValue]);

    React.useEffect(() => {
      const el = innerRef.current;
      if (!el || typeof el.setCustomValidity !== 'function') return;
      if (!rawDigits) {
        el.setCustomValidity('');
        return;
      }
      const numeric = Number(rawDigits);
      if (min !== undefined && min !== '' && numeric < Number(min)) {
        el.setCustomValidity(`Giá trị phải lớn hơn hoặc bằng ${formatMoneyInput(String(min))}.`);
        return;
      }
      if (max !== undefined && max !== '' && numeric > Number(max)) {
        el.setCustomValidity(`Giá trị không được vượt quá ${formatMoneyInput(String(max))}.`);
        return;
      }
      el.setCustomValidity('');
    }, [rawDigits, min, max]);

    const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(event);
      if (event.defaultPrevented) return;
      if (event.key !== 'Backspace') return;

      const el = event.currentTarget;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      if (start === null || end === null || start !== end || start <= 1) return;
      if (el.value[start - 1] !== '.') return;

      event.preventDefault();
      const withoutDigitBeforeDot = el.value.slice(0, start - 2) + el.value.slice(start);
      pendingDigitsBeforeCaretRef.current = parseMoneyDigits(el.value.slice(0, start - 2)).length;
      onValueChange(parseMoneyDigits(withoutDigitBeforeDot));
    };

    const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
      const el = event.currentTarget;
      const nextRaw = el.value;
      const caret = el.selectionStart ?? nextRaw.length;
      pendingDigitsBeforeCaretRef.current = parseMoneyDigits(nextRaw.slice(0, caret)).length;
      onValueChange(parseMoneyDigits(nextRaw));
    };

    return (
      <InputComponent
        {...props}
        ref={setRef}
        type="text"
        inputMode={inputMode}
        value={displayValue}
        onKeyDown={handleKeyDown}
        onChange={handleChange}
      />
    );
  },
);
MoneyInput.displayName = 'MoneyInput';
