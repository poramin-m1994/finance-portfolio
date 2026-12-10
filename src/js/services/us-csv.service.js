import { normalizeTicker } from '../dto/us-stock.dto.js';
import {
  createUsTransactionDTO,
  validateUsTransactionInput,
  normalizeFundingSource,
} from '../dto/us-transaction.dto.js';

export const US_CSV_HEADERS = [
  'date',
  'ticker',
  'type',
  'priceUsd',
  'amountUsd',
  'shares',
  'fxRate',
  'amountThb',
  'fundingSource',
  'note',
];

const HEADER_ALIASES = {
  date: ['date', 'dca', 'วันที่', 'วันที่ซื้อ', 'วันที่ทำรายการ'],
  ticker: ['ticker', 'symbol', 'stock', 'หุ้น', 'ชื่อย่อ', 'ชื่อหุ้น'],
  type: ['type', 'side', 'ประเภท', 'ประเภทรายการ'],
  priceUsd: [
    'priceusd',
    'price_usd',
    'price',
    'ราคาซื้อ/หน่วย usd',
    'ราคาซื้อ/หน่วย',
    'ราคาต่อหุ้น usd',
    'ราคาต่อหุ้น',
    'ราคา usd',
  ],
  amountUsd: [
    'amountusd',
    'amount_usd',
    'usd',
    'เงินลงทุน usd',
    'จำนวนเงิน usd',
    'ยอดซื้อ usd',
  ],
  shares: [
    'shares',
    'units',
    'qty',
    'quantity',
    'จำนวนหน่วยลงทุนที่ได้',
    'จำนวนหุ้นที่ได้',
    'จำนวนหุ้น',
  ],
  fxRate: [
    'fxrate',
    'fx_rate',
    'fx',
    'rate',
    'ราคา usd/thb',
    'เรท usd/thb',
    'usd/thb',
    'อัตราแลกเปลี่ยน usd/thb',
  ],
  amountThb: [
    'amountthb',
    'amount_thb',
    'thb',
    'อัตราแลกเปลี่ยน thb',
    'เงินลงทุน thb',
    'เงินลงทุนบาท',
    'จำนวนเงินบาท',
    'จำนวนเงิน thb',
  ],
  fundingSource: [
    'fundingsource',
    'funding_source',
    'source',
    'ประเภทเงิน',
    'แหล่งเงิน',
  ],
  note: ['note', 'remark', 'notes', 'หมายเหตุ'],
};

function normalizeHeader(h) {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function cleanNumericCell(val) {
  return String(val ?? '')
    .replace(/[$฿,\s]/g, '')
    .trim();
}

function normalizeDateCell(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // YYYY/MM/DD
  const ymdSlash = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (ymdSlash) {
    const [, y, m, d] = ymdSlash;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // DD/MM/YYYY (also handle Buddhist Era year >= 2500)
  const dmySlash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmySlash) {
    const [, d, m, yStr] = dmySlash;
    let y = Number(yStr);
    if (y >= 2400) y -= 543;
    return `${String(y).padStart(4, '0')}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  return s;
}

export function generateUsCsvTemplate() {
  const bom = '\uFEFF';
  const rows = [
    US_CSV_HEADERS.join(','),
    '2025-01-15,VOO,BUY,545.20,300,,34.25,,เงินต้น,DCA รายเดือน',
    '2025-02-20,AAPL,BUY,235.50,150,0.6369427,33.80,5070,เงินปันผลลงทุนต่อ,นำปันผลมาลงทุนต่อ',
  ];
  return bom + rows.join('\r\n') + '\r\n';
}

export function downloadUsCsvTemplate(
  filename = 'fundport-us-transactions-template.csv',
) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const content = generateUsCsvTemplate();
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function parseCsvLines(text) {
  const clean = String(text ?? '').replace(/^\uFEFF/, '');
  const records = [];
  let currentRow = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  return records.filter((row) =>
    row.some((cell) => String(cell ?? '').trim() !== ''),
  );
}

export function parseUsTransactionsCsv(csvText, existingStocks = []) {
  const records = parseCsvLines(csvText);
  if (records.length === 0) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      newTickers: [],
    };
  }

  const stockByTicker = new Map();
  for (const s of existingStocks) {
    if (s?.ticker) {
      stockByTicker.set(normalizeTicker(s.ticker), s);
    }
  }

  const headerRow = records[0].map(normalizeHeader);
  const headerIndexMap = {};

  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    const aliasSet = new Set(aliases.map(normalizeHeader));
    const idx = headerRow.findIndex((h) => aliasSet.has(h));
    if (idx !== -1) {
      headerIndexMap[key] = idx;
    }
  }

  const hasHeader =
    headerIndexMap.date !== undefined ||
    headerIndexMap.ticker !== undefined ||
    headerIndexMap.priceUsd !== undefined ||
    headerIndexMap.amountUsd !== undefined;
  const startIndex = hasHeader ? 1 : 0;

  const getCell = (record, key, fallbackIndex) => {
    const idx = hasHeader ? headerIndexMap[key] : fallbackIndex;
    if (idx === undefined || idx < 0 || idx >= record.length) return '';
    return String(record[idx] ?? '').trim();
  };

  const rows = [];
  const newTickerSet = new Set();
  let validCount = 0;
  let errorCount = 0;

  for (let i = startIndex; i < records.length; i += 1) {
    const record = records[i];
    const rowNumber = i + 1;

    const rawDate = normalizeDateCell(getCell(record, 'date', 0));
    const rawTicker = normalizeTicker(getCell(record, 'ticker', 1));
    const rawType = (getCell(record, 'type', 2) || 'BUY').toUpperCase();
    const rawPriceUsd = cleanNumericCell(getCell(record, 'priceUsd', 3));
    const rawAmountUsd = cleanNumericCell(getCell(record, 'amountUsd', 4));
    const rawShares = cleanNumericCell(getCell(record, 'shares', 5));
    const rawFxRate = cleanNumericCell(getCell(record, 'fxRate', 6));
    const rawAmountThb = cleanNumericCell(getCell(record, 'amountThb', 7));
    const rawFundingSource = getCell(record, 'fundingSource', 8);
    const rawNote = getCell(record, 'note', 9);

    const matchedStock = rawTicker ? stockByTicker.get(rawTicker) : null;
    const normalizedFunding = normalizeFundingSource(rawFundingSource);

    const candidate = {
      date: rawDate,
      stockId: matchedStock?.id || '',
      ticker: rawTicker,
      type: rawType,
      priceUsd: rawPriceUsd,
      amountUsd: rawAmountUsd,
      shares: rawShares,
      fxRate: rawFxRate,
      amountThb: rawAmountThb,
      fundingSource: rawFundingSource,
      note: rawNote,
    };

    const { valid, errors } = validateUsTransactionInput(candidate);
    const dto = valid
      ? createUsTransactionDTO({
          ...candidate,
          fundingSource: normalizedFunding,
        })
      : null;

    const isNewStock = Boolean(rawTicker && !matchedStock);
    if (valid) {
      validCount += 1;
      if (isNewStock) {
        newTickerSet.add(rawTicker);
      }
    } else {
      errorCount += 1;
    }

    rows.push({
      rowNumber,
      raw: candidate,
      data: dto,
      valid,
      errors,
      isNewStock,
    });
  }

  return {
    rows,
    validCount,
    errorCount,
    newTickers: [...newTickerSet],
  };
}
