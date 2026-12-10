import { PRICE_SOURCES, normalizeTicker } from '../dto/fund.dto.js';
import { updateFundNav } from './funds.service.js';
import {
  CACHE_TTL_MS,
  getCachedValue,
  setCachedValue,
  fetchWithRetry,
} from './price-cache.js';

const CACHE_NS_FUND_NAV = 'fund_nav';

function getNavApiUrl() {
  const env = import.meta.env || {};
  return (env.VITE_NAV_API_URL || '').trim();
}

export function isNavApiConfigured() {
  return Boolean(getNavApiUrl());
}

export async function fetchNavForTicker(ticker, { forceRefresh = false } = {}) {
  const symbol = normalizeTicker(ticker);
  if (!symbol) {
    throw new Error('กรุณาระบุชื่อย่อกองทุน (Ticker)');
  }

  if (!forceRefresh) {
    const cached = getCachedValue(CACHE_NS_FUND_NAV, symbol);
    const cachedNum = Number(cached);
    if (Number.isFinite(cachedNum) && cachedNum > 0) {
      return cachedNum;
    }
  }

  const apiUrl = getNavApiUrl();
  if (!apiUrl) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า VITE_NAV_API_URL สำหรับดึงราคา NAV จาก Settrade',
    );
  }

  const separator = apiUrl.includes('?') ? '&' : '?';
  const refreshParam = forceRefresh ? '&refresh=1' : '';
  const url = `${apiUrl}${separator}ticker=${encodeURIComponent(symbol)}${refreshParam}`;

  const response = await fetchWithRetry(url, { method: 'GET' });
  if (!response.ok) {
    throw new Error(`ไม่สามารถดึงราคา NAV ได้ (HTTP ${response.status})`);
  }

  const json = await response.json();
  const data = json?.data || {};
  const nav = Number(data[symbol] ?? data[ticker]);

  if (!Number.isFinite(nav) || nav <= 0) {
    const errMsg =
      json?.errors?.[symbol] ||
      json?.errors?.[ticker] ||
      json?.errors?._request ||
      `ไม่พบราคา NAV สำหรับ ${symbol}`;
    throw new Error(errMsg);
  }

  setCachedValue(CACHE_NS_FUND_NAV, symbol, nav, CACHE_TTL_MS.FUND_NAV);
  return nav;
}

export async function syncSingleFundNav(fund, { forceRefresh = false } = {}) {
  if (!fund) {
    throw new Error('ไม่พบข้อมูลกองทุน');
  }

  if (fund.priceSource === PRICE_SOURCES.MANUAL) {
    return {
      updated: false,
      skipped: true,
      ticker: fund.ticker,
      nav: fund.currentNav,
      reason: 'กองทุนนี้ตั้งค่าเป็นกรอกราคาเอง (Manual)',
    };
  }

  const nav = await fetchNavForTicker(fund.ticker, { forceRefresh });
  if (fund.id) {
    await updateFundNav(fund.id, nav);
  }

  return {
    updated: true,
    skipped: false,
    ticker: fund.ticker,
    nav,
  };
}

export async function syncAllFundNavs(funds = [], { forceRefresh = false } = {}) {
  const autoFunds = funds.filter(
    (f) => f && f.priceSource !== PRICE_SOURCES.MANUAL && normalizeTicker(f.ticker),
  );
  const skipped = funds.length - autoFunds.length;

  if (autoFunds.length === 0) {
    return {
      updated: 0,
      failed: 0,
      skipped,
      fromCache: 0,
      results: [],
      errors: {},
    };
  }

  const uniqueTickers = [
    ...new Set(autoFunds.map((f) => normalizeTicker(f.ticker))),
  ];

  const navLookup = new Map();
  const cachedTickerSet = new Set();
  const missTickers = [];

  for (const symbol of uniqueTickers) {
    if (!forceRefresh) {
      const cached = getCachedValue(CACHE_NS_FUND_NAV, symbol);
      const cachedNum = Number(cached);
      if (Number.isFinite(cachedNum) && cachedNum > 0) {
        navLookup.set(symbol, cachedNum);
        cachedTickerSet.add(symbol);
        continue;
      }
    }
    missTickers.push(symbol);
  }

  let apiErrors = {};

  if (missTickers.length > 0) {
    const apiUrl = getNavApiUrl();
    if (!apiUrl) {
      throw new Error(
        'ยังไม่ได้ตั้งค่า VITE_NAV_API_URL กรุณาตั้งค่า Google Apps Script Web App URL ในไฟล์ .env',
      );
    }

    const separator = apiUrl.includes('?') ? '&' : '?';
    const refreshParam = forceRefresh ? '&refresh=1' : '';
    const url = `${apiUrl}${separator}tickers=${encodeURIComponent(missTickers.join(','))}${refreshParam}`;

    const response = await fetchWithRetry(url, { method: 'GET' });
    if (!response.ok) {
      throw new Error(`ไม่สามารถเชื่อมต่อ NAV API ได้ (HTTP ${response.status})`);
    }

    const json = await response.json();
    const data = json?.data || {};
    apiErrors = json?.errors || {};

    // Build case-insensitive lookup from response data and populate cache
    for (const [k, v] of Object.entries(data)) {
      const parsed = Number(v);
      if (Number.isFinite(parsed) && parsed > 0) {
        const normKey = normalizeTicker(k);
        navLookup.set(normKey, parsed);
        setCachedValue(CACHE_NS_FUND_NAV, normKey, parsed, CACHE_TTL_MS.FUND_NAV);
      }
    }
  }

  let updated = 0;
  let failed = 0;
  let fromCache = 0;
  const results = [];
  const errors = {};

  for (const fund of autoFunds) {
    const symbol = normalizeTicker(fund.ticker);
    const nav = navLookup.get(symbol);
    const isCached = cachedTickerSet.has(symbol);

    if (nav !== undefined) {
      if (isCached) fromCache += 1;
      try {
        if (fund.id && (!isCached || Number(fund.currentNav) !== nav)) {
          await updateFundNav(fund.id, nav);
        }
        updated += 1;
        results.push({
          id: fund.id,
          ticker: symbol,
          nav,
          updated: true,
          fromCache: isCached,
        });
      } catch (err) {
        failed += 1;
        errors[symbol] = err?.message || 'บันทึก NAV ลงฐานข้อมูลไม่สำเร็จ';
      }
    } else {
      failed += 1;
      errors[symbol] =
        apiErrors[symbol] ||
        apiErrors[fund.ticker] ||
        `ไม่พบราคา NAV สำหรับ ${symbol}`;
    }
  }

  return {
    updated,
    failed,
    skipped,
    fromCache,
    results,
    errors,
  };
}
