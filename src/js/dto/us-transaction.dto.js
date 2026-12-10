import { normalizeTicker } from './fund.dto.js';
import {
  TRANSACTION_TYPES,
  FUNDING_SOURCES,
  FUNDING_SOURCE_LABELS,
  normalizeFundingSource,
} from './transaction.dto.js';

export {
  TRANSACTION_TYPES,
  FUNDING_SOURCES,
  FUNDING_SOURCE_LABELS,
  normalizeFundingSource,
};

function toIsoStringOrNull(val) {
  if (!val) return null;
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  return String(val);
}

function isValidIsoDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return (
    dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
  );
}

function hasValue(val) {
  return val !== undefined && val !== null && String(val).trim() !== '';
}

export function createUsTransactionDTO(input = {}) {
  const rawType = String(input.type ?? TRANSACTION_TYPES.BUY)
    .trim()
    .toUpperCase();
  const type =
    rawType === TRANSACTION_TYPES.SELL
      ? TRANSACTION_TYPES.SELL
      : TRANSACTION_TYPES.BUY;

  const rawPriceUsd = Number(input.priceUsd);
  const rawAmountUsd = Number(input.amountUsd);
  const rawShares = Number(input.shares);
  const rawFxRate = Number(input.fxRate);
  const rawAmountThb = Number(input.amountThb);

  const safePriceUsd =
    Number.isFinite(rawPriceUsd) && rawPriceUsd > 0 ? rawPriceUsd : 0;
  let safeAmountUsd =
    Number.isFinite(rawAmountUsd) && rawAmountUsd > 0 ? rawAmountUsd : 0;
  let safeShares =
    Number.isFinite(rawShares) && rawShares > 0 ? rawShares : 0;
  let safeFxRate =
    Number.isFinite(rawFxRate) && rawFxRate > 0 ? rawFxRate : 0;
  let safeAmountThb =
    Number.isFinite(rawAmountThb) && rawAmountThb > 0 ? rawAmountThb : 0;

  if (safeAmountUsd === 0 && safeAmountThb > 0 && safeFxRate > 0) {
    safeAmountUsd = Number((safeAmountThb / safeFxRate).toFixed(2));
  } else if (safeAmountUsd === 0 && safeShares > 0 && safePriceUsd > 0) {
    safeAmountUsd = Number((safeShares * safePriceUsd).toFixed(2));
  }

  if (safeShares === 0 && safeAmountUsd > 0 && safePriceUsd > 0) {
    safeShares = Number((safeAmountUsd / safePriceUsd).toFixed(7));
  }

  if (safeAmountThb === 0 && safeAmountUsd > 0 && safeFxRate > 0) {
    safeAmountThb = Number((safeAmountUsd * safeFxRate).toFixed(2));
  }

  if (safeFxRate === 0 && safeAmountThb > 0 && safeAmountUsd > 0) {
    safeFxRate = Number((safeAmountThb / safeAmountUsd).toFixed(4));
  }

  const fundingSource =
    normalizeFundingSource(input.fundingSource) || FUNDING_SOURCES.PRINCIPAL;

  return {
    id: input.id ?? null,
    date: String(input.date ?? '').trim(),
    stockId: String(input.stockId ?? '').trim(),
    ticker: normalizeTicker(input.ticker),
    type,
    priceUsd: safePriceUsd,
    amountUsd: safeAmountUsd,
    shares: safeShares,
    fxRate: safeFxRate,
    amountThb: safeAmountThb,
    fundingSource,
    note: String(input.note ?? '').trim(),
    createdAt: toIsoStringOrNull(input.createdAt),
    updatedAt: toIsoStringOrNull(input.updatedAt),
  };
}

export function validateUsTransactionInput(input = {}) {
  const errors = [];

  const date = String(input.date ?? '').trim();
  if (!date || !isValidIsoDate(date)) {
    errors.push('วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD ที่ถูกต้อง');
  }

  const stockId = String(input.stockId ?? '').trim();
  const ticker = normalizeTicker(input.ticker);
  if (!stockId && !ticker) {
    errors.push('กรุณาเลือกหุ้นสหรัฐฯ หรือระบุชื่อย่อ (Ticker)');
  }

  const rawType = String(input.type ?? TRANSACTION_TYPES.BUY)
    .trim()
    .toUpperCase();
  if (
    rawType !== TRANSACTION_TYPES.BUY &&
    rawType !== TRANSACTION_TYPES.SELL
  ) {
    errors.push('ประเภทรายการต้องเป็น BUY หรือ SELL');
  }

  const priceUsd = Number(input.priceUsd);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    errors.push('ราคาซื้อ/ขายต่อหุ้น (USD) ต้องมากกว่า 0');
  }

  const hasAmountUsd = hasValue(input.amountUsd);
  const hasShares = hasValue(input.shares);
  const hasFxRate = hasValue(input.fxRate);
  const hasAmountThb = hasValue(input.amountThb);

  const amountUsd = Number(input.amountUsd);
  const shares = Number(input.shares);
  const fxRate = Number(input.fxRate);
  const amountThb = Number(input.amountThb);

  if (hasAmountUsd && (!Number.isFinite(amountUsd) || amountUsd <= 0)) {
    errors.push('จำนวนเงินลงทุน (USD) ต้องมากกว่า 0');
  }

  if (hasShares && (!Number.isFinite(shares) || shares <= 0)) {
    errors.push('จำนวนหุ้นต้องมากกว่า 0');
  }

  if (hasFxRate && (!Number.isFinite(fxRate) || fxRate <= 0)) {
    errors.push('อัตราแลกเปลี่ยน (USD/THB) ต้องมากกว่า 0');
  }

  if (hasAmountThb && (!Number.isFinite(amountThb) || amountThb <= 0)) {
    errors.push('จำนวนเงินลงทุน (THB) ต้องมากกว่า 0');
  }

  const canDeriveAmountUsd =
    (hasAmountThb &&
      Number.isFinite(amountThb) &&
      amountThb > 0 &&
      hasFxRate &&
      Number.isFinite(fxRate) &&
      fxRate > 0) ||
    (hasShares &&
      Number.isFinite(shares) &&
      shares > 0 &&
      Number.isFinite(priceUsd) &&
      priceUsd > 0);

  if (!hasAmountUsd && !canDeriveAmountUsd) {
    errors.push('กรุณาระบุจำนวนเงินลงทุน (USD) หรือระบุเงินลงทุน (THB) พร้อมอัตราแลกเปลี่ยน');
  }

  const canDeriveFxRate =
    hasAmountThb &&
    Number.isFinite(amountThb) &&
    amountThb > 0 &&
    ((hasAmountUsd && Number.isFinite(amountUsd) && amountUsd > 0) ||
      (hasShares &&
        Number.isFinite(shares) &&
        shares > 0 &&
        Number.isFinite(priceUsd) &&
        priceUsd > 0));

  if (!hasFxRate && !canDeriveFxRate) {
    errors.push('กรุณาระบุอัตราแลกเปลี่ยน (USD/THB) ณ วันทำรายการ');
  }

  const normalizedSource = normalizeFundingSource(input.fundingSource);
  if (!normalizedSource) {
    errors.push(
      'ประเภทเงินไม่ถูกต้อง (ใช้ เงินต้น / PRINCIPAL หรือ เงินปันผลลงทุนต่อ / DIVIDEND_REINVEST)',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function fromFirestoreUsTransaction(docSnap) {
  const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
  return createUsTransactionDTO({
    ...data,
    id: docSnap.id ?? data?.id ?? null,
  });
}

export function toFirestoreUsTransaction(dto) {
  const normalized = createUsTransactionDTO(dto);
  return {
    date: normalized.date,
    stockId: normalized.stockId,
    ticker: normalized.ticker,
    type: normalized.type,
    priceUsd: normalized.priceUsd,
    amountUsd: normalized.amountUsd,
    shares: normalized.shares,
    fxRate: normalized.fxRate,
    amountThb: normalized.amountThb,
    fundingSource: normalized.fundingSource,
    note: normalized.note,
  };
}
