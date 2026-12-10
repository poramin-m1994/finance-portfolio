import { describe, it, expect } from 'vitest';
import {
  US_CSV_HEADERS,
  generateUsCsvTemplate,
  parseUsTransactionsCsv,
} from '../src/js/services/us-csv.service.js';

describe('us-csv.service', () => {
  it('generates a UTF-8 BOM CSV template with exact headers and 2 valid sample rows', () => {
    const template = generateUsCsvTemplate();

    expect(template.startsWith('\uFEFF')).toBe(true);
    const lines = template
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r?\n/);

    expect(lines[0]).toBe(US_CSV_HEADERS.join(','));
    expect(lines).toHaveLength(3);

    const parsed = parseUsTransactionsCsv(template, []);
    expect(parsed.validCount).toBe(2);
    expect(parsed.errorCount).toBe(0);
    expect(parsed.newTickers).toEqual(['VOO', 'AAPL']);

    // Row 1: VOO auto-computed shares & amountThb
    expect(parsed.rows[0].data.ticker).toBe('VOO');
    expect(parsed.rows[0].data.shares).toBeCloseTo(300 / 545.2, 6);
    expect(parsed.rows[0].data.amountThb).toBeCloseTo(300 * 34.25, 2);
    expect(parsed.rows[0].data.fundingSource).toBe('PRINCIPAL');

    // Row 2: AAPL with explicit shares & amountThb & DIVIDEND_REINVEST
    expect(parsed.rows[1].data.ticker).toBe('AAPL');
    expect(parsed.rows[1].data.shares).toBe(0.6369427);
    expect(parsed.rows[1].data.amountThb).toBe(5070);
    expect(parsed.rows[1].data.fundingSource).toBe('DIVIDEND_REINVEST');
  });

  it('parses Thai Google Sheet headers, currency symbols, DD/MM/YYYY & Buddhist Era dates', () => {
    const existingStocks = [{ id: 'us-1', ticker: 'VOO' }];
    const csv = [
      'DCA,ชื่อหุ้น,ราคาซื้อ/หน่วย USD,เงินลงทุน USD,จำนวนหน่วยลงทุนที่ได้,อัตราแลกเปลี่ยน THB,ราคา USD/THB,ประเภทเงิน,หมายเหตุ',
      '15/01/2025,voo,"$545.20","$300.00",0.5502568,"฿10,275.00",34.25,เงินต้น,"DCA, ม.ค."',
      '20/02/2568,AAPL,$235.50,$150,,฿5070,33.80,เงินปันผลลงทุนต่อ,ปี พ.ศ.',
      '2025/03/05,NVDA,120,240,,8400,35,PRINCIPAL,slash YMD',
    ].join('\n');

    const result = parseUsTransactionsCsv(csv, existingStocks);

    expect(result.validCount).toBe(3);
    expect(result.errorCount).toBe(0);
    expect(result.newTickers).toEqual(['AAPL', 'NVDA']);

    // Row 1: matched existing stock VOO, DD/MM/YYYY normalized, currency symbols stripped
    expect(result.rows[0].valid).toBe(true);
    expect(result.rows[0].isNewStock).toBe(false);
    expect(result.rows[0].data.stockId).toBe('us-1');
    expect(result.rows[0].data.date).toBe('2025-01-15');
    expect(result.rows[0].data.ticker).toBe('VOO');
    expect(result.rows[0].data.priceUsd).toBe(545.2);
    expect(result.rows[0].data.amountUsd).toBe(300);
    expect(result.rows[0].data.shares).toBe(0.5502568);
    expect(result.rows[0].data.amountThb).toBe(10275);
    expect(result.rows[0].data.fxRate).toBe(34.25);
    expect(result.rows[0].data.fundingSource).toBe('PRINCIPAL');
    expect(result.rows[0].data.note).toBe('DCA, ม.ค.');

    // Row 2: Buddhist Era 2568 -> 2025, auto-calc shares
    expect(result.rows[1].isNewStock).toBe(true);
    expect(result.rows[1].data.date).toBe('2025-02-20');
    expect(result.rows[1].data.shares).toBeCloseTo(150 / 235.5, 6);
    expect(result.rows[1].data.fundingSource).toBe('DIVIDEND_REINVEST');

    // Row 3: YYYY/MM/DD normalized
    expect(result.rows[2].data.date).toBe('2025-03-05');
    expect(result.rows[2].data.shares).toBe(2);
  });

  it('reports row-level validation errors and excludes invalid rows from newTickers', () => {
    const csv = [
      'date,ticker,type,priceUsd,amountUsd,shares,fxRate,amountThb,fundingSource,note',
      'not-a-date,BAD1,BUY,100,200,,34,,เงินต้น,bad date',
      '2025-01-15,BAD2,BUY,0,-100,,0,,เงินต้น,bad numbers',
      '2025-01-15,BAD3,HOLD,100,200,,34,,INVALID_SRC,bad type & source',
      '2025-01-15,MSFT,SELL,400,200,0.5,34.5,6900,PRINCIPAL,valid sell',
    ].join('\n');

    const result = parseUsTransactionsCsv(csv, []);

    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(3);
    expect(result.newTickers).toEqual(['MSFT']);

    expect(result.rows[0].valid).toBe(false);
    expect(result.rows[0].data).toBeNull();
    expect(result.rows[1].valid).toBe(false);
    expect(result.rows[2].valid).toBe(false);
    expect(result.rows[3].valid).toBe(true);
    expect(result.rows[3].data.type).toBe('SELL');
    expect(result.rows[3].data.ticker).toBe('MSFT');
  });

  it('handles empty CSV text cleanly', () => {
    expect(parseUsTransactionsCsv('', [])).toEqual({
      rows: [],
      validCount: 0,
      errorCount: 0,
      newTickers: [],
    });
  });
});
