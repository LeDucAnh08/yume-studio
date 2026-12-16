import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import api, { clearApiCache, createCachedAdapter } from './api';
import { SESSION_ENDED } from './authSession';

function makeToken(id: string): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ id, exp: Math.floor(Date.now() / 1000) + 3600 }));
  return `${header}.${payload}.sig`;
}

function makeResponse(config: InternalAxiosRequestConfig, data: unknown): AxiosResponse {
  return {
    data,
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  };
}

describe('api in-memory GET cache', () => {
  const originalAdapter = api.defaults.adapter;

  beforeEach(() => {
    clearApiCache();
    localStorage.clear();
  });

  afterEach(() => {
    api.defaults.adapter = originalAdapter;
    clearApiCache();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('caches GET requests within TTL and returns independent cloned objects', async () => {
    let calls = 0;
    const transport = vi.fn(async (config: InternalAxiosRequestConfig) => {
      calls += 1;
      return makeResponse(config, { items: [{ id: calls }] });
    });
    api.defaults.adapter = createCachedAdapter(transport);

    const first = await api.get('/packages');
    first.data.items.push({ id: 999 });
    const second = await api.get('/packages');

    expect(transport).toHaveBeenCalledTimes(1);
    expect(second.data).toEqual({ items: [{ id: 1 }] });
  });

  it('deduplicates concurrent GET requests into a single transport call', async () => {
    let resolvePending!: (res: AxiosResponse) => void;
    let pendingConfig!: InternalAxiosRequestConfig;
    const transport = vi.fn(
      (config: InternalAxiosRequestConfig) =>
        new Promise<AxiosResponse>((resolve) => {
          pendingConfig = config;
          resolvePending = resolve;
        }),
    );
    api.defaults.adapter = createCachedAdapter(transport);

    const p1 = api.get('/packages', { params: { page: 1 } });
    const p2 = api.get('/packages', { params: { page: 1 } });

    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    resolvePending(makeResponse(pendingConfig, { ok: true }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.data).toEqual({ ok: true });
    expect(r2.data).toEqual({ ok: true });
    expect(r1.data).not.toBe(r2.data);
  });

  it('invalidates cached GET responses after a successful mutation', async () => {
    let version = 0;
    const transport = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if ((config.method || 'get').toLowerCase() === 'get') {
        version += 1;
      }
      return makeResponse(config, { version });
    });
    api.defaults.adapter = createCachedAdapter(transport);

    const before = await api.get('/packages');
    expect(before.data).toEqual({ version: 1 });

    await api.post('/packages', { name: 'Gói mới' });
    const after = await api.get('/packages');

    expect(after.data).toEqual({ version: 2 });
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('clears cache on SESSION_ENDED or when Authorization header changes', async () => {
    let calls = 0;
    const transport = vi.fn(async (config: InternalAxiosRequestConfig) => {
      calls += 1;
      return makeResponse(config, { calls });
    });
    api.defaults.adapter = createCachedAdapter(transport);

    localStorage.setItem('token', makeToken('user-1'));
    expect((await api.get('/packages')).data).toEqual({ calls: 1 });

    window.dispatchEvent(new Event(SESSION_ENDED));
    expect((await api.get('/packages')).data).toEqual({ calls: 2 });

    localStorage.setItem('token', makeToken('user-2'));
    expect((await api.get('/packages')).data).toEqual({ calls: 3 });
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('bypasses cache for non-cacheable endpoints, blobs, and X-Skip-Cache', async () => {
    let calls = 0;
    const transport = vi.fn(async (config: InternalAxiosRequestConfig) => {
      calls += 1;
      return makeResponse(config, { calls });
    });
    api.defaults.adapter = createCachedAdapter(transport);

    await api.get('/auth/me');
    await api.get('/auth/me');
    await api.get('/payments/123');
    await api.get('/payments/123');
    await api.get('/concept-orders/availability');
    await api.get('/concept-orders/availability');
    await api.get('/print-orders/files/abc', { responseType: 'blob' });
    await api.get('/print-orders/files/abc', { responseType: 'blob' });
    await api.get('/packages', { headers: { 'X-Skip-Cache': '1' } });
    await api.get('/packages', { headers: { 'X-Skip-Cache': '1' } });

    expect(transport).toHaveBeenCalledTimes(10);
  });
});
