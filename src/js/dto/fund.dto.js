export const PRICE_SOURCES = Object.freeze({
  SETTRADE: 'settrade',
  MANUAL: 'manual',
});

export function normalizeTicker(t) {
  return String(t ?? '')
    .trim()
    .toUpperCase();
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

export function createFundDTO(input = {}) {
  const nav = Number(input.currentNav);
  const priceSource =
    input.priceSource === PRICE_SOURCES.MANUAL
      ? PRICE_SOURCES.MANUAL
      : PRICE_SOURCES.SETTRADE;

  return {
    id: input.id ?? null,
    ticker: normalizeTicker(input.ticker),
    name: String(input.name ?? '').trim(),
    platform: String(input.platform ?? '').trim(),
    priceSource,
    currentNav: Number.isFinite(nav) && nav >= 0 ? nav : 0,
    navUpdatedAt: toIsoStringOrNull(input.navUpdatedAt),
    createdAt: toIsoStringOrNull(input.createdAt),
    updatedAt: toIsoStringOrNull(input.updatedAt),
  };
}

export function validateFundInput(input = {}) {
  const errors = [];
  const ticker = normalizeTicker(input.ticker);

  if (!ticker) {
    errors.push('กรุณาระบุชื่อย่อกองทุน (Ticker)');
  }

  if (
    input.priceSource !== undefined &&
    input.priceSource !== '' &&
    input.priceSource !== PRICE_SOURCES.SETTRADE &&
    input.priceSource !== PRICE_SOURCES.MANUAL
  ) {
    errors.push('แหล่งราคาต้องเป็น settrade หรือ manual เท่านั้น');
  }

  if (
    input.currentNav !== undefined &&
    input.currentNav !== '' &&
    input.currentNav !== null
  ) {
    const nav = Number(input.currentNav);
    if (!Number.isFinite(nav) || nav < 0) {
      errors.push('ราคา NAV ปัจจุบันต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function fromFirestoreFund(docSnap) {
  const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
  return createFundDTO({
    ...data,
    id: docSnap.id ?? data?.id ?? null,
  });
}

export function toFirestoreFund(dto) {
  const normalized = createFundDTO(dto);
  return {
    ticker: normalized.ticker,
    name: normalized.name,
    platform: normalized.platform,
    priceSource: normalized.priceSource,
    currentNav: normalized.currentNav,
    navUpdatedAt: normalized.navUpdatedAt,
  };
}
