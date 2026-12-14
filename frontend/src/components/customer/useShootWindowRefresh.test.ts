import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useShootWindowRefresh } from './useShootWindowRefresh';

describe('shoot list freshness', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T02:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('keeps recent data on focus and revalidates once after one minute', () => {
    const reload = vi.fn();
    renderHook(() => useShootWindowRefresh([], reload));
    act(() => {
      for (let count = 0; count < 5; count++) window.dispatchEvent(new Event('focus'));
    });
    expect(reload).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(60000);
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('refreshes at the confirmed shoot boundary even within the freshness period', () => {
    const reload = vi.fn();
    const startAt = new Date(Date.now() + 5000).toISOString();
    const endAt = new Date(Date.now() + 10000).toISOString();
    renderHook(() => useShootWindowRefresh([{ shootWindow: { startAt, endAt } }], reload));
    act(() => vi.advanceTimersByTime(5000));
    expect(reload).toHaveBeenCalledOnce();
    act(() => window.dispatchEvent(new Event('focus')));
    expect(reload).toHaveBeenCalledOnce();
  });

  it('catches a boundary missed while the browser suspended its timers', () => {
    const reload = vi.fn();
    const startAt = new Date(Date.now() + 5000).toISOString();
    const endAt = new Date(Date.now() + 10000).toISOString();
    renderHook(() => useShootWindowRefresh([{ shootWindow: { startAt, endAt } }], reload));
    act(() => {
      vi.setSystemTime(new Date(Date.now() + 6000));
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(reload).toHaveBeenCalledOnce();
  });
});
