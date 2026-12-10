import { describe, it, expect } from 'vitest';
import {
  PRICE_SOURCES,
  normalizeTicker,
  createFundDTO,
  validateFundInput,
  fromFirestoreFund,
  toFirestoreFund,
} from '../src/js/dto/fund.dto.js';
import {
  TRANSACTION_TYPES,
  FUNDING_SOURCES,
  FUNDING_SOURCE_LABELS,
  normalizeFundingSource,
  createTransactionDTO,
  validateTransactionInput,
  fromFirestoreTransaction,
  toFirestoreTransaction,
} from '../src/js/dto/transaction.dto.js';

describe('fund.dto', () => {
  it('normalizes tickers by trimming and uppercasing', () => {
    expect(normalizeTicker('  scbndq(ssf) ')).toBe('SCBNDQ(SSF)');
    expect(normalizeTicker('kkp s-plus')).toBe('KKP S-PLUS');
    expect(normalizeTicker(null)).toBe('');
    expect(normalizeTicker(undefined)).toBe('');
  });

  it('creates a normalized Fund DTO with safe defaults', () => {
    const dto = createFundDTO({
      id: 'fund-1',
      ticker: ' scbndq(ssf) ',
      name: ' SCB Nasdaq 100 SSF ',
      platform: ' InnovestX ',
      priceSource: 'manual',
      currentNav: '13.6406',
    });

    expect(dto).toEqual({
      id: 'fund-1',
      ticker: 'SCBNDQ(SSF)',
      name: 'SCB Nasdaq 100 SSF',
      platform: 'InnovestX',
      priceSource: PRICE_SOURCES.MANUAL,
      currentNav: 13.6406,
      navUpdatedAt: null,
      createdAt: null,
      updatedAt: null,
    });

    const fallback = createFundDTO({ ticker: 'scbsemi(a)', currentNav: -5 });
    expect(fallback.priceSource).toBe(PRICE_SOURCES.SETTRADE);
    expect(fallback.currentNav).toBe(0);
    expect(fallback.id).toBeNull();
  });

  it('validates fund input accurately', () => {
    expect(
      validateFundInput({
        ticker: 'SCBNDQ(SSF)',
        priceSource: 'settrade',
        currentNav: 13.6406,
      }),
    ).toEqual({ valid: true, errors: [] });

    expect(
      validateFundInput({
        ticker: 'PVD Fund',
        priceSource: 'manual',
        currentNav: 0,
      }),
    ).toEqual({ valid: true, errors: [] });

    const missingTicker = validateFundInput({ ticker: '   ' });
    expect(missingTicker.valid).toBe(false);
    expect(missingTicker.errors.length).toBeGreaterThan(0);

    const invalidSourceAndNav = validateFundInput({
      ticker: 'SCB',
      priceSource: 'bloomberg',
      currentNav: -1,
    });
    expect(invalidSourceAndNav.valid).toBe(false);
    expect(invalidSourceAndNav.errors).toHaveLength(2);
  });

  it('maps to and from Firestore fund documents', () => {
    const fakeTimestamp = {
      toDate: () => new Date('2025-03-01T10:00:00.000Z'),
    };
    const snap = {
      id: 'doc-123',
      data: () => ({
        ticker: 'scbsemi(a)',
        name: 'SCB Semiconductor',
        platform: 'Finnomena',
        priceSource: 'settrade',
        currentNav: 12.5,
        navUpdatedAt: fakeTimestamp,
      }),
    };

    const dto = fromFirestoreFund(snap);
    expect(dto.id).toBe('doc-123');
    expect(dto.ticker).toBe('SCBSEMI(A)');
    expect(dto.navUpdatedAt).toBe('2025-03-01T10:00:00.000Z');

    const fsData = toFirestoreFund(dto);
    expect(fsData).toEqual({
      ticker: 'SCBSEMI(A)',
      name: 'SCB Semiconductor',
      platform: 'Finnomena',
      priceSource: 'settrade',
      currentNav: 12.5,
      navUpdatedAt: '2025-03-01T10:00:00.000Z',
    });
  });
});

describe('transaction.dto', () => {
  it('normalizes Thai and English funding sources', () => {
    expect(FUNDING_SOURCE_LABELS.PRINCIPAL).toBe('เงินต้น');
    expect(FUNDING_SOURCE_LABELS.DIVIDEND_REINVEST).toBe('เงินปันผลลงทุนต่อ');

    // Empty / missing defaults to PRINCIPAL
    expect(normalizeFundingSource('')).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(normalizeFundingSource(undefined)).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(normalizeFundingSource(null)).toBe(FUNDING_SOURCES.PRINCIPAL);

    // English & Thai Principal aliases
    expect(normalizeFundingSource('PRINCIPAL')).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(normalizeFundingSource('principal')).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(normalizeFundingSource('  เงินต้น  ')).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(normalizeFundingSource('เงินต้นจริง')).toBe(FUNDING_SOURCES.PRINCIPAL);

    // English & Thai Dividend Reinvest aliases
    expect(normalizeFundingSource('DIVIDEND_REINVEST')).toBe(
      FUNDING_SOURCES.DIVIDEND_REINVEST,
    );
    expect(normalizeFundingSource('dividend reinvest')).toBe(
      FUNDING_SOURCES.DIVIDEND_REINVEST,
    );
    expect(normalizeFundingSource('เงินปันผลลงทุนต่อ')).toBe(
      FUNDING_SOURCES.DIVIDEND_REINVEST,
    );
    expect(normalizeFundingSource('ปันผลลงทุนต่อ')).toBe(
      FUNDING_SOURCES.DIVIDEND_REINVEST,
    );
    expect(normalizeFundingSource('ปันผล')).toBe(
      FUNDING_SOURCES.DIVIDEND_REINVEST,
    );

    // Unknown value returns null
    expect(normalizeFundingSource('bonus')).toBeNull();
    expect(normalizeFundingSource('อื่นๆ')).toBeNull();
  });

  it('creates a Transaction DTO and auto-computes units when omitted', () => {
    const dto = createTransactionDTO({
      id: 'tx-1',
      date: '2024-06-15',
      fundId: 'fund-1',
      ticker: ' scbndq(ssf) ',
      type: 'buy',
      navPrice: 9.6004,
      amount: 1000,
      fundingSource: 'เงินต้น',
      note: ' DCA ',
    });

    expect(dto.type).toBe(TRANSACTION_TYPES.BUY);
    expect(dto.ticker).toBe('SCBNDQ(SSF)');
    expect(dto.fundingSource).toBe(FUNDING_SOURCES.PRINCIPAL);
    expect(dto.units).toBeCloseTo(104.162327, 4);
    expect(dto.note).toBe('DCA');

    const sellDto = createTransactionDTO({
      date: '2025-01-10',
      ticker: 'SCBNDQ(SSF)',
      type: 'SELL',
      navPrice: 13.5,
      amount: 1350,
      units: 100,
      fundingSource: 'เงินปันผลลงทุนต่อ',
    });
    expect(sellDto.type).toBe(TRANSACTION_TYPES.SELL);
    expect(sellDto.units).toBe(100);
    expect(sellDto.fundingSource).toBe(FUNDING_SOURCES.DIVIDEND_REINVEST);
  });

  it('validates transaction input for valid and invalid cases', () => {
    const validBuy = validateTransactionInput({
      date: '2025-02-28',
      fundId: 'fund-1',
      ticker: 'SCBNDQ(SSF)',
      type: 'BUY',
      navPrice: 14.5234,
      amount: 10000,
      units: 688.544,
      fundingSource: 'เงินต้น',
    });
    expect(validBuy).toEqual({ valid: true, errors: [] });

    const validWithoutUnits = validateTransactionInput({
      date: '2025-02-28',
      ticker: 'SCBNDQ(SSF)',
      type: 'SELL',
      navPrice: 14.5234,
      amount: 5000,
      fundingSource: 'DIVIDEND_REINVEST',
    });
    expect(validWithoutUnits).toEqual({ valid: true, errors: [] });

    // Invalid calendar date (Feb 30), missing fund/ticker, bad type, bad numbers, bad fundingSource
    const invalid = validateTransactionInput({
      date: '2025-02-30',
      fundId: '',
      ticker: '',
      type: 'SWAP',
      navPrice: 0,
      amount: -500,
      units: -10,
      fundingSource: 'INVALID_SOURCE',
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors).toHaveLength(7);
  });

  it('maps to and from Firestore transaction documents', () => {
    const snap = {
      id: 'tx-99',
      data: () => ({
        date: '2025-01-15',
        fundId: 'f1',
        ticker: 'scbndq(ssf)',
        type: 'BUY',
        navPrice: 10,
        amount: 2000,
        units: 200,
        fundingSource: 'เงินปันผลลงทุนต่อ',
        note: 'reinvest',
      }),
    };

    const dto = fromFirestoreTransaction(snap);
    expect(dto.id).toBe('tx-99');
    expect(dto.ticker).toBe('SCBNDQ(SSF)');
    expect(dto.fundingSource).toBe(FUNDING_SOURCES.DIVIDEND_REINVEST);

    const fsData = toFirestoreTransaction(dto);
    expect(fsData).toEqual({
      date: '2025-01-15',
      fundId: 'f1',
      ticker: 'SCBNDQ(SSF)',
      type: 'BUY',
      navPrice: 10,
      amount: 2000,
      units: 200,
      fundingSource: 'DIVIDEND_REINVEST',
      note: 'reinvest',
    });
  });
});
