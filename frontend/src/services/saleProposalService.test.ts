import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getSalePreparation,
  startSalePreparation,
  stopSalePreparation,
  clearSalePreparationSession,
} from './saleProposalService';
import type { User } from '../types';
const sale: User = { _id: 'sale-1', username: 'sale', roles: [7], isActive: true };
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('user', JSON.stringify(sale));
});
describe('Sale preparation drafts', () => {
  it('discards unsaved forms on customer change and exit instead of caching them', () => {
    startSalePreparation(sale, { _id: 'client-1', name: 'An' }, 'yearbook');
    sessionStorage.setItem('yume.booking-draft.v4', JSON.stringify({ className: 'Lớp An' }));
    startSalePreparation(sale, { _id: 'client-2', name: 'Bình' }, 'yearbook');
    expect(sessionStorage.getItem('yume.booking-draft.v4')).toBeNull();
    sessionStorage.setItem('yume.booking-draft.v4', JSON.stringify({ className: 'Lớp Bình' }));
    stopSalePreparation();
    startSalePreparation(sale, { _id: 'client-1', name: 'An' }, 'yearbook');
    expect(sessionStorage.getItem('yume.booking-draft.v4')).toBeNull();
    expect(
      Object.keys(sessionStorage).filter((key) => key.startsWith('yume.sale-drafts.')),
    ).toEqual([]);
  });
  it.each(['yearbook', 'concept', 'rental'] as const)(
    'discards %s inputs and old caches on exit',
    (service) => {
      startSalePreparation(sale, { _id: 'client-1' }, service);
      for (const key of [
        'yume.booking-draft.v4',
        'yume-concept-draft-v1',
        'yume.rental-draft.v1',
        'yume.sale-drafts.sale-1.client-1.yearbook',
      ])
        sessionStorage.setItem(key, JSON.stringify({ note: 'Chưa lưu' }));
      stopSalePreparation();
      expect(getSalePreparation()).toBeNull();
      expect(sessionStorage.length).toBe(0);
    },
  );
  it('preserves customer drafts when no assisted preparation is active', () => {
    sessionStorage.setItem('yume.booking-draft.v4', 'customer-draft');
    clearSalePreparationSession();
    expect(sessionStorage.getItem('yume.booking-draft.v4')).toBe('customer-draft');
  });
  it('discards a previous document preparation even when pagehide did not run', async () => {
    startSalePreparation(sale, { _id: 'client-1' }, 'yearbook');
    sessionStorage.setItem('yume.booking-draft.v4', '{"className":"Chưa lưu"}');
    vi.resetModules();
    const reloaded = await import('./saleProposalService');
    expect(reloaded.getSalePreparation()).toBeNull();
    expect(sessionStorage.getItem('yume.booking-draft.v4')).toBeNull();
  });
  it('does not inherit another account preparation and clears private context on logout', () => {
    startSalePreparation(sale, { _id: 'client-1' }, 'yearbook');
    expect(getSalePreparation()?.clientId).toBe('client-1');
    stopSalePreparation();
    startSalePreparation(sale, { _id: 'client-1' }, 'yearbook');
    localStorage.setItem('user', JSON.stringify({ ...sale, _id: 'other', roles: [6] }));
    expect(getSalePreparation()).toBeNull();
    clearSalePreparationSession();
    expect(Object.keys(sessionStorage).filter((key) => key.startsWith('yume.sale-'))).toEqual([]);
  });
});
