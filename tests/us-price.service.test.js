import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/js/services/us-stocks.service.js', () => ({
  updateUsStockPrice: vi.fn(),
}));

vi.mock('../src/js/services/fx.service.js', () => ({
  saveUsdThbRate: vi.fn(),
}));

vi.mock('../src/js/services/funds.service.js', () => ({
  updateFundNav: vi.fn(),
}));

import { clearPriceCache } from '../src/js/services/price-cache.js';
import {
  mapYahooInstrumentTypeToSubtype,
  fetchUsPriceForTicker,
  fetchUsStockMetadata,
} from '../src/js/services/us-price.service.js';
import {
  fetchNavForTicker,
  syncAllFundNavs,
} from '../src/js/services/nav.service.js';
import { updateFundNav } from '../src/js/services/funds.service.js';

describe('us-price.service — mapYahooInstrumentTypeToSubtype', () => {
  it('maps ETF (case-insensitive) to ETF and all other types to STOCK', () => {
    expect(mapYahooInstrumentTypeToSubtype('ETF')).toBe('ETF');
    expect(mapYahooInstrumentTypeToSubtype(' etf ')).toBe('ETF');
    expect(mapYahooInstrumentTypeToSubtype('EQUITY')).toBe('STOCK');
    expect(mapYahooInstrumentTypeToSubtype('MUTUALFUND')).toBe('STOCK');
    expect(mapYahooInstrumentTypeToSubtype('')).toBe('STOCK');
    expect(mapYahooInstrumentTypeToSubtype(null)).toBe('STOCK');
    expect(mapYahooInstrumentTypeToSubtype(undefined)).toBe('STOCK');
  });
});

describe('us-price.service — fetchUsStockMetadata', () => {
  beforeEach(() => {
    clearPriceCache();
    vi.stubEnv('VITE_US_PRICE_API_URL', '');
    vi.stubEnv('VITE_NAV_API_URL', '');
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    clearPriceCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('fetches and normalizes EQUITY metadata (SPCX)', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'SPCX',
                longName: 'SpaceX Corp.',
                shortName: 'SpaceX',
                instrumentType: 'EQUITY',
                fullExchangeName: 'NasdaqGS',
                currency: 'USD',
                regularMarketPrice: 137.98,
              },
            },
          ],
          error: null,
        },
      }),
    });

    const meta = await fetchUsStockMetadata('  spcx  ');

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/yahoo/v8/finance/chart/SPCX?interval=1d&range=1d',
      { method: 'GET' },
    );
    expect(meta).toEqual({
      ticker: 'SPCX',
      name: 'SpaceX Corp.',
      assetSubtype: 'STOCK',
      instrumentType: 'EQUITY',
      exchange: 'NasdaqGS',
      currency: 'USD',
      priceUsd: 137.98,
    });
  });

  it('fetches and normalizes ETF metadata (VOO)', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: [
            {
              meta: {
                symbol: 'VOO',
                longName: 'Vanguard S&P 500 ETF',
                instrumentType: 'ETF',
                exchangeName: 'PCX',
                currency: 'USD',
                regularMarketPrice: 545.2,
              },
            },
          ],
          error: null,
        },
      }),
    });

    const meta = await fetchUsStockMetadata('voo');

    expect(meta).toEqual({
      ticker: 'VOO',
      name: 'Vanguard S&P 500 ETF',
      assetSubtype: 'ETF',
      instrumentType: 'ETF',
      exchange: 'PCX',
      currency: 'USD',
      priceUsd: 545.2,
    });
  });

  it('throws clear Thai error on 404 Not Found or chart.error', async () => {
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({
        chart: {
          result: null,
          error: { code: 'Not Found', description: 'No data found' },
        },
      }),
    });

    await expect(fetchUsStockMetadata('INVALID999')).rejects.toThrow(
      'ไม่พบข้อมูลหุ้น INVALID999 บน Yahoo Finance',
    );

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        chart: {
          result: null,
          error: { code: 'Not Found', description: 'No data found' },
        },
      }),
    });

    await expect(fetchUsStockMetadata('NOPE')).rejects.toThrow(
      'ไม่พบข้อมูลหุ้น NOPE บน Yahoo Finance',
    );
  });

  it('throws validation error when ticker is empty', async () => {
    await expect(fetchUsStockMetadata('   ')).rejects.toThrow(
      'กรุณาระบุชื่อย่อหุ้นสหรัฐฯ (Ticker)',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('serves cached US price on repeat calls and bypasses cache with forceRefresh=true (&refresh=1)', async () => {
    vi.stubEnv('VITE_US_PRICE_API_URL', 'https://script.example/exec');

    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { AAPL: 230.5 }, errors: {} }),
    });

    const first = await fetchUsPriceForTicker('AAPL');
    expect(first).toBe(230.5);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(
      'https://script.example/exec?type=us&ticker=AAPL',
    );

    // Second call hits client cache without calling fetch
    const second = await fetchUsPriceForTicker('aapl');
    expect(second).toBe(230.5);
    expect(fetch).toHaveBeenCalledTimes(1);

    // forceRefresh bypasses cache and sends &refresh=1
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { AAPL: 235.0 }, errors: {} }),
    });

    const refreshed = await fetchUsPriceForTicker('AAPL', { forceRefresh: true });
    expect(refreshed).toBe(235.0);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toBe(
      'https://script.example/exec?type=us&ticker=AAPL&refresh=1',
    );
  });
});

describe('nav.service — caching, forceRefresh & retry', () => {
  beforeEach(() => {
    clearPriceCache();
    vi.stubEnv('VITE_NAV_API_URL', 'https://script.example/nav');
    vi.stubGlobal('fetch', vi.fn());
    updateFundNav.mockReset();
  });

  afterEach(() => {
    clearPriceCache();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('caches NAV on first fetch, serves cache on second, and sends &refresh=1 on forceRefresh', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { 'SCBNDQ(SSF)': 14.5234 },
        errors: {},
      }),
    });

    const nav1 = await fetchNavForTicker('scbndq(ssf)');
    expect(nav1).toBe(14.5234);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Cached call
    const nav2 = await fetchNavForTicker('SCBNDQ(SSF)');
    expect(nav2).toBe(14.5234);
    expect(fetch).toHaveBeenCalledTimes(1);

    // forceRefresh bypasses cache & appends &refresh=1
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { 'SCBNDQ(SSF)': 14.8 },
        errors: {},
      }),
    });

    const nav3 = await fetchNavForTicker('SCBNDQ(SSF)', { forceRefresh: true });
    expect(nav3).toBe(14.8);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toContain('&refresh=1');
  });

  it('syncAllFundNavs serves cached tickers without network calls and returns fromCache count', async () => {
    // Prime cache for SCBNDQ(SSF)
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { 'SCBNDQ(SSF)': 14.5 },
        errors: {},
      }),
    });
    await fetchNavForTicker('SCBNDQ(SSF)');
    expect(fetch).toHaveBeenCalledTimes(1);

    // Now sync 2 auto funds (1 cached, 1 miss) + 1 manual fund
    fetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { 'SCBSEMI(A)': 12.25 },
        errors: {},
      }),
    });

    const res = await syncAllFundNavs([
      { id: 'f1', ticker: 'SCBNDQ(SSF)', priceSource: 'settrade', currentNav: 14.5 },
      { id: 'f2', ticker: 'SCBSEMI(A)', priceSource: 'settrade', currentNav: 11.0 },
      { id: 'f3', ticker: 'PVD', priceSource: 'manual', currentNav: 10.0 },
    ]);

    // Only the cache-miss ticker SCBSEMI(A) was requested
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0]).toBe(
      'https://script.example/nav?tickers=SCBSEMI(A)',
    );
    expect(res.updated).toBe(2);
    expect(res.failed).toBe(0);
    expect(res.skipped).toBe(1);
    expect(res.fromCache).toBe(1);
    // f1 was cached and unchanged -> skipped redundant Firestore write; f2 updated
    expect(updateFundNav).toHaveBeenCalledTimes(1);
    expect(updateFundNav).toHaveBeenCalledWith('f2', 12.25);
  });
});
