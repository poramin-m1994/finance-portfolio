import {
  US_ASSET_SUBTYPES,
  US_PRICE_SOURCES,
  normalizeTicker,
} from '../dto/us-stock.dto.js';
import { updateUsStockPrice } from './us-stocks.service.js';
import { saveUsdThbRate } from './fx.service.js';
import {
  CACHE_TTL_MS,
  getCachedValue,
  setCachedValue,
  fetchWithRetry,
} from './price-cache.js';

const FX_SYMBOL = 'THB=X';
const DEV_PROXY_CHUNK_SIZE = 6;
const CACHE_NS_US_STOCK = 'us_stock';
const CACHE_NS_FX = 'fx';
const CACHE_NS_US_META = 'us_meta';

export function mapYahooInstrumentTypeToSubtype(instrumentType) {
  const normalized = String(instrumentType ?? '').trim().toUpperCase();
  return normalized === 'ETF' ? US_ASSET_SUBTYPES.ETF : US_ASSET_SUBTYPES.STOCK;
}

function getCacheNamespaceForSymbol(symbol) {
  return normalizeTicker(symbol) === FX_SYMBOL ? CACHE_NS_FX : CACHE_NS_US_STOCK;
}

function getCacheTtlForSymbol(symbol) {
  return normalizeTicker(symbol) === FX_SYMBOL
    ? CACHE_TTL_MS.FX
    : CACHE_TTL_MS.US_STOCK;
}

function getUsPriceApiUrl() {
  const env = import.meta.env || {};
  return (env.VITE_US_PRICE_API_URL || env.VITE_NAV_API_URL || '').trim();
}

function isDevProxyAvailable() {
  const env = import.meta.env || {};
  return Boolean(env.DEV);
}

export function isUsPriceApiConfigured() {
  return Boolean(getUsPriceApiUrl() || isDevProxyAvailable());
}

async function fetchYahooPriceViaDevProxy(symbol) {
  const cleanSymbol = normalizeTicker(symbol);
  const url = `/api/yahoo/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?interval=1d&range=1d`;
  const response = await fetchWithRetry(url, { method: 'GET' });
  if (!response.ok) {
    throw new Error(
      `ไม่สามารถดึงราคา ${cleanSymbol} จาก Yahoo Finance ได้ (HTTP ${response.status})`,
    );
  }

  const json = await response.json();
  const meta = json?.chart?.result?.[0]?.meta;
  const price = Number(
    meta?.regularMarketPrice ?? meta?.previousClose ?? meta?.chartPreviousClose,
  );

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`ไม่พบราคาล่าสุดสำหรับ ${cleanSymbol}`);
  }

  return price;
}

async function fetchPricesViaAppsScript(apiUrl, symbols = [], forceRefresh = false) {
  const separator = apiUrl.includes('?') ? '&' : '?';
  const queryParam =
    symbols.length === 1
      ? `type=us&ticker=${encodeURIComponent(symbols[0])}`
      : `type=us&tickers=${encodeURIComponent(symbols.join(','))}`;
  const refreshParam = forceRefresh ? '&refresh=1' : '';
  const url = `${apiUrl}${separator}${queryParam}${refreshParam}`;

  const response = await fetchWithRetry(url, { method: 'GET' });
  if (!response.ok) {
    throw new Error(`ไม่สามารถเชื่อมต่อ US Price API ได้ (HTTP ${response.status})`);
  }

  const json = await response.json();
  return {
    data: json?.data || {},
    errors: json?.errors || {},
  };
}

export async function fetchUsPriceForTicker(
  ticker,
  { forceRefresh = false } = {},
) {
  const symbol = normalizeTicker(ticker);
  if (!symbol) {
    throw new Error('กรุณาระบุชื่อย่อหุ้นสหรัฐฯ (Ticker)');
  }

  const cacheNs = getCacheNamespaceForSymbol(symbol);
  const cacheTtl = getCacheTtlForSymbol(symbol);

  if (!forceRefresh) {
    const cached = getCachedValue(cacheNs, symbol);
    const cachedNum = Number(cached);
    if (Number.isFinite(cachedNum) && cachedNum > 0) {
      return cachedNum;
    }
  }

  const apiUrl = getUsPriceApiUrl();
  const canUseDevProxy = isDevProxyAvailable();

  if (!apiUrl && !canUseDevProxy) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า VITE_US_PRICE_API_URL หรือ VITE_NAV_API_URL สำหรับดึงราคาหุ้นสหรัฐฯ',
    );
  }

  if (apiUrl) {
    try {
      const { data, errors } = await fetchPricesViaAppsScript(
        apiUrl,
        [symbol],
        forceRefresh,
      );
      const price = Number(data[symbol] ?? data[ticker]);
      if (Number.isFinite(price) && price > 0) {
        setCachedValue(cacheNs, symbol, price, cacheTtl);
        return price;
      }
      if (!canUseDevProxy) {
        const errMsg =
          errors[symbol] ||
          errors[ticker] ||
          errors._request ||
          `ไม่พบราคาล่าสุดสำหรับ ${symbol}`;
        throw new Error(errMsg);
      }
    } catch (err) {
      if (!canUseDevProxy) {
        throw err;
      }
    }
  }

  const price = await fetchYahooPriceViaDevProxy(symbol);
  setCachedValue(cacheNs, symbol, price, cacheTtl);
  return price;
}

async function fetchYahooMetadataViaDevProxy(symbol) {
  const cleanSymbol = normalizeTicker(symbol);
  const url = `/api/yahoo/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?interval=1d&range=1d`;
  const response = await fetchWithRetry(url, { method: 'GET' });
  if (response.status === 404) {
    throw new Error(`ไม่พบข้อมูลหุ้น ${cleanSymbol} บน Yahoo Finance`);
  }
  if (!response.ok) {
    throw new Error(
      `ไม่สามารถตรวจสอบข้อมูลหุ้น ${cleanSymbol} ได้ (HTTP ${response.status})`,
    );
  }

  const json = await response.json();
  if (json?.chart?.error) {
    throw new Error(`ไม่พบข้อมูลหุ้น ${cleanSymbol} บน Yahoo Finance`);
  }

  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta) {
    throw new Error(`ไม่พบข้อมูลหุ้น ${cleanSymbol} บน Yahoo Finance`);
  }

  const rawPrice = Number(
    meta.regularMarketPrice ?? meta.previousClose ?? meta.chartPreviousClose,
  );

  return {
    ticker: cleanSymbol,
    name: String(meta.longName || meta.shortName || '').trim(),
    assetSubtype: mapYahooInstrumentTypeToSubtype(meta.instrumentType),
    instrumentType: String(meta.instrumentType || '').trim(),
    exchange: String(meta.fullExchangeName || meta.exchangeName || '').trim(),
    currency: String(meta.currency || 'USD').trim(),
    priceUsd: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0,
  };
}

export async function fetchUsStockMetadata(
  ticker,
  { forceRefresh = false } = {},
) {
  const symbol = normalizeTicker(ticker);
  if (!symbol) {
    throw new Error('กรุณาระบุชื่อย่อหุ้นสหรัฐฯ (Ticker)');
  }

  if (!forceRefresh) {
    const cached = getCachedValue(CACHE_NS_US_META, symbol);
    if (cached && typeof cached === 'object' && cached.ticker) {
      return cached;
    }
  }

  const apiUrl = getUsPriceApiUrl();
  const canUseDevProxy = isDevProxyAvailable();

  if (!apiUrl && !canUseDevProxy) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า VITE_US_PRICE_API_URL หรือ VITE_NAV_API_URL สำหรับดึงข้อมูลหุ้นสหรัฐฯ',
    );
  }

  if (apiUrl) {
    try {
      const separator = apiUrl.includes('?') ? '&' : '?';
      const refreshParam = forceRefresh ? '&refresh=1' : '';
      const url = `${apiUrl}${separator}type=us_meta&ticker=${encodeURIComponent(symbol)}${refreshParam}`;
      const response = await fetchWithRetry(url, { method: 'GET' });
      if (response.ok) {
        const json = await response.json();
        const data = json?.data;
        if (json?.success && data && typeof data === 'object' && data.name) {
          const rawPrice = Number(data.priceUsd);
          const result = {
            ticker: normalizeTicker(data.ticker || symbol),
            name: String(data.name || '').trim(),
            assetSubtype: mapYahooInstrumentTypeToSubtype(
              data.instrumentType || data.assetSubtype,
            ),
            instrumentType: String(data.instrumentType || '').trim(),
            exchange: String(data.exchange || '').trim(),
            currency: String(data.currency || 'USD').trim(),
            priceUsd: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 0,
          };
          setCachedValue(CACHE_NS_US_META, symbol, result, CACHE_TTL_MS.US_META);
          return result;
        }
        if (!canUseDevProxy) {
          const errMsg =
            json?.errors?.[symbol] ||
            json?.errors?._request ||
            `ไม่พบข้อมูลหุ้น ${symbol} บน Yahoo Finance`;
          throw new Error(errMsg);
        }
      } else if (!canUseDevProxy) {
        throw new Error(
          `ไม่สามารถตรวจสอบข้อมูลหุ้น ${symbol} ได้ (HTTP ${response.status})`,
        );
      }
    } catch (err) {
      if (!canUseDevProxy) {
        throw err;
      }
    }
  }

  const result = await fetchYahooMetadataViaDevProxy(symbol);
  setCachedValue(CACHE_NS_US_META, symbol, result, CACHE_TTL_MS.US_META);
  return result;
}

export async function fetchUsdThbRate({ forceRefresh = false } = {}) {
  return fetchUsPriceForTicker(FX_SYMBOL, { forceRefresh });
}

export async function syncUsdThbRate({ forceRefresh = false } = {}) {
  const rate = await fetchUsdThbRate({ forceRefresh });
  return saveUsdThbRate(rate, 'yahoo');
}

export async function syncSingleUsStockPrice(
  stock,
  { forceRefresh = false } = {},
) {
  if (!stock) {
    throw new Error('ไม่พบข้อมูลหุ้นสหรัฐฯ');
  }

  if (stock.priceSource === US_PRICE_SOURCES.MANUAL) {
    return {
      updated: false,
      skipped: true,
      ticker: stock.ticker,
      priceUsd: stock.currentPriceUsd,
      reason: 'หุ้นนี้ตั้งค่าเป็นกรอกราคาเอง (Manual)',
    };
  }

  const priceUsd = await fetchUsPriceForTicker(stock.ticker, { forceRefresh });
  if (stock.id) {
    await updateUsStockPrice(stock.id, priceUsd);
  }

  return {
    updated: true,
    skipped: false,
    ticker: stock.ticker,
    priceUsd,
  };
}

export async function syncAllUsStockPrices(
  stocks = [],
  { forceRefresh = false } = {},
) {
  const autoStocks = stocks.filter(
    (s) => s && s.priceSource !== US_PRICE_SOURCES.MANUAL && normalizeTicker(s.ticker),
  );
  const skipped = stocks.length - autoStocks.length;

  const uniqueTickers = [
    ...new Set(autoStocks.map((s) => normalizeTicker(s.ticker))),
  ];
  const symbolsToFetch = [...uniqueTickers, FX_SYMBOL];

  const priceLookup = new Map();
  const cachedSymbolSet = new Set();
  const missSymbols = [];

  for (const sym of symbolsToFetch) {
    if (!forceRefresh) {
      const cached = getCachedValue(getCacheNamespaceForSymbol(sym), sym);
      const cachedNum = Number(cached);
      if (Number.isFinite(cachedNum) && cachedNum > 0) {
        priceLookup.set(sym, cachedNum);
        cachedSymbolSet.add(sym);
        continue;
      }
    }
    missSymbols.push(sym);
  }

  let apiErrors = {};

  if (missSymbols.length > 0) {
    const apiUrl = getUsPriceApiUrl();
    const canUseDevProxy = isDevProxyAvailable();

    if (!apiUrl && !canUseDevProxy) {
      throw new Error(
        'ยังไม่ได้ตั้งค่า VITE_US_PRICE_API_URL หรือ VITE_NAV_API_URL กรุณาตั้งค่าในไฟล์ .env',
      );
    }

    let appsScriptSucceeded = false;

    if (apiUrl) {
      try {
        const { data, errors } = await fetchPricesViaAppsScript(
          apiUrl,
          missSymbols,
          forceRefresh,
        );
        apiErrors = errors || {};
        let fetchedCount = 0;
        for (const [k, v] of Object.entries(data || {})) {
          const parsed = Number(v);
          if (Number.isFinite(parsed) && parsed > 0) {
            const normSym = normalizeTicker(k);
            priceLookup.set(normSym, parsed);
            setCachedValue(
              getCacheNamespaceForSymbol(normSym),
              normSym,
              parsed,
              getCacheTtlForSymbol(normSym),
            );
            fetchedCount += 1;
          }
        }
        if (fetchedCount > 0) {
          appsScriptSucceeded = true;
        }
      } catch (err) {
        if (!canUseDevProxy) {
          throw err;
        }
      }
    }

    if (!appsScriptSucceeded && canUseDevProxy) {
      for (let i = 0; i < missSymbols.length; i += DEV_PROXY_CHUNK_SIZE) {
        const chunk = missSymbols.slice(i, i + DEV_PROXY_CHUNK_SIZE);
        const settled = await Promise.allSettled(
          chunk.map(async (sym) => {
            const price = await fetchYahooPriceViaDevProxy(sym);
            return { sym, price };
          }),
        );

        settled.forEach((outcome, idx) => {
          const sym = chunk[idx];
          if (outcome.status === 'fulfilled') {
            const { price } = outcome.value;
            priceLookup.set(sym, price);
            setCachedValue(
              getCacheNamespaceForSymbol(sym),
              sym,
              price,
              getCacheTtlForSymbol(sym),
            );
          } else {
            apiErrors[sym] =
              outcome.reason?.message || `ไม่พบราคาล่าสุดสำหรับ ${sym}`;
          }
        });
      }
    }
  }

  let updated = 0;
  let failed = 0;
  let fromCache = 0;
  const results = [];
  const errors = {};

  for (const stock of autoStocks) {
    const symbol = normalizeTicker(stock.ticker);
    const priceUsd = priceLookup.get(symbol);
    const isCached = cachedSymbolSet.has(symbol);

    if (priceUsd !== undefined) {
      if (isCached) fromCache += 1;
      try {
        if (stock.id && (!isCached || Number(stock.currentPriceUsd) !== priceUsd)) {
          await updateUsStockPrice(stock.id, priceUsd);
        }
        updated += 1;
        results.push({
          id: stock.id,
          ticker: symbol,
          priceUsd,
          updated: true,
          fromCache: isCached,
        });
      } catch (err) {
        failed += 1;
        errors[symbol] = err?.message || 'บันทึกราคาลงฐานข้อมูลไม่สำเร็จ';
      }
    } else {
      failed += 1;
      errors[symbol] =
        apiErrors[symbol] ||
        apiErrors[stock.ticker] ||
        `ไม่พบราคาล่าสุดสำหรับ ${symbol}`;
    }
  }

  let fxRate = null;
  let fxUpdated = false;
  const fetchedFx = priceLookup.get(FX_SYMBOL);
  const fxFromCache = cachedSymbolSet.has(FX_SYMBOL);
  if (fetchedFx !== undefined) {
    if (fxFromCache) fromCache += 1;
    try {
      await saveUsdThbRate(fetchedFx, 'yahoo');
      fxRate = fetchedFx;
      fxUpdated = true;
    } catch (err) {
      errors[FX_SYMBOL] = err?.message || 'บันทึกเรท USD/THB ไม่สำเร็จ';
    }
  } else if (apiErrors[FX_SYMBOL]) {
    errors[FX_SYMBOL] = apiErrors[FX_SYMBOL];
  }

  return {
    updated,
    failed,
    skipped,
    fromCache,
    results,
    errors,
    fxRate,
    fxUpdated,
  };
}
