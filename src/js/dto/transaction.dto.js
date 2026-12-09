import { normalizeTicker } from './fund.dto.js';

export const TRANSACTION_TYPES = Object.freeze({
  BUY: 'BUY',
  SELL: 'SELL',
});

export const FUNDING_SOURCES = Object.freeze({
  PRINCIPAL: 'PRINCIPAL',
  DIVIDEND_REINVEST: 'DIVIDEND_REINVEST',
});

export const FUNDING_SOURCE_LABELS = Object.freeze({
  PRINCIPAL: 'เงินต้น',
  DIVIDEND_REINVEST: 'เงินปันผลลงทุนต่อ',
});

const PRINCIPAL_ALIASES = new Set([
  'principal',
  'เงินต้น',
  'เงินต้นจริง',
  'cash',
  'capital',
]);

const DIVIDEND_ALIASES = new Set([
  'dividend_reinvest',
  'dividend-reinvest',
  'dividend reinvest',
  'dividend',
  'reinvest',
  'เงินปันผลลงทุนต่อ',
  'ปันผลลงทุนต่อ',
  'เงินปันผล',
  'ปันผล',
]);

export function normalizeFundingSource(val) {
  if (val === undefined || val === null || String(val).trim() === '') {
    return FUNDING_SOURCES.PRINCIPAL;
  }
  const key = String(val).trim().toLowerCase();
  if (PRINCIPAL_ALIASES.has(key)) return FUNDING_SOURCES.PRINCIPAL;
  if (DIVIDEND_ALIASES.has(key)) return FUNDING_SOURCES.DIVIDEND_REINVEST;
  return null;
}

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

export function createTransactionDTO(input = {}) {
  const rawType = String(input.type ?? TRANSACTION_TYPES.BUY)
    .trim()
    .toUpperCase();
  const type =
    rawType === TRANSACTION_TYPES.SELL
      ? TRANSACTION_TYPES.SELL
      : TRANSACTION_TYPES.BUY;

  const navPrice = Number(input.navPrice);
  const amount = Number(input.amount);
  const rawUnits = Number(input.units);

  const safeNav = Number.isFinite(navPrice) && navPrice > 0 ? navPrice : 0;
  const safeAmount = Number.isFinite(amount) && amount > 0 ? amount : 0;
  let safeUnits = Number.isFinite(rawUnits) && rawUnits > 0 ? rawUnits : 0;

  if (safeUnits === 0 && safeNav > 0 && safeAmount > 0) {
    safeUnits = Number((safeAmount / safeNav).toFixed(6));
  }

  const fundingSource =
    normalizeFundingSource(input.fundingSource) || FUNDING_SOURCES.PRINCIPAL;

  return {
    id: input.id ?? null,
    date: String(input.date ?? '').trim(),
    fundId: String(input.fundId ?? '').trim(),
    ticker: normalizeTicker(input.ticker),
    type,
    navPrice: safeNav,
    amount: safeAmount,
    units: safeUnits,
    fundingSource,
    note: String(input.note ?? '').trim(),
    createdAt: toIsoStringOrNull(input.createdAt),
    updatedAt: toIsoStringOrNull(input.updatedAt),
  };
}

export function validateTransactionInput(input = {}) {
  const errors = [];

  const date = String(input.date ?? '').trim();
  if (!date || !isValidIsoDate(date)) {
    errors.push('วันที่ต้องอยู่ในรูปแบบ YYYY-MM-DD ที่ถูกต้อง');
  }

  const fundId = String(input.fundId ?? '').trim();
  const ticker = normalizeTicker(input.ticker);
  if (!fundId && !ticker) {
    errors.push('กรุณาเลือกกองทุนหรือระบุชื่อย่อกองทุน (Ticker)');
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

  const navPrice = Number(input.navPrice);
  if (!Number.isFinite(navPrice) || navPrice <= 0) {
    errors.push('ราคาต่อหน่วย (NAV) ต้องมากกว่า 0');
  }

  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    errors.push('จำนวนเงินลงทุน (THB) ต้องมากกว่า 0');
  }

  const hasUnits =
    input.units !== undefined &&
    input.units !== null &&
    String(input.units).trim() !== '';
  if (hasUnits) {
    const units = Number(input.units);
    if (!Number.isFinite(units) || units <= 0) {
      errors.push('จำนวนหน่วยลงทุนต้องมากกว่า 0');
    }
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

export function fromFirestoreTransaction(docSnap) {
  const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
  return createTransactionDTO({
    ...data,
    id: docSnap.id ?? data?.id ?? null,
  });
}

export function toFirestoreTransaction(dto) {
  const normalized = createTransactionDTO(dto);
  return {
    date: normalized.date,
    fundId: normalized.fundId,
    ticker: normalized.ticker,
    type: normalized.type,
    navPrice: normalized.navPrice,
    amount: normalized.amount,
    units: normalized.units,
    fundingSource: normalized.fundingSource,
    note: normalized.note,
  };
}
