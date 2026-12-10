import { normalizeTicker } from './fund.dto.js';

export { normalizeTicker };

export const US_ASSET_SUBTYPES = Object.freeze({
  STOCK: 'STOCK',
  ETF: 'ETF',
});

export const US_ASSET_SUBTYPE_LABELS = Object.freeze({
  STOCK: 'หุ้นรายตัว',
  ETF: 'ETF',
});

export const US_PRICE_SOURCES = Object.freeze({
  YAHOO: 'yahoo',
  MANUAL: 'manual',
});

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

export function createUsStockDTO(input = {}) {
  const price = Number(input.currentPriceUsd);
  const rawSubtype = String(input.assetSubtype ?? US_ASSET_SUBTYPES.STOCK)
    .trim()
    .toUpperCase();
  const assetSubtype =
    rawSubtype === US_ASSET_SUBTYPES.ETF
      ? US_ASSET_SUBTYPES.ETF
      : US_ASSET_SUBTYPES.STOCK;

  const priceSource =
    input.priceSource === US_PRICE_SOURCES.MANUAL
      ? US_PRICE_SOURCES.MANUAL
      : US_PRICE_SOURCES.YAHOO;

  return {
    id: input.id ?? null,
    ticker: normalizeTicker(input.ticker),
    name: String(input.name ?? '').trim(),
    assetSubtype,
    platform: String(input.platform ?? '').trim(),
    priceSource,
    currentPriceUsd: Number.isFinite(price) && price >= 0 ? price : 0,
    priceUpdatedAt: toIsoStringOrNull(input.priceUpdatedAt),
    createdAt: toIsoStringOrNull(input.createdAt),
    updatedAt: toIsoStringOrNull(input.updatedAt),
  };
}

export function validateUsStockInput(input = {}) {
  const errors = [];
  const ticker = normalizeTicker(input.ticker);

  if (!ticker) {
    errors.push('กรุณาระบุชื่อย่อหุ้นสหรัฐฯ (Ticker)');
  }

  if (
    input.assetSubtype !== undefined &&
    input.assetSubtype !== '' &&
    input.assetSubtype !== null
  ) {
    const rawSubtype = String(input.assetSubtype).trim().toUpperCase();
    if (
      rawSubtype !== US_ASSET_SUBTYPES.STOCK &&
      rawSubtype !== US_ASSET_SUBTYPES.ETF
    ) {
      errors.push('ประเภทสินทรัพย์ต้องเป็น STOCK หรือ ETF เท่านั้น');
    }
  }

  if (
    input.priceSource !== undefined &&
    input.priceSource !== '' &&
    input.priceSource !== null &&
    input.priceSource !== US_PRICE_SOURCES.YAHOO &&
    input.priceSource !== US_PRICE_SOURCES.MANUAL
  ) {
    errors.push('แหล่งราคาต้องเป็น yahoo หรือ manual เท่านั้น');
  }

  if (
    input.currentPriceUsd !== undefined &&
    input.currentPriceUsd !== '' &&
    input.currentPriceUsd !== null
  ) {
    const price = Number(input.currentPriceUsd);
    if (!Number.isFinite(price) || price < 0) {
      errors.push('ราคาล่าสุด (USD) ต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function fromFirestoreUsStock(docSnap) {
  const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
  return createUsStockDTO({
    ...data,
    id: docSnap.id ?? data?.id ?? null,
  });
}

export function toFirestoreUsStock(dto) {
  const normalized = createUsStockDTO(dto);
  return {
    ticker: normalized.ticker,
    name: normalized.name,
    assetSubtype: normalized.assetSubtype,
    platform: normalized.platform,
    priceSource: normalized.priceSource,
    currentPriceUsd: normalized.currentPriceUsd,
    priceUpdatedAt: normalized.priceUpdatedAt,
  };
}
