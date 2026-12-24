import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  formatMoneyInput,
  maxManualCollectAmount,
  parseMoneyDigits,
  roundUpThousand,
} from '@/utils/format';
import { MoneyInput } from './money-input';

function ControlledMoneyInput({
  min,
  max,
  initialValue = '',
  onChangeSpy,
}: {
  min?: number;
  max?: number;
  initialValue?: string;
  onChangeSpy?: (next: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  return (
    <label>
      Số tiền
      <MoneyInput
        min={min}
        max={max}
        value={value}
        onValueChange={(next) => {
          setValue(next);
          onChangeSpy?.(next);
        }}
      />
    </label>
  );
}

describe('formatMoneyInput / parseMoneyDigits', () => {
  it('formats Vietnamese thousand separators every 3 digits', () => {
    expect(parseMoneyDigits('242.000')).toBe('242000');
    expect(parseMoneyDigits('242,000 đ')).toBe('242000');
    expect(parseMoneyDigits('00242000')).toBe('242000');
    expect(parseMoneyDigits('0')).toBe('0');

    expect(formatMoneyInput('')).toBe('');
    expect(formatMoneyInput('900')).toBe('900');
    expect(formatMoneyInput('2420')).toBe('2.420');
    expect(formatMoneyInput('242000')).toBe('242.000');
    expect(formatMoneyInput('1234567')).toBe('1.234.567');

    expect(roundUpThousand(240774)).toBe(241000);
    expect(roundUpThousand(241000)).toBe(241000);
    expect(maxManualCollectAmount(240774, 'cash')).toBe(241000);
    expect(maxManualCollectAmount(240774, 'other')).toBe(241000);
    expect(maxManualCollectAmount(240774, 'bank_transfer')).toBe(240774);
  });
});

describe('MoneyInput', () => {
  it('displays formatted dots while storing raw numeric digits', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledMoneyInput onChangeSpy={onChangeSpy} />);
    const input = screen.getByLabelText('Số tiền') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '242000' } });
    expect(input.value).toBe('242.000');
    expect(onChangeSpy).toHaveBeenLastCalledWith('242000');

    fireEvent.change(input, { target: { value: '242.000 đ' } });
    expect(input.value).toBe('242.000');
    expect(onChangeSpy).toHaveBeenLastCalledWith('242000');
  });

  it('deletes the preceding digit when pressing Backspace right after a dot', () => {
    const onChangeSpy = vi.fn();
    render(<ControlledMoneyInput initialValue="242000" onChangeSpy={onChangeSpy} />);
    const input = screen.getByLabelText('Số tiền') as HTMLInputElement;
    expect(input.value).toBe('242.000');

    input.focus();
    input.setSelectionRange(4, 4); // "242.|000"
    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(input.value).toBe('24.000');
    expect(onChangeSpy).toHaveBeenLastCalledWith('24000');
    expect(input.selectionStart).toBe(2);
  });

  it('preserves caret position after inserting digits in the middle', () => {
    render(<ControlledMoneyInput initialValue="242000" />);
    const input = screen.getByLabelText('Số tiền') as HTMLInputElement;
    input.focus();

    fireEvent.change(input, { target: { value: '2942.000', selectionStart: 2 } });
    expect(input.value).toBe('2.942.000');
    expect(input.selectionStart).toBe(3); // "2.9|42.000"
  });

  it('enforces min and max through custom validity', () => {
    render(<ControlledMoneyInput min={1} max={300000} initialValue="0" />);
    const input = screen.getByLabelText('Số tiền') as HTMLInputElement;
    expect(input.validity.valid).toBe(false);

    fireEvent.change(input, { target: { value: '242000' } });
    expect(input.validity.valid).toBe(true);

    fireEvent.change(input, { target: { value: '350000' } });
    expect(input.validity.valid).toBe(false);
  });
});
