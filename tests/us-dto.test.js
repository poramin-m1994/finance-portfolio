import { describe, it, expect } from 'vitest';
import {
  US_ASSET_SUBTYPES,
  US_ASSET_SUBTYPE_LABELS,
  US_PRICE_SOURCES,
  normalizeTicker,
  createUsStockDTO,
  validateUsStockInput,
  fromFirestoreUsStock,
  toFirestoreUsStock,
} from '../src/js/dto/us-stock.dto.js';
import {
  TRANSACTION_TYPES,
  FUNDING_SOURCES,
  FUNDING_SOURCE_LABELS,
  normalizeFundingSource,
  createUsTransactionDTO,
  validateUsTransactionInput,
  fromFirestoreUsTransaction,
  toFirestoreUsTransaction,
} from '../src/js/dto/us-transaction.dto.js';

describe('us-stock.dto', () => {
  it('exposes expected subtype constants, labels, and price sources', () => {
    expect(US_ASSET_SUBTYPES).toEqual({ STOCK: 'STOCK', ETF: 'ETF' });
    expect(US_ASSET_SUBTYPE_LABELS).toEqual({ STOCK: 'หุ้นรายตัว', ETF: 'ETF' });
    expect(US_PRICE_SOURCES).toEqual({ YAHOO: 'yahoo', MANUAL: 'manual' });
    expect(normalizeTicker('  voo  ')).toBe('VOO');
  });

  it('creates a normalized US Stock DTO with safe defaults', () => {
    const dto = createUsStockDTO({
      id: 'us-1',
      ticker: ' aapl ',
      name: ' Apple Inc. ',
      assetSubtype: 'stock',
      platform: ' Dime! ',
      priceSource: 'manual',
      currentPriceUsd: '235.5',
    });

    expect(dto).toEqual({
      id: 'us-1',
      ticker: 'AAPL',
      name: 'Apple Inc.',
      assetSubtype: US_ASSET_SUBTYPES.STOCK,
      platform: 'Dime!',
      priceSource: US_PRICE_SOURCES.MANUAL,
      currentPriceUsd: 235.5,
      priceUpdatedAt: null,
      createdAt: null,
      updatedAt: null,
    });

    const etfFallback = createUsStockDTO({
      ticker: 'voo',
      assetSubtype: 'etf',
      currentPriceUsd: -10,
    });
    expect(etfFallback.ticker).toBe('VOO');
    expect(etfFallback.assetSubtype).toBe(US_ASSET_SUBTYPES.ETF);
    expect(etfFallback.priceSource).toBe(US_PRICE_SOURCES.YAHOO);
    expect(etfFallback.currentPriceUsd).toBe(0);
    expect(etfFallback.id).toBeNull();
  });

  it('validates US stock input accurately', () => {
    expect(
      validateUsStockInput({
        ticker: 'VOO',
        assetSubtype: 'ETF',
        priceSource: 'yahoo',
        currentPriceUsd: 545.2,
      }),
    ).toEqual({ valid: true, errors: [] });

    expect(
      validateUsStockInput({
        ticker: 'AAPL',
        assetSubtype: 'STOCK',
        priceSource: 'manual',
        currentPriceUsd: 0,
      }),
    ).toEqual({ valid: true, errors: [] });

    const missingTicker = validateUsStockInput({ ticker: '   ' });
    expect(missingTicker.valid).toBe(false);
    expect(missingTicker.errors.length).toBeGreaterThan(0);

    const invalidAll = validateUsStockInput({
      ticker: 'MSFT',
      assetSubtype: 'CRYPTO',
      priceSource: 'bloomberg',
      currentPriceUsd: -5,
    });
    expect(invalidAll.valid).toBe(false);
    expect(invalidAll.errors).toHaveLength(3);
  });

  it('maps to and from Firestore US stock documents', () => {
    const fakeTimestamp = {
      toDate: () => new Date('2025-03-05T12:00:00.000Z'),
    };
    const snap = {
      id: 'us-doc-1',
      data: () => ({
        ticker: 'qqq',
        name: 'Invesco QQQ Trust',
        assetSubtype: 'etf',
        platform: 'InnovestX',
        priceSource: 'yahoo',
        currentPriceUsd: 510.25,
        priceUpdatedAt: fakeTimestamp,
      }),
    };

    const dto = fromFirestoreUsStock(snap);
    expect(dto.id).toBe('us-doc-1');
    expect(dto.ticker).toBe('QQQ');
    expect(dto.assetSubtype).toBe('ETF');
    expect(dto.priceUpdatedAt).toBe('2025-03-05T12:00:00.000Z');

    const fsData = toFirestoreUsStock(dto);
    expect(fsData).toEqual({
      ticker: 'QQQ',
      name: 'Invesco QQQ Trust',
      assetSubtype: 'ETF',
      platform: 'InnovestX',
      priceSource: 'yahoo',
      currentPriceUsd: 510.25,
      priceUpdatedAt: '2025-03-05T12:00:00.000Z',
    });
  });
});

describe('us-transaction.dto', () => {
  it('re-exports transaction types and funding source helpers', () => {
    expect(TRANSACTION_TYPES).toEqual({ BUY: 'BUY', SELL: 'SELL' });
    expect(FUNDING_SOURCES.PRINCIPAL).toBe('PRINCIPAL');
    expect(FUNDING_SOURCE_LABELS.DIVIDEND_REINVEST).toBe('เงินปันผลลงทุนต่อ');
    expect(normalizeFundingSource('เงินต้น')).toBe('PRINCIPAL');
    expect(normalizeFundingSource('เงินปันผลลงทุนต่อ')).toBe('DIVIDEND_REINVEST');
  });

  it('auto-calculates fractional shares up to 7 decimals and amountThb from amountUsd + fxRate', () => {
    const dto = createUsTransactionDTO({
      id: 'ustx-1',
      date: '2025-01-15',
      stockId: 'us-1',
      ticker: ' voo ',
      type: 'buy',
      priceUsd: 545.2,
      amountUsd: 300,
      fxRate: 34.25,
      fundingSource: 'เงินต้น',
      note: ' DCA รอบ 1 ',
    });

    expect(dto.ticker).toBe('VOO');
    expect(dto.type).toBe(TRANSACTION_TYPES.BUY);
    expect(dto.shares).toBe(Number((300 / 545.2).toFixed(7))); // 0.5502568
    expect(dto.amountThb).toBe(10275); // 300 * 34.25
    expect(dto.fundingSource).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(dto.note).toBe('DCA รอบ 1');
  });

  it('auto-calculates amountUsd from amountThb / fxRate and shares from derived amountUsd', () => {
    const dto = createUsTransactionDTO({
      date: '2025-02-01',
      ticker: 'AAPL',
      type: 'BUY',
      priceUsd: 200,
      amountThb: 6800,
      fxRate: 34,
      fundingSource: 'DIVIDEND_REINVEST',
    });

    expect(dto.amountUsd).toBe(200);
    expect(dto.shares).toBe(1);
    expect(dto.amountThb).toBe(6800);
    expect(dto.fxRate).toBe(34);
    expect(dto.fundingSource).toBe(FUNDING_SOURCES.DIVIDEND_REINVEST);
  });

  it('auto-calculates fxRate from amountThb / amountUsd when fxRate is omitted', () => {
    const dto = createUsTransactionDTO({
      date: '2025-02-10',
      ticker: 'MSFT',
      type: 'SELL',
      priceUsd: 400,
      amountUsd: 200,
      shares: 0.5,
      amountThb: 6900,
      fundingSource: 'PRINCIPAL',
    });

    expect(dto.type).toBe(TRANSACTION_TYPES.SELL);
    expect(dto.fxRate).toBe(34.5);
    expect(dto.shares).toBe(0.5);
  });

  it('auto-calculates amountUsd from shares * priceUsd when amountUsd is omitted', () => {
    const dto = createUsTransactionDTO({
      date: '2025-02-12',
      ticker: 'NVDA',
      type: 'BUY',
      priceUsd: 120,
      shares: 2.5,
      fxRate: 35,
    });

    expect(dto.amountUsd).toBe(300);
    expect(dto.amountThb).toBe(10500);
  });

  it('validates US transaction input for valid and invalid cases', () => {
    // Valid with amountUsd + fxRate (shares and amountThb auto-derived)
    expect(
      validateUsTransactionInput({
        date: '2025-01-15',
        ticker: 'VOO',
        type: 'BUY',
        priceUsd: 545.2,
        amountUsd: 300,
        fxRate: 34.25,
        fundingSource: 'เงินต้น',
      }),
    ).toEqual({ valid: true, errors: [] });

    // Valid with amountThb + fxRate (amountUsd derived)
    expect(
      validateUsTransactionInput({
        date: '2025-01-20',
        stockId: 'us-1',
        type: 'SELL',
        priceUsd: 235.5,
        amountThb: 5000,
        fxRate: 34,
        fundingSource: 'DIVIDEND_REINVEST',
      }),
    ).toEqual({ valid: true, errors: [] });

    // Valid with amountUsd + amountThb (fxRate derived)
    expect(
      validateUsTransactionInput({
        date: '2025-01-25',
        ticker: 'AAPL',
        type: 'BUY',
        priceUsd: 230,
        amountUsd: 100,
        amountThb: 3450,
      }),
    ).toEqual({ valid: true, errors: [] });

    // Invalid date, missing stockId/ticker, bad type, bad price, negative numbers, bad fundingSource
    const invalid = validateUsTransactionInput({
      date: '2025-02-30',
      stockId: '',
      ticker: '',
      type: 'HOLD',
      priceUsd: 0,
      amountUsd: -10,
      shares: -1,
      fxRate: 0,
      amountThb: -100,
      fundingSource: 'BONUS',
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(8);

    // Missing both amountUsd and derivable fields, plus missing fxRate
    const missingAmounts = validateUsTransactionInput({
      date: '2025-01-15',
      ticker: 'VOO',
      type: 'BUY',
      priceUsd: 500,
    });
    expect(missingAmounts.valid).toBe(false);
    expect(missingAmounts.errors).toHaveLength(2);
  });

  it('maps to and from Firestore US transaction documents', () => {
    const snap = {
      id: 'ustx-99',
      data: () => ({
        date: '2025-02-20',
        stockId: 'us-2',
        ticker: 'aapl',
        type: 'BUY',
        priceUsd: 235.5,
        amountUsd: 150,
        shares: 0.6369427,
        fxRate: 33.8,
        amountThb: 5070,
        fundingSource: 'เงินปันผลลงทุนต่อ',
        note: 'reinvest',
      }),
    };

    const dto = fromFirestoreUsTransaction(snap);
    expect(dto.id).toBe('ustx-99');
    expect(dto.ticker).toBe('AAPL');
    expect(dto.fundingSource).toBe(FUNDING_SOURCES.DIVIDEND_REINVEST);
    expect(dto.shares).toBe(0.6369427);

    const fsData = toFirestoreUsTransaction(dto);
    expect(fsData).toEqual({
      date: '2025-02-20',
      stockId: 'us-2',
      ticker: 'AAPL',
      type: 'BUY',
      priceUsd: 235.5,
      amountUsd: 150,
      shares: 0.6369427,
      fxRate: 33.8,
      amountThb: 5070,
      fundingSource: 'DIVIDEND_REINVEST',
      note: 'reinvest',
    });
  });
});
