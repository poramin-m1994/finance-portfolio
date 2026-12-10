import { PRICE_SOURCES, normalizeTicker } from '../dto/fund.dto.js';
import { updateFundNav } from './funds.service.js';

function getNavApiUrl() {
  const env = import.meta.env || {};
  return (env.VITE_NAV_API_URL || '').trim();
}

export function isNavApiConfigured() {
  return Boolean(getNavApiUrl());
}

export async function fetchNavForTicker(ticker) {
  const apiUrl = getNavApiUrl();
  if (!apiUrl) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า VITE_NAV_API_URL สำหรับดึงราคา NAV จาก Settrade',
    );
  }

  const symbol = normalizeTicker(ticker);
  if (!symbol) {
    throw new Error('กรุณาระบุชื่อย่อกองทุน (Ticker)');
  }

  const separator = apiUrl.includes('?') ? '&' : '?';
  const url = `${apiUrl}${separator}ticker=${encodeURIComponent(symbol)}`;

  const response = await fetch(url, { method: 'GET' });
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

  return nav;
}

export async function syncSingleFundNav(fund) {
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

  const nav = await fetchNavForTicker(fund.ticker);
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

export async function syncAllFundNavs(funds = []) {
  const apiUrl = getNavApiUrl();
  if (!apiUrl) {
    throw new Error(
      'ยังไม่ได้ตั้งค่า VITE_NAV_API_URL กรุณาตั้งค่า Google Apps Script Web App URL ในไฟล์ .env',
    );
  }

  const autoFunds = funds.filter(
    (f) => f && f.priceSource !== PRICE_SOURCES.MANUAL && normalizeTicker(f.ticker),
  );
  const skipped = funds.length - autoFunds.length;

  if (autoFunds.length === 0) {
    return {
      updated: 0,
      failed: 0,
      skipped,
      results: [],
      errors: {},
    };
  }

  const uniqueTickers = [
    ...new Set(autoFunds.map((f) => normalizeTicker(f.ticker))),
  ];
  const separator = apiUrl.includes('?') ? '&' : '?';
  const url = `${apiUrl}${separator}tickers=${encodeURIComponent(uniqueTickers.join(','))}`;

  const response = await fetch(url, { method: 'GET' });
  if (!response.ok) {
    throw new Error(`ไม่สามารถเชื่อมต่อ NAV API ได้ (HTTP ${response.status})`);
  }

  const json = await response.json();
  const data = json?.data || {};
  const apiErrors = json?.errors || {};

  // Build case-insensitive lookup from response data
  const navLookup = new Map();
  for (const [k, v] of Object.entries(data)) {
    const parsed = Number(v);
    if (Number.isFinite(parsed) && parsed > 0) {
      navLookup.set(normalizeTicker(k), parsed);
    }
  }

  let updated = 0;
  let failed = 0;
  const results = [];
  const errors = {};

  for (const fund of autoFunds) {
    const symbol = normalizeTicker(fund.ticker);
    const nav = navLookup.get(symbol);

    if (nav !== undefined) {
      try {
        if (fund.id) {
          await updateFundNav(fund.id, nav);
        }
        updated += 1;
        results.push({ id: fund.id, ticker: symbol, nav, updated: true });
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
    results,
    errors,
  };
}
