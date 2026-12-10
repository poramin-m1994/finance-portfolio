import {
  formatNumber,
  formatTHB,
  formatUSD,
  formatNav,
  formatUnits,
  formatStockPrice,
  formatShares,
  formatFxRate,
  formatPercent,
  formatDateTH,
  escapeHtml,
  showToast,
} from '../utils/format.js';
import {
  FUNDING_SOURCE_LABELS,
  TRANSACTION_TYPES,
} from '../dto/transaction.dto.js';
import {
  US_ASSET_SUBTYPE_LABELS,
  normalizeTicker,
} from '../dto/us-stock.dto.js';
import { calculateLotPL } from './portfolio.calc.js';
import { calculateUsLotPL } from './us-portfolio.calc.js';

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatGeneratedAtTH(generatedAt) {
  const dt = generatedAt ? new Date(generatedAt) : new Date();
  if (Number.isNaN(dt.getTime())) {
    return formatDateTH(new Date());
  }
  const datePart = formatDateTH(dt);
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${datePart} เวลา ${hh}:${mm} น.`;
}

function lookupEntity(collection, id, ticker) {
  if (!collection) return null;
  const normTicker = normalizeTicker(ticker);

  if (collection instanceof Map) {
    if (id && collection.has(id)) return collection.get(id);
    if (normTicker && collection.has(normTicker)) return collection.get(normTicker);
    for (const item of collection.values()) {
      if (item && id && item.id === id) return item;
      if (item && normTicker && normalizeTicker(item.ticker) === normTicker) {
        return item;
      }
    }
    return null;
  }

  if (typeof collection === 'object') {
    if (id && collection[id]) return collection[id];
    if (normTicker && collection[normTicker]) return collection[normTicker];
    for (const item of Object.values(collection)) {
      if (item && id && item.id === id) return item;
      if (item && normTicker && normalizeTicker(item.ticker) === normTicker) {
        return item;
      }
    }
  }

  return null;
}

function getTone(num) {
  const n = Number(num) || 0;
  if (n > 0) return 'positive';
  if (n < 0) return 'negative';
  return 'neutral';
}

function formatSignedTHB(v) {
  const n = Number(v) || 0;
  if (n > 0) return `+${formatTHB(n)}`;
  return formatTHB(n);
}

function formatSignedUSD(v) {
  const n = Number(v) || 0;
  if (n > 0) return `+${formatUSD(n)}`;
  return formatUSD(n);
}

function roundForCsv(v, decimals = 2) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return n.toFixed(decimals);
}

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(headers = [], rows = []) {
  const bom = '\uFEFF';
  const lines = [];
  if (Array.isArray(headers) && headers.length > 0) {
    lines.push(headers.map(escapeCsvCell).join(','));
  }
  for (const row of rows || []) {
    if (Array.isArray(row)) {
      lines.push(row.map(escapeCsvCell).join(','));
    }
  }
  return `${bom}${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(filename, headers = [], rows = []) {
  const content = buildCsvContent(headers, rows);
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return content;
  }
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename || `fundport-report-${getTodayIsoDate()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return content;
}

export function buildPrintReportHtml({
  title = 'รายงานพอร์ตการลงทุน',
  subtitle = '',
  generatedAt = new Date().toISOString(),
  metadata = [],
  kpis = [],
  sections = [],
} = {}) {
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle);
  const safeGenerated = escapeHtml(formatGeneratedAtTH(generatedAt));

  const metaChipsHtml = (metadata || [])
    .filter((item) => item !== null && item !== undefined && item !== '')
    .map((item) => {
      if (typeof item === 'string') {
        return `<span class="meta-chip">${escapeHtml(item)}</span>`;
      }
      const label = escapeHtml(item.label || '');
      const value = escapeHtml(item.value ?? '');
      return `<span class="meta-chip"><strong>${label}:</strong> ${value}</span>`;
    })
    .join('');

  const kpisHtml =
    Array.isArray(kpis) && kpis.length > 0
      ? `<section class="kpi-grid">${kpis
          .map((kpi) => {
            const toneClass =
              kpi?.tone === 'positive'
                ? 'tone-positive'
                : kpi?.tone === 'negative'
                  ? 'tone-negative'
                  : '';
            const subHtml = kpi?.subtext
              ? `<div class="kpi-sub">${escapeHtml(kpi.subtext)}</div>`
              : '';
            return `<div class="kpi-card">
              <div class="kpi-label">${escapeHtml(kpi?.label || '')}</div>
              <div class="kpi-value ${toneClass}">${escapeHtml(kpi?.value ?? '')}</div>
              ${subHtml}
            </div>`;
          })
          .join('')}</section>`
      : '';

  const sectionsHtml = (sections || [])
    .map((sec) => {
      const cols = Array.isArray(sec?.columns) ? sec.columns : [];
      const rows = Array.isArray(sec?.rows) ? sec.rows : [];
      const secTitleHtml = sec?.title
        ? `<h2 class="section-title">${escapeHtml(sec.title)}</h2>`
        : '';
      const secSubHtml = sec?.subtitle
        ? `<p class="section-sub">${escapeHtml(sec.subtitle)}</p>`
        : '';

      const headHtml = cols
        .map((col) => {
          const isObj = typeof col === 'object' && col !== null;
          const label = isObj ? col.label : col;
          const align = isObj && col.align === 'right' ? 'text-right' : isObj && col.align === 'center' ? 'text-center' : '';
          return `<th class="${align}">${escapeHtml(label ?? '')}</th>`;
        })
        .join('');

      let bodyHtml = '';
      if (rows.length === 0) {
        const emptyText = escapeHtml(sec?.emptyText || 'ไม่พบข้อมูลสำหรับรายงานนี้');
        bodyHtml = `<tr><td colspan="${Math.max(cols.length, 1)}" class="empty-cell">${emptyText}</td></tr>`;
      } else {
        bodyHtml = rows
          .map((row) => {
            const cellsHtml = (row || [])
              .map((cell, idx) => {
                const colDef = cols[idx];
                const colAlign =
                  typeof colDef === 'object' && colDef !== null ? colDef.align : '';
                const isObj = typeof cell === 'object' && cell !== null;
                const text = isObj ? (cell.text ?? cell.value ?? '') : cell;
                const align = (isObj && cell.align) || colAlign || '';
                const tone = isObj ? cell.tone : '';
                const bold = isObj && cell.bold ? 'font-bold' : '';
                const classes = [
                  align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : '',
                  tone === 'positive' ? 'tone-positive' : tone === 'negative' ? 'tone-negative' : '',
                  bold,
                ]
                  .filter(Boolean)
                  .join(' ');
                return `<td class="${classes}">${escapeHtml(text ?? '')}</td>`;
              })
              .join('');
            return `<tr>${cellsHtml}</tr>`;
          })
          .join('');
      }

      return `<section class="report-section">
        ${secTitleHtml}
        ${secSubHtml}
        <div class="table-wrap">
          <table>
            <thead><tr>${headHtml}</tr></thead>
            <tbody>${bodyHtml}</tbody>
          </table>
        </div>
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — FundPort</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Barlow:wght@500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: #f8fafc;
      color: #0f172a;
      font-family: 'Noto Sans Thai', 'Barlow', -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 12px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .report-toolbar {
      max-width: 1020px;
      margin: 0 auto 16px;
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
    .toolbar-btn {
      appearance: none;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      padding: 8px 14px;
      border-radius: 8px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .toolbar-btn.primary {
      background: #16a34a;
      border-color: #16a34a;
      color: #ffffff;
    }
    .report-page {
      max-width: 1020px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 12px;
      padding: 28px 32px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 14px;
      margin-bottom: 16px;
    }
    .brand-badge {
      display: inline-block;
      font-family: 'Barlow', 'Noto Sans Thai', sans-serif;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #16a34a;
      margin-bottom: 4px;
    }
    .report-title {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      color: #0f172a;
    }
    .report-subtitle {
      margin: 4px 0 0;
      font-size: 12px;
      color: #475569;
    }
    .generated-at {
      text-align: right;
      font-size: 11px;
      color: #475569;
      white-space: nowrap;
    }
    .meta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 16px;
    }
    .meta-chip {
      display: inline-block;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      border-radius: 999px;
      padding: 3px 10px;
      font-size: 11px;
      color: #334155;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpi-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .kpi-label {
      font-size: 11px;
      color: #475569;
      margin-bottom: 4px;
    }
    .kpi-value {
      font-family: 'Barlow', 'Noto Sans Thai', sans-serif;
      font-size: 18px;
      font-weight: 700;
      color: #0f172a;
    }
    .kpi-sub {
      font-size: 11px;
      color: #64748b;
      margin-top: 2px;
    }
    .report-section {
      margin-top: 20px;
    }
    .section-title {
      margin: 0 0 4px;
      font-size: 14px;
      font-weight: 700;
      color: #0f172a;
    }
    .section-sub {
      margin: 0 0 10px;
      font-size: 11px;
      color: #64748b;
    }
    .table-wrap {
      width: 100%;
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    thead th {
      background: #f1f5f9;
      font-weight: 600;
      color: #1e293b;
      white-space: nowrap;
    }
    tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    tr {
      break-inside: avoid;
    }
    .text-right {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .text-center {
      text-align: center;
    }
    .font-bold {
      font-weight: 700;
    }
    .tone-positive {
      color: #15803d;
    }
    .tone-negative {
      color: #dc2626;
    }
    .empty-cell {
      text-align: center;
      color: #64748b;
      padding: 16px;
    }
    .report-footer {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 10px;
      color: #64748b;
    }
    @page {
      size: A4;
      margin: 12mm;
    }
    @media print {
      body {
        background: #ffffff;
        padding: 0;
      }
      .report-toolbar {
        display: none !important;
      }
      .report-page {
        border: none;
        border-radius: 0;
        box-shadow: none;
        padding: 0;
        max-width: 100%;
      }
    }
  </style>
</head>
<body>
  <div class="report-toolbar">
    <button type="button" class="toolbar-btn primary" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
    <button type="button" class="toolbar-btn" onclick="window.close()">ปิดหน้าต่าง</button>
  </div>
  <main class="report-page">
    <header class="report-header">
      <div>
        <div class="brand-badge">FundPort • Multi-Asset Portfolio Tracker</div>
        <h1 class="report-title">${safeTitle}</h1>
        ${safeSubtitle ? `<p class="report-subtitle">${safeSubtitle}</p>` : ''}
      </div>
      <div class="generated-at">
        <div><strong>วันที่สร้างรายงาน</strong></div>
        <div>${safeGenerated}</div>
      </div>
    </header>
    ${metaChipsHtml ? `<div class="meta-row">${metaChipsHtml}</div>` : ''}
    ${kpisHtml}
    ${sectionsHtml}
    <footer class="report-footer">
      <span>สร้างโดย FundPort</span>
      <span>ข้อมูลตัวเลขจริง ณ เวลาที่ออกรายงาน (${safeGenerated})</span>
    </footer>
  </main>
  <script>
    window.addEventListener('load', function () {
      var trigger = function () { window.print(); };
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(function () { setTimeout(trigger, 150); });
      } else {
        setTimeout(trigger, 250);
      }
    });
  </script>
</body>
</html>`;
}

export function openPrintReport(config = {}) {
  const html = buildPrintReportHtml(config);
  if (typeof window === 'undefined') {
    return false;
  }

  const win = window.open('', '_blank');
  if (!win) {
    showToast(
      'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปเพื่อพิมพ์หรือบันทึกเป็น PDF',
      'warning',
    );
    return false;
  }

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  return true;
}

export function exportOverviewReport(
  format = 'csv',
  { overview = null, currentFxRate = 34.0 } = {},
) {
  const summary = overview?.summary || {};
  const assetTypes = Array.isArray(overview?.assetTypes) ? overview.assetTypes : [];
  const topHoldings = Array.isArray(overview?.topHoldings) ? overview.topHoldings : [];
  const fxRate = Number(currentFxRate || summary.currentFxRate) || 34.0;
  const filename = `fundport-overview-${getTodayIsoDate()}.csv`;

  if (format === 'csv') {
    const headers = [
      'ประเภทสินทรัพย์',
      'ชื่อย่อ (Ticker)',
      'ชื่อสินทรัพย์',
      'แพลตฟอร์ม',
      'ต้นทุนรวม (THB)',
      'มูลค่าปัจจุบัน (THB)',
      'กำไร/ขาดทุนสุทธิ (THB)',
      'ผลตอบแทน (%)',
      'สัดส่วนต่อพอร์ต (%)',
    ];
    const rows = topHoldings.map((h) => [
      h.assetTypeLabel || h.assetType || '',
      h.ticker || '',
      h.name || '',
      h.platform || '',
      roundForCsv(h.costBasisThb, 2),
      roundForCsv(h.marketValueThb, 2),
      roundForCsv(h.netPLThb, 2),
      roundForCsv(h.netPLPercent, 2),
      roundForCsv(h.allocationPercent, 2),
    ]);
    return downloadCsv(filename, headers, rows);
  }

  return openPrintReport({
    title: 'รายงานภาพรวมสัดส่วนการลงทุน',
    subtitle: 'สรุปมูลค่าพอร์ตทั้งหมดตามประเภทสินทรัพย์และอันดับสินทรัพย์ที่ถือ (หน่วย THB)',
    metadata: [
      { label: 'อัตราแลกเปลี่ยน USD/THB', value: `฿${formatFxRate(fxRate)}` },
      { label: 'สินทรัพย์ที่ถือทั้งหมด', value: `${summary.totalAssetCount || 0} รายการ` },
    ],
    kpis: [
      {
        label: 'มูลค่าพอร์ตรวมทั้งหมด',
        value: formatTHB(summary.totalMarketValueThb || 0),
      },
      {
        label: 'เงินลงทุนรวมทั้งหมด',
        value: formatTHB(summary.totalCostBasisThb || 0),
      },
      {
        label: 'กำไร/ขาดทุนสุทธิรวม',
        value: formatSignedTHB(summary.netPLThb || 0),
        subtext: formatPercent(summary.netPLPercent || 0, true),
        tone: getTone(summary.netPLThb),
      },
      {
        label: 'จำนวนสินทรัพย์ที่ถือ',
        value: `${summary.totalAssetCount || 0} รายการ`,
        subtext: `กองทุนรวม ${summary.mutualFundCount || 0} • หุ้นสหรัฐฯ ${summary.usStockCount || 0}`,
      },
    ],
    sections: [
      {
        title: 'สัดส่วนตามประเภทสินทรัพย์ (Asset Types)',
        columns: [
          { label: 'ประเภทสินทรัพย์' },
          { label: 'จำนวนที่ถือ', align: 'right' },
          { label: 'ต้นทุนรวม (THB)', align: 'right' },
          { label: 'มูลค่าปัจจุบัน (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุนสุทธิ (THB)', align: 'right' },
          { label: 'ผลตอบแทน (%)', align: 'right' },
          { label: 'สัดส่วน (%)', align: 'right' },
        ],
        rows: assetTypes.map((a) => [
          { text: a.label || a.key || '', bold: true },
          `${a.assetCount || 0}`,
          formatTHB(a.costBasisThb || 0),
          formatTHB(a.marketValueThb || 0),
          { text: formatSignedTHB(a.netPLThb || 0), tone: getTone(a.netPLThb) },
          { text: formatPercent(a.netPLPercent || 0, true), tone: getTone(a.netPLPercent) },
          formatPercent(a.allocationPercent || 0),
        ]),
      },
      {
        title: 'รายการสินทรัพย์ที่ถือทั้งหมด (Top Holdings)',
        columns: [
          { label: 'ประเภท' },
          { label: 'Ticker' },
          { label: 'ชื่อสินทรัพย์' },
          { label: 'แพลตฟอร์ม' },
          { label: 'ต้นทุน (THB)', align: 'right' },
          { label: 'มูลค่าปัจจุบัน (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุน (THB)', align: 'right' },
          { label: 'สัดส่วน (%)', align: 'right' },
        ],
        rows: topHoldings.map((h) => [
          h.assetTypeLabel || '',
          { text: h.ticker || '', bold: true },
          h.name || '-',
          h.platform || '-',
          formatTHB(h.costBasisThb || 0),
          formatTHB(h.marketValueThb || 0),
          {
            text: `${formatSignedTHB(h.netPLThb || 0)} (${formatPercent(h.netPLPercent || 0, true)})`,
            tone: getTone(h.netPLThb),
          },
          formatPercent(h.allocationPercent || 0),
        ]),
        emptyText: 'ยังไม่มีสินทรัพย์ที่ถือในพอร์ต',
      },
    ],
  });
}

export function exportFundsDashboardReport(
  format = 'csv',
  { portfolio = null, platformLabel = 'ทุกแพลตฟอร์ม' } = {},
) {
  const summary = portfolio?.summary || {};
  const holdings = Array.isArray(portfolio?.holdings) ? portfolio.holdings : [];
  const filename = `fundport-funds-${getTodayIsoDate()}.csv`;

  if (format === 'csv') {
    const headers = [
      'ชื่อย่อกองทุน',
      'ชื่อกองทุน',
      'แพลตฟอร์ม',
      'จำนวนหน่วย',
      'ต้นทุนเฉลี่ย (THB)',
      'NAV ล่าสุด (THB)',
      'เงินลงทุนรวม (THB)',
      'มูลค่าปัจจุบัน (THB)',
      'กำไร/ขาดทุนสุทธิ (THB)',
      'ผลตอบแทน (%)',
      'สัดส่วน (%)',
    ];
    const rows = holdings.map((h) => [
      h.ticker || '',
      h.name || '',
      h.platform || '',
      roundForCsv(h.units, 4),
      roundForCsv(h.avgCost, 4),
      roundForCsv(h.currentNav, 4),
      roundForCsv(h.costBasis, 2),
      roundForCsv(h.marketValue, 2),
      roundForCsv(h.netPL, 2),
      roundForCsv(h.netPLPercent, 2),
      roundForCsv(h.allocationPercent, 2),
    ]);
    return downloadCsv(filename, headers, rows);
  }

  return openPrintReport({
    title: 'รายงานสรุปพอร์ตกองทุนรวม',
    subtitle: 'สรุปมูลค่า ต้นทุน ผลตอบแทน และสัดส่วนการถือครองกองทุนรวม (หน่วย THB)',
    metadata: [
      { label: 'แพลตฟอร์ม', value: platformLabel },
      { label: 'กองทุนที่ถือ', value: `${summary.fundCount || 0} กองทุน` },
    ],
    kpis: [
      {
        label: 'มูลค่าพอร์ตกองทุนรวม',
        value: formatTHB(summary.totalMarketValue || 0),
      },
      {
        label: 'เงินลงทุนรวม (Cost Basis)',
        value: formatTHB(summary.totalCostBasis || 0),
        subtext: `เงินต้น ${formatTHB(summary.totalPrincipal || 0)} • ปันผล ${formatTHB(summary.totalDividendReinvested || 0)}`,
      },
      {
        label: 'กำไร/ขาดทุนสุทธิ',
        value: formatSignedTHB(summary.netPL || 0),
        subtext: formatPercent(summary.netPLPercent || 0, true),
        tone: getTone(summary.netPL),
      },
      {
        label: 'สัดส่วนเงินต้น',
        value: formatPercent(summary.principalRatio || 0),
        subtext: `กองทุนที่ถือ ${summary.fundCount || 0} / ${summary.totalFunds || holdings.length} กองทุน`,
      },
    ],
    sections: [
      {
        title: 'รายละเอียดกองทุนรวมที่ถือครอง',
        columns: [
          { label: 'กองทุน' },
          { label: 'แพลตฟอร์ม' },
          { label: 'จำนวนหน่วย', align: 'right' },
          { label: 'ต้นทุนเฉลี่ย', align: 'right' },
          { label: 'NAV ล่าสุด', align: 'right' },
          { label: 'เงินลงทุน (THB)', align: 'right' },
          { label: 'มูลค่าปัจจุบัน (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุน (THB)', align: 'right' },
          { label: 'สัดส่วน (%)', align: 'right' },
        ],
        rows: holdings.map((h) => [
          { text: h.name ? `${h.ticker} (${h.name})` : h.ticker || '', bold: true },
          h.platform || '-',
          formatUnits(h.units || 0),
          formatNav(h.avgCost || 0),
          formatNav(h.currentNav || 0),
          formatTHB(h.costBasis || 0),
          formatTHB(h.marketValue || 0),
          {
            text: `${formatSignedTHB(h.netPL || 0)} (${formatPercent(h.netPLPercent || 0, true)})`,
            tone: getTone(h.netPL),
          },
          formatPercent(h.allocationPercent || 0),
        ]),
        emptyText: 'ไม่พบข้อมูลกองทุนรวม',
      },
    ],
  });
}

export function exportFundsTransactionsReport(
  format = 'csv',
  { transactions = [], fundMap = new Map(), filterSummary = '' } = {},
) {
  const filename = `fundport-funds-transactions-${getTodayIsoDate()}.csv`;

  let totalBought = 0;
  let totalSold = 0;
  let totalCurrentValue = 0;
  let totalLotPL = 0;

  const enriched = (transactions || []).map((tx) => {
    const fund = lookupEntity(fundMap, tx?.fundId, tx?.ticker);
    const currentNav = Number(fund?.currentNav ?? tx?.navPrice) || 0;
    const lot = calculateLotPL(tx, currentNav);
    const amount = Number(tx?.amount) || 0;
    if (String(tx?.type || TRANSACTION_TYPES.BUY).toUpperCase() === TRANSACTION_TYPES.SELL) {
      totalSold += amount;
    } else {
      totalBought += amount;
      totalCurrentValue += lot.currentValue;
      totalLotPL += lot.pl;
    }
    return {
      tx,
      ticker: fund?.ticker || tx?.ticker || '',
      fundingLabel:
        FUNDING_SOURCE_LABELS[tx?.fundingSource] || tx?.fundingSource || 'เงินต้น',
      lot,
    };
  });

  if (format === 'csv') {
    const headers = [
      'วันที่',
      'กองทุน',
      'ประเภท',
      'ราคา/หน่วย (NAV)',
      'จำนวนเงิน (THB)',
      'จำนวนหน่วย',
      'แหล่งเงิน',
      'มูลค่าปัจจุบัน (THB)',
      'กำไร/ขาดทุน (THB)',
      'ผลตอบแทน (%)',
      'หมายเหตุ',
    ];
    const rows = enriched.map(({ tx, ticker, fundingLabel, lot }) => [
      tx?.date || '',
      ticker,
      tx?.type || TRANSACTION_TYPES.BUY,
      roundForCsv(tx?.navPrice, 4),
      roundForCsv(tx?.amount, 2),
      roundForCsv(tx?.units, 4),
      fundingLabel,
      roundForCsv(lot.currentValue, 2),
      roundForCsv(lot.pl, 2),
      roundForCsv(lot.plPercent, 2),
      tx?.note || '',
    ]);
    return downloadCsv(filename, headers, rows);
  }

  return openPrintReport({
    title: 'รายงานรายการซื้อขายกองทุนรวม',
    subtitle: 'รายละเอียดรายการซื้อ-ขายกองทุนรวม พร้อมมูลค่าปัจจุบันและกำไร/ขาดทุนราย Lot',
    metadata: [
      { label: 'ตัวกรอง', value: filterSummary || 'ทั้งหมด' },
      { label: 'จำนวนรายการ', value: `${enriched.length} รายการ` },
    ],
    kpis: [
      { label: 'จำนวนรายการทั้งหมด', value: `${enriched.length} รายการ` },
      { label: 'ยอดซื้อรวม', value: formatTHB(totalBought) },
      { label: 'ยอดขายรวม', value: formatTHB(totalSold) },
      {
        label: 'กำไร/ขาดทุนรวม (Lot ซื้อ)',
        value: formatSignedTHB(totalLotPL),
        subtext: `มูลค่าปัจจุบัน ${formatTHB(totalCurrentValue)}`,
        tone: getTone(totalLotPL),
      },
    ],
    sections: [
      {
        title: 'รายการซื้อขายกองทุนรวม',
        columns: [
          { label: 'วันที่' },
          { label: 'กองทุน' },
          { label: 'ประเภท', align: 'center' },
          { label: 'NAV', align: 'right' },
          { label: 'จำนวนเงิน (THB)', align: 'right' },
          { label: 'จำนวนหน่วย', align: 'right' },
          { label: 'แหล่งเงิน' },
          { label: 'มูลค่าปัจจุบัน', align: 'right' },
          { label: 'กำไร/ขาดทุน', align: 'right' },
          { label: 'หมายเหตุ' },
        ],
        rows: enriched.map(({ tx, ticker, fundingLabel, lot }) => [
          formatDateTH(tx?.date),
          { text: ticker, bold: true },
          tx?.type || TRANSACTION_TYPES.BUY,
          formatNav(tx?.navPrice || 0),
          formatTHB(tx?.amount || 0),
          formatUnits(tx?.units || 0),
          fundingLabel,
          lot.isSell ? '-' : formatTHB(lot.currentValue),
          lot.isSell
            ? '-'
            : {
                text: `${formatSignedTHB(lot.pl)} (${formatPercent(lot.plPercent, true)})`,
                tone: getTone(lot.pl),
              },
          tx?.note || '-',
        ]),
        emptyText: 'ไม่พบรายการซื้อขายกองทุนรวมตามเงื่อนไขที่เลือก',
      },
    ],
  });
}

export function exportUsDashboardReport(
  format = 'csv',
  {
    portfolio = null,
    currentFxRate = 34.0,
    subtypeLabel = 'ทุกประเภท',
    platformLabel = 'ทุกแพลตฟอร์ม',
    currency = 'THB',
  } = {},
) {
  const summary = portfolio?.summary || {};
  const holdings = Array.isArray(portfolio?.holdings) ? portfolio.holdings : [];
  const subtypeBreakdown = Array.isArray(portfolio?.subtypeBreakdown)
    ? portfolio.subtypeBreakdown
    : [];
  const fxRate = Number(currentFxRate || summary.currentFxRate) || 34.0;
  const filename = `fundport-us-stocks-${getTodayIsoDate()}.csv`;

  if (format === 'csv') {
    const headers = [
      'Ticker',
      'ชื่อหุ้น/ETF',
      'ประเภท',
      'แพลตฟอร์ม',
      'จำนวนหุ้น',
      'ต้นทุนเฉลี่ย (USD)',
      'ราคาล่าสุด (USD)',
      'เงินลงทุน (USD)',
      'มูลค่าปัจจุบัน (USD)',
      'กำไร/ขาดทุน (USD)',
      'เงินลงทุน (THB)',
      'มูลค่าปัจจุบัน (THB)',
      'กำไร/ขาดทุน (THB)',
      'ผลตอบแทน THB (%)',
      'สัดส่วน (%)',
    ];
    const rows = holdings.map((h) => [
      h.ticker || '',
      h.name || '',
      US_ASSET_SUBTYPE_LABELS[h.assetSubtype] || h.assetSubtype || '',
      h.platform || '',
      roundForCsv(h.shares, 6),
      roundForCsv(h.avgCostUsd, 2),
      roundForCsv(h.currentPriceUsd, 2),
      roundForCsv(h.costBasisUsd, 2),
      roundForCsv(h.marketValueUsd, 2),
      roundForCsv(h.netPLUsd, 2),
      roundForCsv(h.costBasisThb, 2),
      roundForCsv(h.marketValueThb, 2),
      roundForCsv(h.netPLThb, 2),
      roundForCsv(h.netPLThbPercent, 2),
      roundForCsv(h.allocationPercent, 2),
    ]);
    return downloadCsv(filename, headers, rows);
  }

  const isUsdPrimary = String(currency || 'THB').toUpperCase() === 'USD';

  return openPrintReport({
    title: 'รายงานสรุปพอร์ตหุ้นสหรัฐฯ (US Stocks & ETFs)',
    subtitle: 'สรุปมูลค่า ต้นทุน กำไร/ขาดทุน ทั้งสกุลเงิน USD และ THB รวมผลต่างอัตราแลกเปลี่ยน',
    metadata: [
      { label: 'ประเภทย่อย', value: subtypeLabel },
      { label: 'แพลตฟอร์ม', value: platformLabel },
      { label: 'เรท USD/THB', value: `฿${formatFxRate(fxRate)}` },
      { label: 'สกุลเงินหลัก', value: isUsdPrimary ? 'USD' : 'THB' },
    ],
    kpis: [
      {
        label: 'มูลค่าพอร์ตหุ้นสหรัฐฯ',
        value: isUsdPrimary
          ? formatUSD(summary.totalMarketValueUsd || 0)
          : formatTHB(summary.totalMarketValueThb || 0),
        subtext: isUsdPrimary
          ? formatTHB(summary.totalMarketValueThb || 0)
          : formatUSD(summary.totalMarketValueUsd || 0),
      },
      {
        label: 'เงินลงทุนรวม (Cost Basis)',
        value: isUsdPrimary
          ? formatUSD(summary.totalCostBasisUsd || 0)
          : formatTHB(summary.totalCostBasisThb || 0),
        subtext: isUsdPrimary
          ? `ต้นทุนวันซื้อ ${formatTHB(summary.totalCostBasisThb || 0)}`
          : `ต้นทุน ${formatUSD(summary.totalCostBasisUsd || 0)}`,
      },
      {
        label: 'กำไร/ขาดทุนสุทธิ (USD)',
        value: formatSignedUSD(summary.netPLUsd || 0),
        subtext: formatPercent(summary.netPLUsdPercent || 0, true),
        tone: getTone(summary.netPLUsd),
      },
      {
        label: 'กำไร/ขาดทุนสุทธิ (THB รวมค่าเงิน)',
        value: formatSignedTHB(summary.netPLThb || 0),
        subtext: formatPercent(summary.netPLThbPercent || 0, true),
        tone: getTone(summary.netPLThb),
      },
    ],
    sections: [
      {
        title: 'สัดส่วนตามประเภทย่อย (หุ้นรายตัว vs ETF)',
        columns: [
          { label: 'ประเภท' },
          { label: 'จำนวนที่ถือ', align: 'right' },
          { label: 'มูลค่าปัจจุบัน (USD)', align: 'right' },
          { label: 'มูลค่าปัจจุบัน (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุน (THB)', align: 'right' },
          { label: 'สัดส่วน (%)', align: 'right' },
        ],
        rows: subtypeBreakdown.map((item) => [
          { text: item.label || item.subtype || '', bold: true },
          `${item.count || 0}`,
          formatUSD(item.marketValueUsd || 0),
          formatTHB(item.marketValueThb || 0),
          { text: formatSignedTHB(item.netPLThb || 0), tone: getTone(item.netPLThb) },
          formatPercent(item.allocationPercent || 0),
        ]),
      },
      {
        title: 'รายละเอียดหุ้นสหรัฐฯ / ETF ที่ถือครอง',
        columns: [
          { label: 'Ticker' },
          { label: 'ประเภท' },
          { label: 'แพลตฟอร์ม' },
          { label: 'จำนวนหุ้น', align: 'right' },
          { label: 'ต้นทุนเฉลี่ย', align: 'right' },
          { label: 'ราคาล่าสุด', align: 'right' },
          { label: 'มูลค่า (USD)', align: 'right' },
          { label: 'กำไร/ขาดทุน (USD)', align: 'right' },
          { label: 'มูลค่า (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุน (THB)', align: 'right' },
          { label: 'สัดส่วน (%)', align: 'right' },
        ],
        rows: holdings.map((h) => [
          { text: h.name ? `${h.ticker} (${h.name})` : h.ticker || '', bold: true },
          US_ASSET_SUBTYPE_LABELS[h.assetSubtype] || h.assetSubtype || '-',
          h.platform || '-',
          formatShares(h.shares || 0),
          formatStockPrice(h.avgCostUsd || 0),
          formatStockPrice(h.currentPriceUsd || 0),
          formatUSD(h.marketValueUsd || 0),
          {
            text: `${formatSignedUSD(h.netPLUsd || 0)} (${formatPercent(h.netPLUsdPercent || 0, true)})`,
            tone: getTone(h.netPLUsd),
          },
          formatTHB(h.marketValueThb || 0),
          {
            text: `${formatSignedTHB(h.netPLThb || 0)} (${formatPercent(h.netPLThbPercent || 0, true)})`,
            tone: getTone(h.netPLThb),
          },
          formatPercent(h.allocationPercent || 0),
        ]),
        emptyText: 'ไม่พบข้อมูลหุ้นสหรัฐฯ',
      },
    ],
  });
}

export function exportUsTransactionsReport(
  format = 'csv',
  {
    transactions = [],
    stockMap = new Map(),
    currentFxRate = 34.0,
    filterSummary = '',
  } = {},
) {
  const fxRate = Number(currentFxRate) || 34.0;
  const filename = `fundport-us-transactions-${getTodayIsoDate()}.csv`;

  let totalBoughtUsd = 0;
  let totalBoughtThb = 0;
  let totalSoldUsd = 0;
  let totalSoldThb = 0;
  let totalLotPLUsd = 0;
  let totalLotPLThb = 0;

  const enriched = (transactions || []).map((tx) => {
    const stock = lookupEntity(stockMap, tx?.stockId, tx?.ticker);
    const currentPriceUsd = Number(stock?.currentPriceUsd ?? tx?.priceUsd) || 0;
    const lot = calculateUsLotPL(tx, currentPriceUsd, fxRate);
    const amtUsd = Number(tx?.amountUsd) || 0;
    const amtThb = Number(tx?.amountThb) || 0;

    if (String(tx?.type || TRANSACTION_TYPES.BUY).toUpperCase() === TRANSACTION_TYPES.SELL) {
      totalSoldUsd += amtUsd;
      totalSoldThb += amtThb;
    } else {
      totalBoughtUsd += amtUsd;
      totalBoughtThb += amtThb;
      totalLotPLUsd += lot.plUsd;
      totalLotPLThb += lot.plThb;
    }

    return {
      tx,
      ticker: stock?.ticker || tx?.ticker || '',
      fundingLabel:
        FUNDING_SOURCE_LABELS[tx?.fundingSource] || tx?.fundingSource || 'เงินต้น',
      lot,
    };
  });

  if (format === 'csv') {
    const headers = [
      'วันที่',
      'Ticker',
      'ประเภท',
      'ราคา/หุ้น (USD)',
      'เงินลงทุน (USD)',
      'จำนวนหุ้น',
      'เรท USD/THB',
      'เงินลงทุน (THB)',
      'แหล่งเงิน',
      'มูลค่าปัจจุบัน (USD)',
      'กำไร/ขาดทุน (USD)',
      'มูลค่าปัจจุบัน (THB)',
      'กำไร/ขาดทุน (THB)',
      'หมายเหตุ',
    ];
    const rows = enriched.map(({ tx, ticker, fundingLabel, lot }) => [
      tx?.date || '',
      ticker,
      tx?.type || TRANSACTION_TYPES.BUY,
      roundForCsv(tx?.priceUsd, 2),
      roundForCsv(tx?.amountUsd, 2),
      roundForCsv(tx?.shares, 7),
      roundForCsv(tx?.fxRate, 4),
      roundForCsv(tx?.amountThb, 2),
      fundingLabel,
      roundForCsv(lot.currentValueUsd, 2),
      roundForCsv(lot.plUsd, 2),
      roundForCsv(lot.currentValueThb, 2),
      roundForCsv(lot.plThb, 2),
      tx?.note || '',
    ]);
    return downloadCsv(filename, headers, rows);
  }

  return openPrintReport({
    title: 'รายงานรายการซื้อขายหุ้นสหรัฐฯ',
    subtitle: 'รายละเอียดรายการซื้อ-ขายหุ้นสหรัฐฯ พร้อมกำไร/ขาดทุนราย Lot ทั้ง USD และ THB',
    metadata: [
      { label: 'ตัวกรอง', value: filterSummary || 'ทั้งหมด' },
      { label: 'เรท USD/THB ปัจจุบัน', value: `฿${formatFxRate(fxRate)}` },
      { label: 'จำนวนรายการ', value: `${enriched.length} รายการ` },
    ],
    kpis: [
      { label: 'จำนวนรายการทั้งหมด', value: `${enriched.length} รายการ` },
      {
        label: 'ยอดซื้อรวม',
        value: formatUSD(totalBoughtUsd),
        subtext: formatTHB(totalBoughtThb),
      },
      {
        label: 'ยอดขายรวม',
        value: formatUSD(totalSoldUsd),
        subtext: formatTHB(totalSoldThb),
      },
      {
        label: 'กำไร/ขาดทุนรวม (Lot ซื้อ)',
        value: formatSignedTHB(totalLotPLThb),
        subtext: `USD: ${formatSignedUSD(totalLotPLUsd)}`,
        tone: getTone(totalLotPLThb),
      },
    ],
    sections: [
      {
        title: 'รายการซื้อขายหุ้นสหรัฐฯ',
        columns: [
          { label: 'วันที่' },
          { label: 'Ticker' },
          { label: 'ประเภท', align: 'center' },
          { label: 'ราคา/หุ้น', align: 'right' },
          { label: 'เงินลงทุน (USD)', align: 'right' },
          { label: 'จำนวนหุ้น', align: 'right' },
          { label: 'เรทวันซื้อ', align: 'right' },
          { label: 'เงินลงทุน (THB)', align: 'right' },
          { label: 'กำไร/ขาดทุน (USD)', align: 'right' },
          { label: 'กำไร/ขาดทุน (THB)', align: 'right' },
          { label: 'หมายเหตุ' },
        ],
        rows: enriched.map(({ tx, ticker, lot }) => [
          formatDateTH(tx?.date),
          { text: ticker, bold: true },
          tx?.type || TRANSACTION_TYPES.BUY,
          formatStockPrice(tx?.priceUsd || 0),
          formatUSD(tx?.amountUsd || 0),
          formatShares(tx?.shares || 0),
          formatNumber(tx?.fxRate || 0, 2),
          formatTHB(tx?.amountThb || 0),
          lot.isSell
            ? '-'
            : {
                text: `${formatSignedUSD(lot.plUsd)} (${formatPercent(lot.plUsdPercent, true)})`,
                tone: getTone(lot.plUsd),
              },
          lot.isSell
            ? '-'
            : {
                text: `${formatSignedTHB(lot.plThb)} (${formatPercent(lot.plThbPercent, true)})`,
                tone: getTone(lot.plThb),
              },
          tx?.note || '-',
        ]),
        emptyText: 'ไม่พบรายการซื้อขายหุ้นสหรัฐฯ ตามเงื่อนไขที่เลือก',
      },
    ],
  });
}

export function exportAnnualGrowthReport(
  format = 'csv',
  { growthData = null } = {},
) {
  const rows = Array.isArray(growthData?.rows) ? growthData.rows : [];
  const summary = growthData?.summary || {};
  const filename = `fundport-annual-growth-${getTodayIsoDate()}.csv`;

  if (format === 'csv') {
    const headers = [
      'ปี (ค.ศ.)',
      'กองทุนรวม (THB)',
      'หุ้นสหรัฐฯ (THB)',
      'สินทรัพย์อื่นๆ (THB)',
      'มูลค่ารวม (THB)',
      'เปลี่ยนแปลงจากปีก่อน (THB)',
      'โตขึ้นจากปีก่อน (%)',
      'หมายเหตุ',
    ];
    const csvRows = rows.map((r) => [
      String(r.year ?? ''),
      roundForCsv(r.fundsValueThb, 2),
      roundForCsv(r.usStocksValueThb, 2),
      roundForCsv(r.otherValueThb, 2),
      roundForCsv(r.totalValueThb, 2),
      roundForCsv(r.growthAmountThb, 2),
      roundForCsv(r.growthPercent, 2),
      r.note || '',
    ]);
    return downloadCsv(filename, headers, csvRows);
  }

  const yearRange =
    summary.firstYear && summary.latestYear
      ? summary.firstYear === summary.latestYear
        ? `${summary.firstYear}`
        : `${summary.firstYear} – ${summary.latestYear}`
      : '-';

  const cagrDisplay =
    summary.cagrPercent !== null && summary.cagrPercent !== undefined
      ? formatPercent(summary.cagrPercent, true)
      : '-';

  const yoyDisplay = summary.latestIsBaseYear
    ? 'ปีฐาน (100.00%)'
    : formatPercent(summary.latestGrowthPercent || 0, true);

  return openPrintReport({
    title: 'รายงานการเติบโตของสินทรัพย์รายปี',
    subtitle: 'สรุปมูลค่าพอร์ตรวมรายปี อัตราการเติบโตเทียบปีก่อนหน้า (YoY) และอัตราเติบโตเฉลี่ยต่อปี (CAGR)',
    metadata: [
      { label: 'ช่วงปีที่บันทึก', value: yearRange },
      { label: 'จำนวนปีที่บันทึก', value: `${summary.yearCount || 0} ปี` },
    ],
    kpis: [
      {
        label: 'มูลค่าพอร์ตปีล่าสุด',
        value: formatTHB(summary.latestValueThb || 0),
        subtext: summary.latestYear ? `ปี ${summary.latestYear}` : '-',
      },
      {
        label: 'เติบโตจากปีก่อน (YoY)',
        value: yoyDisplay,
        subtext: summary.latestIsBaseYear
          ? 'ปีเริ่มต้นการบันทึก'
          : formatSignedTHB(summary.latestGrowthAmountThb || 0),
        tone: summary.latestIsBaseYear
          ? 'neutral'
          : getTone(summary.latestGrowthPercent),
      },
      {
        label: 'อัตราเติบโตเฉลี่ยต่อปี (CAGR)',
        value: cagrDisplay,
        subtext:
          summary.yearCount > 1
            ? `สะสม ${formatSignedTHB(summary.totalGrowthAmountThb || 0)} (${formatPercent(summary.totalGrowthPercent || 0, true)})`
            : 'ต้องมีข้อมูลอย่างน้อย 2 ปี',
        tone:
          summary.cagrPercent !== null && summary.cagrPercent !== undefined
            ? getTone(summary.cagrPercent)
            : 'neutral',
      },
      {
        label: 'จำนวนปีที่บันทึก',
        value: `${summary.yearCount || 0} ปี`,
        subtext: yearRange,
      },
    ],
    sections: [
      {
        title: 'ตารางการเติบโตของสินทรัพย์รายปี',
        columns: [
          { label: 'ปี (ค.ศ.)', align: 'center' },
          { label: 'กองทุนรวม (THB)', align: 'right' },
          { label: 'หุ้นสหรัฐฯ (THB)', align: 'right' },
          { label: 'อื่นๆ (THB)', align: 'right' },
          { label: 'มูลค่ารวม (THB)', align: 'right' },
          { label: 'เปลี่ยนแปลงจากปีก่อน', align: 'right' },
          { label: 'โตขึ้นจากปีก่อน (%)', align: 'right' },
          { label: 'หมายเหตุ' },
        ],
        rows: rows.map((r) => [
          { text: String(r.year ?? ''), bold: true, align: 'center' },
          formatTHB(r.fundsValueThb || 0),
          formatTHB(r.usStocksValueThb || 0),
          formatTHB(r.otherValueThb || 0),
          { text: formatTHB(r.totalValueThb || 0), bold: true },
          r.isBaseYear
            ? '-'
            : {
                text: formatSignedTHB(r.growthAmountThb || 0),
                tone: getTone(r.growthAmountThb),
              },
          r.isBaseYear
            ? 'ปีฐาน (100.00%)'
            : {
                text: formatPercent(r.growthPercent || 0, true),
                tone: getTone(r.growthPercent),
              },
          r.note || '-',
        ]),
        emptyText: 'ยังไม่มีข้อมูลการเติบโตของสินทรัพย์รายปี',
      },
    ],
  });
}
