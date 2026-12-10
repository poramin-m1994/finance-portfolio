import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  escapeCsvCell,
  buildCsvContent,
  buildPrintReportHtml,
  exportOverviewReport,
  exportFundsDashboardReport,
  exportFundsTransactionsReport,
  exportUsDashboardReport,
  exportUsTransactionsReport,
} from '../src/js/services/report.service.js';
import { calculatePortfolio } from '../src/js/services/portfolio.calc.js';
import { calculateUsPortfolio } from '../src/js/services/us-portfolio.calc.js';
import { calculateOverviewPortfolio } from '../src/js/services/overview.calc.js';

describe('report.service — CSV helpers', () => {
  it('escapes CSV cells with commas, quotes, newlines, and nullish values', () => {
    expect(escapeCsvCell('VOO')).toBe('VOO');
    expect(escapeCsvCell(123.45)).toBe('123.45');
    expect(escapeCsvCell(null)).toBe('');
    expect(escapeCsvCell(undefined)).toBe('');
    expect(escapeCsvCell('DCA, รอบ 1')).toBe('"DCA, รอบ 1"');
    expect(escapeCsvCell('Say "Hi"')).toBe('"Say ""Hi"""');
    expect(escapeCsvCell('Line1\nLine2')).toBe('"Line1\nLine2"');
    expect(escapeCsvCell('Line1\r\nLine2')).toBe('"Line1\r\nLine2"');
  });

  it('builds UTF-8 BOM CSV content with CRLF line endings and Thai headers', () => {
    const csv = buildCsvContent(
      ['กองทุน', 'หมายเหตุ'],
      [
        ['SCBNDQ(SSF)', 'DCA, ม.ค.'],
        ['VOO', 'ซื้อ "เพิ่ม"'],
      ],
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe(
      '\uFEFFกองทุน,หมายเหตุ\r\nSCBNDQ(SSF),"DCA, ม.ค."\r\nVOO,"ซื้อ ""เพิ่ม"""\r\n',
    );
  });
});

describe('report.service — buildPrintReportHtml', () => {
  it('renders XSS-safe A4 HTML with KPIs, metadata chips, tables, and print CSS', () => {
    const html = buildPrintReportHtml({
      title: 'รายงาน <script>alert(1)</script>',
      subtitle: 'สรุปพอร์ต & ผลตอบแทน',
      generatedAt: '2025-03-01T10:30:00.000Z',
      metadata: [{ label: 'แพลตฟอร์ม', value: '<b>InnovestX</b>' }],
      kpis: [
        { label: 'กำไรสุทธิ', value: '+฿12,345.67', subtext: '+12.34%', tone: 'positive' },
        { label: 'ขาดทุน', value: '-฿500.00', tone: 'negative' },
      ],
      sections: [
        {
          title: 'รายการสินทรัพย์',
          columns: [
            { label: 'Ticker' },
            { label: 'กำไร/ขาดทุน', align: 'right' },
          ],
          rows: [
            [
              { text: '<img src=x onerror=alert(1)>', bold: true },
              { text: '+฿1,000.00', align: 'right', tone: 'positive' },
            ],
          ],
        },
      ],
    });

    // XSS payloads must be escaped
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<b>InnovestX</b>');
    expect(html).toContain('&lt;b&gt;InnovestX&lt;/b&gt;');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');

    // Structure, KPIs, tones, fonts, and @media print
    expect(html).toContain('Noto Sans Thai');
    expect(html).toContain('@media print');
    expect(html).toContain('tone-positive');
    expect(html).toContain('tone-negative');
    expect(html).toContain('+฿12,345.67');
    expect(html).toContain('window.print()');
  });
});

describe('report.service — 5 module report exporters', () => {
  let writtenHtml = '';
  let mockWin;

  beforeEach(() => {
    writtenHtml = '';
    mockWin = {
      document: {
        open: vi.fn(),
        write: vi.fn((html) => {
          writtenHtml = html;
        }),
        close: vi.fn(),
      },
      focus: vi.fn(),
    };
    vi.stubGlobal('window', { open: vi.fn(() => mockWin) });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const funds = [
    { id: 'f1', ticker: 'SCBNDQ(SSF)', name: 'SCB Nasdaq 100', platform: 'InnovestX', currentNav: 12 },
  ];
  const fundTxs = [
    {
      id: 'ft1',
      date: '2025-01-15',
      fundId: 'f1',
      ticker: 'SCBNDQ(SSF)',
      type: 'BUY',
      navPrice: 10,
      amount: 10000,
      units: 1000,
      fundingSource: 'PRINCIPAL',
      note: 'DCA',
    },
  ];
  const usStocks = [
    { id: 's1', ticker: 'VOO', name: 'Vanguard S&P 500 ETF', assetSubtype: 'ETF', platform: 'Dime!', currentPriceUsd: 500 },
  ];
  const usTxs = [
    {
      id: 'ut1',
      date: '2025-01-20',
      stockId: 's1',
      ticker: 'VOO',
      type: 'BUY',
      priceUsd: 400,
      amountUsd: 400,
      shares: 1,
      fxRate: 35,
      amountThb: 14000,
      fundingSource: 'PRINCIPAL',
      note: 'First buy',
    },
  ];

  const fundsPortfolio = calculatePortfolio(funds, fundTxs);
  const usPortfolio = calculateUsPortfolio(usStocks, usTxs, 35);
  const overview = calculateOverviewPortfolio({ fundsPortfolio, usPortfolio, currentFxRate: 35 });

  it('exportOverviewReport generates CSV and PDF print HTML with unmasked numbers', () => {
    const csv = exportOverviewReport('csv', { overview, currentFxRate: 35 });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('VOO');
    expect(csv).toContain('SCBNDQ(SSF)');
    expect(csv).toContain('17500.00'); // VOO MV: 1 * 500 * 35

    const opened = exportOverviewReport('pdf', { overview, currentFxRate: 35 });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('รายงานภาพรวมสัดส่วนการลงทุน');
    expect(writtenHtml).toContain('VOO');
    expect(writtenHtml).toContain('SCBNDQ(SSF)');
  });

  it('exportFundsDashboardReport generates CSV and PDF print HTML', () => {
    const csv = exportFundsDashboardReport('csv', {
      portfolio: fundsPortfolio,
      platformLabel: 'InnovestX',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('SCBNDQ(SSF)');
    expect(csv).toContain('12000.00');

    const opened = exportFundsDashboardReport('pdf', {
      portfolio: fundsPortfolio,
      platformLabel: 'InnovestX',
    });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('รายงานสรุปพอร์ตกองทุนรวม');
    expect(writtenHtml).toContain('InnovestX');
  });

  it('exportFundsTransactionsReport includes Lot P/L in CSV and PDF', () => {
    const fundMap = new Map(funds.map((f) => [f.id, f]));
    const csv = exportFundsTransactionsReport('csv', {
      transactions: fundTxs,
      fundMap,
      filterSummary: 'ทั้งหมด',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('SCBNDQ(SSF)');
    expect(csv).toContain('2000.00'); // Lot PL: 12000 - 10000

    const opened = exportFundsTransactionsReport('pdf', {
      transactions: fundTxs,
      fundMap,
      filterSummary: 'ทั้งหมด',
    });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('SCBNDQ(SSF)');
  });

  it('exportUsDashboardReport generates CSV and PDF print HTML', () => {
    const csv = exportUsDashboardReport('csv', {
      portfolio: usPortfolio,
      currentFxRate: 35,
      subtypeLabel: 'ETF',
      platformLabel: 'Dime!',
      currency: 'USD',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('VOO');
    expect(csv).toContain('500.00');

    const opened = exportUsDashboardReport('pdf', {
      portfolio: usPortfolio,
      currentFxRate: 35,
      subtypeLabel: 'ETF',
      platformLabel: 'Dime!',
      currency: 'USD',
    });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('VOO');
    expect(writtenHtml).toContain('Dime!');
  });

  it('exportUsTransactionsReport includes Lot P/L in USD and THB in CSV and PDF', () => {
    const stockMap = new Map(usStocks.map((s) => [s.id, s]));
    const csv = exportUsTransactionsReport('csv', {
      transactions: usTxs,
      stockMap,
      currentFxRate: 35,
      filterSummary: 'VOO',
    });
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('VOO');
    expect(csv).toContain('100.00'); // Lot PL USD: 500 - 400
    expect(csv).toContain('3500.00'); // Lot PL THB: 17500 - 14000

    const opened = exportUsTransactionsReport('pdf', {
      transactions: usTxs,
      stockMap,
      currentFxRate: 35,
      filterSummary: 'VOO',
    });
    expect(opened).toBe(true);
    expect(writtenHtml).toContain('VOO');
  });
});
