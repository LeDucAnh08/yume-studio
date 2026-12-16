import axios, {
  CanceledError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';
import { SESSION_ENDED, endSession, tokenExpiresAt } from './authSession';

const GET_CACHE_TTL_MS = 45_000;
const MAX_CACHE_ENTRIES = 120;

const NO_CACHE_URL_PATTERNS = [
  /^\/auth(?:\/|$)/i,
  /\/payments?(?:\/|$)/i,
  /\/deposit-payment(?:\/|$)/i,
  /\/sepay(?:\/|$)/i,
  /\/availability(?:\/|$)/i,
  /\/slots(?:\/|$)/i,
  /\/jobs(?:\/|$)/i,
  /\/operations(?:\/|$)/i,
  /\/album-sync(?:\/|$)/i,
  /\/image(?:\/|$|\?)/i,
  /\/files\/[^/?]+/i,
];

interface CacheEntry {
  expiresAt: number;
  response: AxiosResponse;
}

const responseCache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<AxiosResponse>>();
let cachedAuthHeader: string | undefined;

function cloneData<T>(data: T): T {
  if (data === null || data === undefined || typeof data !== 'object') return data;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(data);
    } catch {
      // Fallback for non-cloneable objects
    }
  }
  try {
    return JSON.parse(JSON.stringify(data)) as T;
  } catch {
    return data;
  }
}

export function clearApiCache(): void {
  responseCache.clear();
  inFlight.clear();
}

function isCacheableGet(config: InternalAxiosRequestConfig): boolean {
  if ((config.method || 'get').toLowerCase() !== 'get') return false;
  if (config.responseType && config.responseType !== 'json') return false;
  const skipHeader = config.headers?.['X-Skip-Cache'] ?? config.headers?.['x-skip-cache'];
  const cacheControl = config.headers?.['Cache-Control'] ?? config.headers?.['cache-control'];
  if (skipHeader === '1' || skipHeader === 'true') return false;
  if (typeof cacheControl === 'string' && cacheControl.toLowerCase().includes('no-cache')) {
    return false;
  }
  const url = config.url || '';
  if (NO_CACHE_URL_PATTERNS.some((pattern) => pattern.test(url))) return false;
  return true;
}

function setCacheEntry(key: string, response: AxiosResponse): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES && !responseCache.has(key)) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    expiresAt: Date.now() + GET_CACHE_TTL_MS,
    response,
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener(SESSION_ENDED, clearApiCache);
  window.addEventListener('storage', (event) => {
    if (event.key === 'token' || event.key === null) clearApiCache();
  });
}

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
});

export function createCachedAdapter(transport: AxiosAdapter): AxiosAdapter {
  return async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => {
    if (!isCacheableGet(config)) {
      return transport(config);
    }

    const authHeader =
      typeof config.headers?.Authorization === 'string' ? config.headers.Authorization : undefined;
    if (authHeader !== cachedAuthHeader) {
      clearApiCache();
      cachedAuthHeader = authHeader;
    }

    const key = api.getUri(config);
    const cached = responseCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return {
        ...cached.response,
        data: cloneData(cached.response.data),
        config,
      };
    }
    if (cached) responseCache.delete(key);

    const pending = inFlight.get(key);
    if (pending) {
      const res = await pending;
      return {
        ...res,
        data: cloneData(res.data),
        config,
      };
    }

    const requestPromise = transport(config).then(
      (res) => {
        inFlight.delete(key);
        if (res.status >= 200 && res.status < 300) {
          setCacheEntry(key, { ...res, data: cloneData(res.data) });
        }
        return res;
      },
      (err) => {
        inFlight.delete(key);
        throw err;
      },
    );
    inFlight.set(key, requestPromise);

    const res = await requestPromise;
    return {
      ...res,
      data: cloneData(res.data),
      config,
    };
  };
}

api.defaults.adapter = createCachedAdapter(axios.getAdapter(api.defaults.adapter));

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token && !['/auth/login', '/auth/register'].includes(config.url || '')) {
    if (tokenExpiresAt(token) <= Date.now()) {
      clearApiCache();
      endSession(token);
      if (config.url !== '/public/portfolio-stats')
        throw new CanceledError('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
      return config;
    }
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => {
    const method = (res.config?.method || 'get').toLowerCase();
    if (method !== 'get' && method !== 'head' && method !== 'options') {
      clearApiCache();
    }
    return res;
  },
  (error) => {
    if (error.response?.status === 401 && error.config?.url !== '/auth/login') {
      clearApiCache();
      const authorization = error.config?.headers?.Authorization;
      const requestToken =
        typeof authorization === 'string' && authorization.startsWith('Bearer ')
          ? authorization.slice(7)
          : undefined;
      if (requestToken || !localStorage.getItem('token')) endSession(requestToken);
    }
    return Promise.reject(error);
  },
);

export default api;
