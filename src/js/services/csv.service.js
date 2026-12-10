import { normalizeTicker } from '../dto/fund.dto.js';
import {
  createTransactionDTO,
  validateTransactionInput,
  normalizeFundingSource,
} from '../dto/transaction.dto.js';

export const CSV_HEADERS = [
  'date',
  'ticker',
  'type',
  'navPrice',
  'amount',
  'units',
  'fundingSource',
  'note',
];

export function generateCsvTemplate() {
  const bom = '\uFEFF';
  const rows = [
    CSV_HEADERS.join(','),
    '2025-01-15,SCBNDQ(SSF),BUY,14.5234,10000,,เงินต้น,DCA รายเดือน',
    '2025-02-20,SCBSEMI(A),BUY,12.1050,2500,206.5262,เงินปันผลลงทุนต่อ,นำปันผลมาลงทุนต่อ',
  ];
  return bom + rows.join('\r\n') + '\r\n';
}

export function downloadCsvTemplate(
  filename = 'fundport-transactions-template.csv',
) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const content = generateCsvTemplate();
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

export function parseTransactionsCsv(csvText, existingFunds = []) {
  const records = parseCsvLines(csvText);
  if (records.length === 0) {
    return {
      rows: [],
      validCount: 0,
      errorCount: 0,
      newTickers: [],
    };
  }

  const fundByTicker = new Map();
  for (const f of existingFunds) {
    if (f?.ticker) {
      fundByTicker.set(normalizeTicker(f.ticker), f);
    }
  }

  const headerRow = records[0].map((h) => String(h ?? '').trim().toLowerCase());
  const headerIndexMap = {};
  for (const key of CSV_HEADERS) {
    const idx = headerRow.indexOf(key.toLowerCase());
    if (idx !== -1) {
      headerIndexMap[key] = idx;
    }
  }

  const hasHeader =
    headerIndexMap.date !== undefined || headerIndexMap.ticker !== undefined;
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

    const rawDate = getCell(record, 'date', 0);
    const rawTicker = normalizeTicker(getCell(record, 'ticker', 1));
    const rawType = (getCell(record, 'type', 2) || 'BUY').toUpperCase();
    const rawNavPrice = getCell(record, 'navPrice', 3).replace(/,/g, '');
    const rawAmount = getCell(record, 'amount', 4).replace(/,/g, '');
    const rawUnits = getCell(record, 'units', 5).replace(/,/g, '');
    const rawFundingSource = getCell(record, 'fundingSource', 6);
    const rawNote = getCell(record, 'note', 7);

    const matchedFund = rawTicker ? fundByTicker.get(rawTicker) : null;
    const navNum = Number(rawNavPrice);
    const amountNum = Number(rawAmount);
    const unitsVal =
      rawUnits !== ''
        ? Number(rawUnits)
        : Number.isFinite(navNum) && navNum > 0 && Number.isFinite(amountNum) && amountNum > 0
          ? Number((amountNum / navNum).toFixed(6))
          : '';

    const normalizedFunding = normalizeFundingSource(rawFundingSource);

    const candidate = {
      date: rawDate,
      fundId: matchedFund?.id || '',
      ticker: rawTicker,
      type: rawType,
      navPrice: rawNavPrice,
      amount: rawAmount,
      units: unitsVal,
      fundingSource: rawFundingSource,
      note: rawNote,
    };

    const { valid, errors } = validateTransactionInput(candidate);
    const dto = valid
      ? createTransactionDTO({
          ...candidate,
          fundingSource: normalizedFunding,
        })
      : null;

    const isNewFund = Boolean(rawTicker && !matchedFund);
    if (valid) {
      validCount += 1;
      if (isNewFund) {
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
      isNewFund,
    });
  }

  return {
    rows,
    validCount,
    errorCount,
    newTickers: [...newTickerSet],
  };
}
