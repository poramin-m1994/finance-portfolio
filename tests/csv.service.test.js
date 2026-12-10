import { describe, it, expect } from 'vitest';
import {
  CSV_HEADERS,
  generateCsvTemplate,
  parseTransactionsCsv,
} from '../src/js/services/csv.service.js';

describe('csv.service', () => {
  it('generates a UTF-8 BOM CSV template with exact headers and 2 valid sample rows', () => {
    const template = generateCsvTemplate();

    expect(template.startsWith('\uFEFF')).toBe(true);
    const lines = template
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r?\n/);

    expect(lines[0]).toBe(CSV_HEADERS.join(','));
    expect(lines).toHaveLength(3); // header + 2 sample rows

    // Round-trip template through parser
    const parsed = parseTransactionsCsv(template, []);
    expect(parsed.validCount).toBe(2);
    expect(parsed.errorCount).toBe(0);
    expect(parsed.newTickers).toEqual(['SCBNDQ(SSF)', 'SCBSEMI(A)']);
    expect(parsed.rows[0].data.fundingSource).toBe('PRINCIPAL');
    expect(parsed.rows[0].data.units).toBeCloseTo(10000 / 14.5234, 4);
    expect(parsed.rows[1].data.fundingSource).toBe('DIVIDEND_REINVEST');
    expect(parsed.rows[1].data.units).toBeCloseTo(206.5262, 4);
  });

  it('parses Thai and English funding sources, auto-computes units, and detects new tickers', () => {
    const existingFunds = [{ id: 'f1', ticker: 'SCBNDQ(SSF)' }];
    const csv = [
      'date,ticker,type,navPrice,amount,units,fundingSource,note',
      '2025-01-10,scbndq(ssf),BUY,9.6004,"1,000",,เงินต้น,"DCA, รอบ 1"',
      '2025-01-20,SCBNDQ(SSF),BUY,10.0000,500,50,DIVIDEND_REINVEST,ปันผล',
      '2025-02-01,KKP S-PLUS,BUY,11.2500,2250,,PRINCIPAL,กองทุนใหม่',
      '2025-02-15,KKP S-PLUS,SELL,12.0000,1200,100,เงินปันผลลงทุนต่อ,ขายบางส่วน',
    ].join('\n');

    const result = parseTransactionsCsv(csv, existingFunds);

    expect(result.validCount).toBe(4);
    expect(result.errorCount).toBe(0);
    expect(result.newTickers).toEqual(['KKP S-PLUS']);

    // Row 1: matched existing fund, auto-computed units, Thai fundingSource, quoted comma note
    expect(result.rows[0].valid).toBe(true);
    expect(result.rows[0].isNewFund).toBe(false);
    expect(result.rows[0].data.fundId).toBe('f1');
    expect(result.rows[0].data.ticker).toBe('SCBNDQ(SSF)');
    expect(result.rows[0].data.amount).toBe(1000);
    expect(result.rows[0].data.units).toBeCloseTo(104.1623, 4);
    expect(result.rows[0].data.fundingSource).toBe('PRINCIPAL');
    expect(result.rows[0].data.note).toBe('DCA, รอบ 1');

    // Row 2: English DIVIDEND_REINVEST
    expect(result.rows[1].data.fundingSource).toBe('DIVIDEND_REINVEST');

    // Row 3: new fund detected, auto-computed units = 2250 / 11.25 = 200
    expect(result.rows[2].isNewFund).toBe(true);
    expect(result.rows[2].data.units).toBe(200);
    expect(result.rows[2].data.fundingSource).toBe('PRINCIPAL');

    // Row 4: SELL with Thai dividend reinvest
    expect(result.rows[3].data.type).toBe('SELL');
    expect(result.rows[3].data.fundingSource).toBe('DIVIDEND_REINVEST');
  });

  it('reports row-level validation errors and excludes invalid rows from newTickers', () => {
    const csv = [
      'date,ticker,type,navPrice,amount,units,fundingSource,note',
      '15/01/2025,BAD_DATE_FUND,BUY,10,1000,,เงินต้น,invalid date format',
      '2025-01-15,BAD_NUM_FUND,BUY,0,-500,,เงินต้น,invalid nav & amount',
      '2025-01-15,BAD_SRC_FUND,HOLD,10,1000,100,UNKNOWN_SRC,invalid type & source',
      '2025-01-15,VALID_FUND,BUY,10,1000,,เงินต้น,ok',
    ].join('\n');

    const result = parseTransactionsCsv(csv, []);

    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(3);
    expect(result.newTickers).toEqual(['VALID_FUND']);

    expect(result.rows[0].valid).toBe(false);
    expect(result.rows[0].errors.length).toBeGreaterThan(0);
    expect(result.rows[0].data).toBeNull();

    expect(result.rows[1].valid).toBe(false);
    expect(result.rows[1].errors.length).toBeGreaterThanOrEqual(2);

    expect(result.rows[2].valid).toBe(false);
    expect(result.rows[2].errors.length).toBeGreaterThanOrEqual(2);

    expect(result.rows[3].valid).toBe(true);
    expect(result.rows[3].data.ticker).toBe('VALID_FUND');
  });

  it('handles empty CSV text cleanly', () => {
    expect(parseTransactionsCsv('', [])).toEqual({
      rows: [],
      validCount: 0,
      errorCount: 0,
      newTickers: [],
    });
  });
});
