import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  CACHE_TTL_MS,
  getCachedValue,
  setCachedValue,
  clearPriceCache,
  fetchWithRetry,
} from '../src/js/services/price-cache.js';

describe('price-cache — TTL cache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-03-01T10:00:00.000Z'));
    clearPriceCache();
  });

  afterEach(() => {
    clearPriceCache();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('exposes expected TTL constants', () => {
    expect(CACHE_TTL_MS.US_STOCK).toBe(10 * 60 * 1000);
    expect(CACHE_TTL_MS.FX).toBe(15 * 60 * 1000);
    expect(CACHE_TTL_MS.US_META).toBe(15 * 60 * 1000);
    expect(CACHE_TTL_MS.FUND_NAV).toBe(60 * 60 * 1000);
  });

  it('returns cached value before TTL expires and null after expiration', () => {
    expect(getCachedValue('us_stock', 'AAPL')).toBeNull();

    setCachedValue('us_stock', 'AAPL', 235.5, 10_000);
    expect(getCachedValue('us_stock', 'AAPL')).toBe(235.5);

    vi.advanceTimersByTime(9_999);
    expect(getCachedValue('us_stock', 'AAPL')).toBe(235.5);

    vi.advanceTimersByTime(1);
    expect(getCachedValue('us_stock', 'AAPL')).toBeNull();
  });

  it('clears a single namespace or all namespaces with clearPriceCache', () => {
    setCachedValue('us_stock', 'AAPL', 235.5, 60_000);
    setCachedValue('fx', 'THB=X', 34.2, 60_000);
    setCachedValue('fund_nav', 'SCBNDQ(SSF)', 13.64, 60_000);

    clearPriceCache('us_stock');
    expect(getCachedValue('us_stock', 'AAPL')).toBeNull();
    expect(getCachedValue('fx', 'THB=X')).toBe(34.2);
    expect(getCachedValue('fund_nav', 'SCBNDQ(SSF)')).toBe(13.64);

    clearPriceCache();
    expect(getCachedValue('fx', 'THB=X')).toBeNull();
    expect(getCachedValue('fund_nav', 'SCBNDQ(SSF)')).toBeNull();
  });

  it('persists to and falls back from localStorage when available', () => {
    const store = new Map();
    const mockStorage = {
      get length() {
        return store.size;
      },
      key: (i) => [...store.keys()][i] ?? null,
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    vi.stubGlobal('localStorage', mockStorage);

    setCachedValue('us_stock', 'VOO', 545.2, 60_000);
    expect(store.has('fp_price_cache:us_stock:VOO')).toBe(true);

    clearPriceCache('us_stock');
    expect(store.has('fp_price_cache:us_stock:VOO')).toBe(false);
  });
});

describe('price-cache — fetchWithRetry', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('retries on HTTP 429 and 503 and returns the successful response', async () => {
    fetch
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true }) });

    const res = await fetchWithRetry(
      'https://example.test/api',
      { method: 'GET' },
      { retries: 2, baseDelayMs: 1 },
    );

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(res.ok).toBe(true);
    expect(res.status).toBe(200);
  });

  it('returns the last retryable response once retries are exhausted', async () => {
    fetch
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: false, status: 503 });

    const res = await fetchWithRetry(
      'https://example.test/api',
      { method: 'GET' },
      { retries: 2, baseDelayMs: 1 },
    );

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(res.status).toBe(503);
  });

  it('retries on network error and throws once retries are exhausted', async () => {
    fetch
      .mockRejectedValueOnce(new Error('network down 1'))
      .mockRejectedValueOnce(new Error('network down 2'));

    await expect(
      fetchWithRetry(
        'https://example.test/api',
        { method: 'GET' },
        { retries: 1, baseDelayMs: 1 },
      ),
    ).rejects.toThrow('network down 2');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry on non-retryable HTTP 404', async () => {
    fetch.mockResolvedValueOnce({ ok: false, status: 404 });

    const res = await fetchWithRetry(
      'https://example.test/api',
      { method: 'GET' },
      { retries: 2, baseDelayMs: 1 },
    );

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(404);
  });
});
