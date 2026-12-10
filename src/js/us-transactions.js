import { requireAuth } from './auth.js';
import {
  US_ASSET_SUBTYPES,
  US_ASSET_SUBTYPE_LABELS,
  US_PRICE_SOURCES,
} from './dto/us-stock.dto.js';
import {
  FUNDING_SOURCE_LABELS,
  validateUsTransactionInput,
} from './dto/us-transaction.dto.js';
import { getAllUsStocks, createUsStock } from './services/us-stocks.service.js';
import {
  getAllUsTransactions,
  createUsTransaction,
  updateUsTransaction,
  deleteUsTransaction,
  batchCreateUsTransactions,
} from './services/us-transactions.service.js';
import { getUsdThbRate } from './services/fx.service.js';
import {
  calculateUsLotPL,
  calculateUsPortfolio,
} from './services/us-portfolio.calc.js';
import {
  downloadUsCsvTemplate,
  parseUsTransactionsCsv,
} from './services/us-csv.service.js';
import { exportUsTransactionsReport } from './services/report.service.js';
import {
  formatTHB,
  formatUSD,
  formatStockPrice,
  formatShares,
  formatFxRate,
  formatPercent,
  formatDateTH,
  showToast,
  escapeHtml,
} from './utils/format.js';

const state = {
  stocks: [],
  transactions: [],
  fxRate: 34.0,
  portfolio: null,
  parsedCsv: null,
  hasAppliedUrlFilter: false,
  isSaving: false,
  isImporting: false,
};

const els = {
  authLoading: document.getElementById('auth-loading'),
  headerFxRate: document.getElementById('headerFxRate'),
  openAddTxBtn: document.getElementById('openAddTxBtn'),
  downloadCsvTemplateBtn: document.getElementById('downloadCsvTemplateBtn'),
  openImportCsvBtn: document.getElementById('openImportCsvBtn'),
  exportUsTxCsvBtn: document.getElementById('exportUsTxCsvBtn'),
  exportUsTxPdfBtn: document.getElementById('exportUsTxPdfBtn'),

  filterStock: document.getElementById('filterStock'),
  filterType: document.getElementById('filterType'),
  filterFundingSource: document.getElementById('filterFundingSource'),
  filterDateFrom: document.getElementById('filterDateFrom'),
  filterDateTo: document.getElementById('filterDateTo'),
  txCountLabel: document.getElementById('txCountLabel'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),

  stockSummaryPanel: document.getElementById('stockSummaryPanel'),
  summaryStockTicker: document.getElementById('summaryStockTicker'),
  summaryStockSubtype: document.getElementById('summaryStockSubtype'),
  summaryStockName: document.getElementById('summaryStockName'),
  summaryPlatform: document.getElementById('summaryPlatform'),
  summaryCurrentPrice: document.getElementById('summaryCurrentPrice'),
  summaryTotalShares: document.getElementById('summaryTotalShares'),
  summaryAvgCost: document.getElementById('summaryAvgCost'),
  summaryInvestedUsd: document.getElementById('summaryInvestedUsd'),
  summaryInvestedThb: document.getElementById('summaryInvestedThb'),
  summaryValueUsd: document.getElementById('summaryValueUsd'),
  summaryValueThb: document.getElementById('summaryValueThb'),
  summaryPLUsd: document.getElementById('summaryPLUsd'),
  summaryPLUsdPct: document.getElementById('summaryPLUsdPct'),
  summaryPLThb: document.getElementById('summaryPLThb'),
  summaryPLThbPct: document.getElementById('summaryPLThbPct'),
  summaryPrincipalUsd: document.getElementById('summaryPrincipalUsd'),
  summaryDividendUsd: document.getElementById('summaryDividendUsd'),

  txTableBody: document.getElementById('txTableBody'),

  txModal: document.getElementById('txModal'),
  txModalTitle: document.getElementById('txModalTitle'),
  closeTxModalBtn: document.getElementById('closeTxModalBtn'),
  cancelTxModalBtn: document.getElementById('cancelTxModalBtn'),
  txForm: document.getElementById('txForm'),
  txId: document.getElementById('txId'),
  txFormError: document.getElementById('txFormError'),
  txStockId: document.getElementById('txStockId'),
  txNoStocksHint: document.getElementById('txNoStocksHint'),
  txType: document.getElementById('txType'),
  txDate: document.getElementById('txDate'),
  txPriceUsd: document.getElementById('txPriceUsd'),
  txAmountUsd: document.getElementById('txAmountUsd'),
  txShares: document.getElementById('txShares'),
  txFxRate: document.getElementById('txFxRate'),
  txAmountThb: document.getElementById('txAmountThb'),
  txFundingSource: document.getElementById('txFundingSource'),
  txNote: document.getElementById('txNote'),
  saveTxBtn: document.getElementById('saveTxBtn'),

  importCsvModal: document.getElementById('importCsvModal'),
  closeImportCsvModalBtn: document.getElementById('closeImportCsvModalBtn'),
  cancelImportCsvBtn: document.getElementById('cancelImportCsvBtn'),
  modalDownloadCsvTemplateBtn: document.getElementById('modalDownloadCsvTemplateBtn'),
  csvFileInput: document.getElementById('csvFileInput'),
  autoCreateStocksCheckbox: document.getElementById('autoCreateStocksCheckbox'),
  csvPreviewSection: document.getElementById('csvPreviewSection'),
  csvPreviewSummary: document.getElementById('csvPreviewSummary'),
  csvNewTickersNotice: document.getElementById('csvNewTickersNotice'),
  csvPreviewBody: document.getElementById('csvPreviewBody'),
  confirmImportBtn: document.getElementById('confirmImportBtn'),
};

function normalizeKey(str) {
  return String(str ?? '')
    .trim()
    .toUpperCase();
}

function getTodayIsoDate() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hideAuthLoading() {
  els.authLoading?.classList.add('hidden');
}

function openModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
}

function closeModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add('hidden');
  const anyOpen =
    (els.txModal && !els.txModal.classList.contains('hidden')) ||
    (els.importCsvModal && !els.importCsvModal.classList.contains('hidden'));
  if (!anyOpen) {
    document.body.classList.remove('overflow-hidden');
  }
}

function getStockById(stockId) {
  if (!stockId) return null;
  return state.stocks.find((s) => s.id === stockId) || null;
}

function getStockByTicker(ticker) {
  const key = normalizeKey(ticker);
  if (!key) return null;
  return state.stocks.find((s) => normalizeKey(s.ticker) === key) || null;
}

function resolveStockForTx(tx) {
  return getStockById(tx.stockId) || getStockByTicker(tx.ticker) || null;
}

function formatSignedUSD(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return formatUSD(0);
  return n > 0 ? `+${formatUSD(n)}` : formatUSD(n);
}

function formatSignedTHB(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return formatTHB(0);
  return n > 0 ? `+${formatTHB(n)}` : formatTHB(n);
}

async function loadData() {
  const [stocks, transactions, fxInfo] = await Promise.all([
    getAllUsStocks(),
    getAllUsTransactions(),
    getUsdThbRate().catch(() => ({ rate: 34.0 })),
  ]);

  state.stocks = Array.isArray(stocks) ? stocks : [];
  state.transactions = Array.isArray(transactions) ? transactions : [];
  const parsedRate = Number(fxInfo?.rate);
  state.fxRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 34.0;
  state.portfolio = calculateUsPortfolio(
    state.stocks,
    state.transactions,
    state.fxRate,
  );

  if (els.headerFxRate) {
    els.headerFxRate.textContent = `฿${formatFxRate(state.fxRate)}`;
  }
}

function populateStockSelects() {
  const sortedStocks = [...state.stocks].sort((a, b) =>
    normalizeKey(a.ticker).localeCompare(normalizeKey(b.ticker)),
  );

  const prevFilterVal = els.filterStock.value;
  els.filterStock.innerHTML =
    '<option value="">ทุกหุ้น / ETF</option>' +
    sortedStocks
      .map((s) => {
        const label = s.name ? `${s.ticker} — ${s.name}` : s.ticker;
        return `<option value="${escapeHtml(s.id)}">${escapeHtml(label)}</option>`;
      })
      .join('');

  if (prevFilterVal && sortedStocks.some((s) => s.id === prevFilterVal)) {
    els.filterStock.value = prevFilterVal;
  }

  const prevTxStockVal = els.txStockId.value;
  els.txStockId.innerHTML =
    '<option value="">-- เลือกหุ้นสหรัฐฯ / ETF --</option>' +
    sortedStocks
      .map((s) => {
        const label = s.name ? `${s.ticker} — ${s.name}` : s.ticker;
        return `<option value="${escapeHtml(s.id)}">${escapeHtml(label)}</option>`;
      })
      .join('');

  if (prevTxStockVal && sortedStocks.some((s) => s.id === prevTxStockVal)) {
    els.txStockId.value = prevTxStockVal;
  }

  if (els.txNoStocksHint) {
    els.txNoStocksHint.classList.toggle('hidden', sortedStocks.length > 0);
  }
}

function applyInitialUrlFilter() {
  if (state.hasAppliedUrlFilter) return;
  state.hasAppliedUrlFilter = true;

  const params = new URLSearchParams(window.location.search);
  const tickerParam = params.get('ticker');
  const stockIdParam = params.get('stockId');

  let matched = null;
  if (stockIdParam) {
    matched = getStockById(stockIdParam);
  }
  if (!matched && tickerParam) {
    matched = getStockByTicker(tickerParam) || getStockById(tickerParam);
  }

  if (matched) {
    els.filterStock.value = matched.id;
  }
}

function getFilteredTransactions() {
  const selectedStockId = els.filterStock.value;
  const selectedType = els.filterType.value;
  const selectedSource = els.filterFundingSource.value;
  const dateFrom = els.filterDateFrom.value;
  const dateTo = els.filterDateTo.value;

  const selectedStock = selectedStockId ? getStockById(selectedStockId) : null;
  const selectedTicker = selectedStock ? normalizeKey(selectedStock.ticker) : '';

  return state.transactions
    .filter((tx) => {
      if (selectedStockId) {
        const matchesId = tx.stockId && tx.stockId === selectedStockId;
        const matchesTicker =
          selectedTicker && normalizeKey(tx.ticker) === selectedTicker;
        if (!matchesId && !matchesTicker) return false;
      }
      if (selectedType && tx.type !== selectedType) return false;
      if (selectedSource && tx.fundingSource !== selectedSource) return false;
      if (dateFrom && String(tx.date || '') < dateFrom) return false;
      if (dateTo && String(tx.date || '') > dateTo) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

function renderStockSummary() {
  const selectedStockId = els.filterStock.value;
  if (!selectedStockId) {
    els.stockSummaryPanel.classList.add('hidden');
    return;
  }

  const stock = getStockById(selectedStockId);
  if (!stock) {
    els.stockSummaryPanel.classList.add('hidden');
    return;
  }

  const holdings = state.portfolio?.holdings || [];
  const holding =
    holdings.find(
      (h) =>
        h.stockId === stock.id ||
        normalizeKey(h.ticker) === normalizeKey(stock.ticker),
    ) || null;

  const currentPrice = Number(holding?.currentPriceUsd ?? stock.currentPriceUsd ?? 0);
  const shares = Number(holding?.shares ?? 0);
  const avgCostUsd = Number(holding?.avgCostUsd ?? 0);
  const investedUsd = Number(holding?.totalInvestedUsd ?? 0);
  const investedThb = Number(holding?.totalInvestedThb ?? 0);
  const valueUsd = Number(holding?.marketValueUsd ?? shares * currentPrice);
  const valueThb = Number(holding?.marketValueThb ?? valueUsd * state.fxRate);
  const plUsd = Number(holding?.netPLUsd ?? valueUsd - investedUsd);
  const plUsdPct = Number(holding?.netPLUsdPercent ?? 0);
  const plThb = Number(holding?.netPLThb ?? valueThb - investedThb);
  const plThbPct = Number(holding?.netPLThbPercent ?? 0);
  const principalUsd = Number(holding?.principalUsd ?? 0);
  const dividendUsd = Number(holding?.dividendReinvestedUsd ?? 0);

  const isEtf = stock.assetSubtype === US_ASSET_SUBTYPES.ETF;
  const subtypeLabel =
    US_ASSET_SUBTYPE_LABELS[stock.assetSubtype] || stock.assetSubtype || 'หุ้นรายตัว';

  els.summaryStockTicker.textContent = stock.ticker || '-';
  els.summaryStockSubtype.textContent = subtypeLabel;
  els.summaryStockSubtype.className = isEtf
    ? 'badge bg-warning-lighter text-warning-dark text-xs font-semibold'
    : 'badge bg-primary-lighter text-primary text-xs font-semibold';
  els.summaryStockName.textContent = stock.name || '';
  els.summaryPlatform.textContent = stock.platform || 'ไม่ระบุ';

  els.summaryCurrentPrice.textContent =
    currentPrice > 0 ? formatStockPrice(currentPrice) : '-';
  els.summaryTotalShares.textContent = formatShares(shares);
  els.summaryAvgCost.textContent = avgCostUsd > 0 ? formatStockPrice(avgCostUsd) : '-';
  els.summaryInvestedUsd.textContent = formatUSD(investedUsd);
  els.summaryInvestedThb.textContent = formatTHB(investedThb);
  els.summaryValueUsd.textContent = formatUSD(valueUsd);
  els.summaryValueThb.textContent = formatTHB(valueThb);

  const plUsdColor =
    plUsd > 0 ? 'text-primary' : plUsd < 0 ? 'text-danger' : 'text-default';
  els.summaryPLUsd.className = `mb-0 text-lg font-bold tabular-nums ${plUsdColor}`;
  els.summaryPLUsd.textContent = formatSignedUSD(plUsd);
  els.summaryPLUsdPct.className = `text-xs font-semibold tabular-nums ${plUsdColor}`;
  els.summaryPLUsdPct.textContent = `(${formatPercent(plUsdPct, true)})`;

  const plThbColor =
    plThb > 0 ? 'text-primary' : plThb < 0 ? 'text-danger' : 'text-default';
  els.summaryPLThb.className = `mb-0 text-lg font-bold tabular-nums ${plThbColor}`;
  els.summaryPLThb.textContent = formatSignedTHB(plThb);
  els.summaryPLThbPct.className = `text-xs font-semibold tabular-nums ${plThbColor}`;
  els.summaryPLThbPct.textContent = `(${formatPercent(plThbPct, true)})`;

  els.summaryPrincipalUsd.textContent = `เงินต้น: ${formatUSD(principalUsd)}`;
  els.summaryDividendUsd.textContent = `ปันผลลงทุนต่อ: ${formatUSD(dividendUsd)}`;

  els.stockSummaryPanel.classList.remove('hidden');
}

function renderTransactionsTable() {
  const filtered = getFilteredTransactions();
  const hasFilter = Boolean(
    els.filterStock.value ||
      els.filterType.value ||
      els.filterFundingSource.value ||
      els.filterDateFrom.value ||
      els.filterDateTo.value,
  );

  els.resetFiltersBtn.classList.toggle('hidden', !hasFilter);
  els.txCountLabel.textContent = hasFilter
    ? `แสดง ${filtered.length} จากทั้งหมด ${state.transactions.length} รายการ`
    : `ทั้งหมด ${state.transactions.length} รายการ`;

  if (state.transactions.length === 0) {
    els.txTableBody.innerHTML = `
      <tr>
        <td colspan="12" class="py-12 text-center">
          <p class="mb-1 text-base font-medium text-muted">ยังไม่มีรายการซื้อ / ขายหุ้นสหรัฐฯ</p>
          <p class="mb-0 text-sm text-subtle">กดปุ่ม "+ เพิ่มรายการ" หรือ "นำเข้าข้อมูล CSV" เพื่อเริ่มต้นบันทึกพอร์ตหุ้นสหรัฐฯ ของคุณ</p>
        </td>
      </tr>
    `;
    return;
  }

  if (filtered.length === 0) {
    els.txTableBody.innerHTML = `
      <tr>
        <td colspan="12" class="py-12 text-center text-subtle">
          ไม่พบรายการที่ตรงกับเงื่อนไขการกรอง
        </td>
      </tr>
    `;
    return;
  }

  els.txTableBody.innerHTML = filtered
    .map((tx) => {
      const stock = resolveStockForTx(tx);
      const ticker = tx.ticker || stock?.ticker || '-';
      const platform = stock?.platform || '';
      const currentPriceUsd = Number(stock?.currentPriceUsd ?? 0);

      const isBuy = tx.type !== 'SELL';
      const typeBadge = isBuy
        ? '<span class="badge bg-primary-lighter text-primary font-semibold">BUY</span>'
        : '<span class="badge bg-danger-lighter text-danger font-semibold">SELL</span>';

      const sourceLabel =
        FUNDING_SOURCE_LABELS[tx.fundingSource] || tx.fundingSource || 'เงินต้น';
      const sourceBadge =
        tx.fundingSource === 'DIVIDEND_REINVEST'
          ? `<span class="badge bg-info-lighter text-info font-medium">${escapeHtml(sourceLabel)}</span>`
          : `<span class="badge bg-muted text-muted font-medium">${escapeHtml(sourceLabel)}</span>`;

      let currentValHtml = '<span class="text-subtle">-</span>';
      let plHtml = '<span class="text-subtle">-</span>';

      if (isBuy && currentPriceUsd > 0) {
        const lot = calculateUsLotPL(tx, currentPriceUsd, state.fxRate);
        if (lot && !lot.isSell) {
          currentValHtml = `
            <div class="font-medium text-default tabular-nums">${escapeHtml(formatUSD(lot.currentValueUsd))}</div>
            <div class="text-xs text-subtle tabular-nums">${escapeHtml(formatTHB(lot.currentValueThb))}</div>
          `;

          const usdColor =
            lot.plUsd > 0 ? 'text-primary' : lot.plUsd < 0 ? 'text-danger' : 'text-muted';
          const thbColor =
            lot.plThb > 0 ? 'text-primary' : lot.plThb < 0 ? 'text-danger' : 'text-muted';

          plHtml = `
            <div class="font-semibold tabular-nums ${usdColor}">
              ${escapeHtml(formatSignedUSD(lot.plUsd))}
              <span class="text-[11px] font-medium">(${escapeHtml(formatPercent(lot.plUsdPercent, true))})</span>
            </div>
            <div class="text-xs tabular-nums ${thbColor}">
              ${escapeHtml(formatSignedTHB(lot.plThb))}
              <span>(${escapeHtml(formatPercent(lot.plThbPercent, true))})</span>
            </div>
          `;
        }
      }

      return `
        <tr>
          <td class="whitespace-nowrap text-muted">${escapeHtml(formatDateTH(tx.date))}</td>
          <td>
            <div class="font-semibold text-default">${escapeHtml(ticker)}</div>
            ${platform ? `<div class="text-xs text-subtle">${escapeHtml(platform)}</div>` : ''}
          </td>
          <td>${typeBadge}</td>
          <td class="text-right tabular-nums">${escapeHtml(formatStockPrice(tx.priceUsd))}</td>
          <td class="text-right tabular-nums">
            <div class="font-medium text-default">${escapeHtml(formatUSD(tx.amountUsd))}</div>
            <div class="text-xs text-subtle">${escapeHtml(formatTHB(tx.amountThb))}</div>
          </td>
          <td class="text-right tabular-nums">${escapeHtml(formatShares(tx.shares))}</td>
          <td class="text-right tabular-nums text-muted">${escapeHtml(formatFxRate(tx.fxRate))}</td>
          <td class="text-right">${currentValHtml}</td>
          <td class="text-right">${plHtml}</td>
          <td class="whitespace-nowrap">${sourceBadge}</td>
          <td class="max-w-[180px] truncate text-subtle" title="${escapeHtml(tx.note || '')}">
            ${escapeHtml(tx.note || '-')}
          </td>
          <td class="whitespace-nowrap text-right">
            <div class="inline-flex items-center gap-1.5">
              <button
                type="button"
                class="btn btn-sm btn-subtle-info px-2.5 py-1 text-xs"
                data-action="edit"
                data-id="${escapeHtml(tx.id)}"
              >แก้ไข</button>
              <button
                type="button"
                class="btn btn-sm btn-subtle-danger px-2.5 py-1 text-xs"
                data-action="delete"
                data-id="${escapeHtml(tx.id)}"
              >ลบ</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderAll() {
  populateStockSelects();
  renderStockSummary();
  renderTransactionsTable();
}

/* ---------- Add / Edit Transaction Modal & Two-way Auto-Calc ---------- */

function showTxFormError(messages) {
  const list = Array.isArray(messages) ? messages : [messages];
  if (list.length === 0) {
    els.txFormError.classList.add('hidden');
    els.txFormError.innerHTML = '';
    return;
  }
  els.txFormError.innerHTML = list
    .map((msg) => `<div>• ${escapeHtml(msg)}</div>`)
    .join('');
  els.txFormError.classList.remove('hidden');
}

function recalcSharesFromAmountUsd() {
  const amountUsd = Number(els.txAmountUsd.value);
  const priceUsd = Number(els.txPriceUsd.value);
  if (
    Number.isFinite(amountUsd) &&
    amountUsd > 0 &&
    Number.isFinite(priceUsd) &&
    priceUsd > 0
  ) {
    els.txShares.value = Number((amountUsd / priceUsd).toFixed(7)).toString();
  }
}

function recalcAmountUsdFromShares() {
  const shares = Number(els.txShares.value);
  const priceUsd = Number(els.txPriceUsd.value);
  if (
    Number.isFinite(shares) &&
    shares > 0 &&
    Number.isFinite(priceUsd) &&
    priceUsd > 0
  ) {
    els.txAmountUsd.value = (shares * priceUsd).toFixed(2);
    recalcAmountThbFromUsd();
  }
}

function recalcAmountThbFromUsd() {
  const amountUsd = Number(els.txAmountUsd.value);
  const fxRate = Number(els.txFxRate.value);
  if (
    Number.isFinite(amountUsd) &&
    amountUsd > 0 &&
    Number.isFinite(fxRate) &&
    fxRate > 0
  ) {
    els.txAmountThb.value = (amountUsd * fxRate).toFixed(2);
  }
}

function recalcAmountUsdFromThb() {
  const amountThb = Number(els.txAmountThb.value);
  const fxRate = Number(els.txFxRate.value);
  if (
    Number.isFinite(amountThb) &&
    amountThb > 0 &&
    Number.isFinite(fxRate) &&
    fxRate > 0
  ) {
    els.txAmountUsd.value = (amountThb / fxRate).toFixed(2);
    recalcSharesFromAmountUsd();
  }
}

function openAddTxModal() {
  els.txForm.reset();
  els.txId.value = '';
  els.txType.value = 'BUY';
  els.txDate.value = getTodayIsoDate();
  els.txFxRate.value = state.fxRate ? Number(state.fxRate).toFixed(4) : '34.0000';
  els.txFundingSource.value = 'PRINCIPAL';
  els.txModalTitle.textContent = 'เพิ่มรายการซื้อ / ขายหุ้นสหรัฐฯ';
  els.saveTxBtn.textContent = 'บันทึกรายการ';
  showTxFormError([]);

  if (els.filterStock.value) {
    els.txStockId.value = els.filterStock.value;
    const stock = getStockById(els.filterStock.value);
    if (stock && Number(stock.currentPriceUsd) > 0) {
      els.txPriceUsd.value = Number(stock.currentPriceUsd).toFixed(4);
    }
  }

  openModal(els.txModal);
}

function openEditTxModal(txId) {
  const tx = state.transactions.find((item) => item.id === txId);
  if (!tx) {
    showToast('ไม่พบรายการที่ต้องการแก้ไข', 'error');
    return;
  }

  els.txForm.reset();
  showTxFormError([]);

  const matchedStock = resolveStockForTx(tx);
  els.txId.value = tx.id;
  els.txStockId.value = matchedStock?.id || tx.stockId || '';
  els.txType.value = tx.type || 'BUY';
  els.txDate.value = tx.date || getTodayIsoDate();
  els.txPriceUsd.value = tx.priceUsd ? Number(tx.priceUsd).toFixed(4) : '';
  els.txAmountUsd.value = tx.amountUsd ? Number(tx.amountUsd).toFixed(2) : '';
  els.txShares.value = tx.shares ? Number(tx.shares).toFixed(7).replace(/\.?0+$/, '') : '';
  els.txFxRate.value = tx.fxRate ? Number(tx.fxRate).toFixed(4) : '';
  els.txAmountThb.value = tx.amountThb ? Number(tx.amountThb).toFixed(2) : '';
  els.txFundingSource.value = tx.fundingSource || 'PRINCIPAL';
  els.txNote.value = tx.note || '';

  els.txModalTitle.textContent = 'แก้ไขรายการซื้อ / ขายหุ้นสหรัฐฯ';
  els.saveTxBtn.textContent = 'บันทึกการแก้ไข';
  openModal(els.txModal);
}

async function handleTxFormSubmit(e) {
  e.preventDefault();
  if (state.isSaving) return;

  const selectedStock = getStockById(els.txStockId.value);
  const payload = {
    stockId: els.txStockId.value,
    ticker: selectedStock?.ticker || '',
    type: els.txType.value,
    date: els.txDate.value,
    priceUsd: els.txPriceUsd.value,
    amountUsd: els.txAmountUsd.value,
    shares: els.txShares.value,
    fxRate: els.txFxRate.value,
    amountThb: els.txAmountThb.value,
    fundingSource: els.txFundingSource.value,
    note: els.txNote.value.trim(),
  };

  const validation = validateUsTransactionInput(payload);
  if (!validation.valid) {
    showTxFormError(validation.errors);
    return;
  }

  showTxFormError([]);
  state.isSaving = true;
  const originalLabel = els.saveTxBtn.textContent;
  els.saveTxBtn.disabled = true;
  els.saveTxBtn.textContent = 'กำลังบันทึก...';

  try {
    const editingId = els.txId.value;
    if (editingId) {
      await updateUsTransaction(editingId, payload);
      showToast('แก้ไขรายการสำเร็จ', 'success');
    } else {
      await createUsTransaction(payload);
      showToast('เพิ่มรายการสำเร็จ', 'success');
    }

    closeModal(els.txModal);
    await loadData();
    renderAll();
  } catch (err) {
    console.error('[us-transactions] save error:', err);
    showTxFormError(err?.message || 'ไม่สามารถบันทึกรายการได้ กรุณาลองใหม่อีกครั้ง');
  } finally {
    state.isSaving = false;
    els.saveTxBtn.disabled = false;
    els.saveTxBtn.textContent = originalLabel;
  }
}

async function handleDeleteTx(txId) {
  const tx = state.transactions.find((item) => item.id === txId);
  if (!tx) return;

  const confirmText = `ยืนยันการลบรายการ ${tx.type} ${tx.ticker} วันที่ ${formatDateTH(tx.date)} จำนวน ${formatUSD(tx.amountUsd)} (${formatTHB(tx.amountThb)}) ใช่หรือไม่?`;
  if (!window.confirm(confirmText)) return;

  try {
    await deleteUsTransaction(txId);
    showToast('ลบรายการเรียบร้อยแล้ว', 'success');
    await loadData();
    renderAll();
  } catch (err) {
    console.error('[us-transactions] delete error:', err);
    showToast(err?.message || 'ไม่สามารถลบรายการได้', 'error');
  }
}

/* ---------- CSV Import Modal ---------- */

function resetImportCsvModal() {
  state.parsedCsv = null;
  els.csvFileInput.value = '';
  els.autoCreateStocksCheckbox.checked = true;
  els.csvPreviewSection.classList.add('hidden');
  els.csvPreviewSummary.innerHTML = '';
  els.csvNewTickersNotice.classList.add('hidden');
  els.csvNewTickersNotice.textContent = '';
  els.csvPreviewBody.innerHTML = '';
  els.confirmImportBtn.disabled = true;
  els.confirmImportBtn.textContent = 'ยืนยันนำเข้าข้อมูล';
}

function getRowData(row) {
  return row?.data || row?.raw || {};
}

function getRowValid(row) {
  if (typeof row?.valid === 'boolean') return row.valid;
  return !Array.isArray(row?.errors) || row.errors.length === 0;
}

function updateImportConfirmState() {
  const parsed = state.parsedCsv;
  if (!parsed) {
    els.confirmImportBtn.disabled = true;
    els.confirmImportBtn.textContent = 'ยืนยันนำเข้าข้อมูล';
    return;
  }

  const autoCreate = els.autoCreateStocksCheckbox.checked;
  const existingTickers = new Set(state.stocks.map((s) => normalizeKey(s.ticker)));
  const importableRows = (parsed.rows || []).filter((row) => {
    if (!getRowValid(row)) return false;
    if (autoCreate) return true;
    const ticker = normalizeKey(getRowData(row).ticker);
    return existingTickers.has(ticker);
  });

  const newTickers = parsed.newTickers || [];
  if (newTickers.length > 0) {
    els.csvNewTickersNotice.classList.remove('hidden');
    els.csvNewTickersNotice.textContent = autoCreate
      ? `จะสร้างหุ้นสหรัฐฯ ใหม่อัตโนมัติ ${newTickers.length} ตัว: ${newTickers.join(', ')}`
      : `พบหุ้นที่ยังไม่มีในระบบ ${newTickers.length} ตัว (${newTickers.join(', ')}) — จะถูกข้ามหากไม่เปิดสร้างอัตโนมัติ`;
  } else {
    els.csvNewTickersNotice.classList.add('hidden');
  }

  els.confirmImportBtn.disabled = importableRows.length === 0 || state.isImporting;
  els.confirmImportBtn.textContent =
    importableRows.length > 0
      ? `ยืนยันนำเข้า ${importableRows.length} รายการ`
      : 'ไม่มีรายการที่นำเข้าได้';
}

function renderCsvPreview(parsed) {
  const rows = parsed.rows || [];
  const validCount = parsed.validCount ?? rows.filter(getRowValid).length;
  const errorCount = parsed.errorCount ?? rows.length - validCount;

  els.csvPreviewSummary.innerHTML = `
    <span class="badge bg-muted text-muted font-medium">ทั้งหมด ${rows.length} แถว</span>
    <span class="badge bg-primary-lighter text-primary font-semibold">พร้อมนำเข้า ${validCount} แถว</span>
    ${
      errorCount > 0
        ? `<span class="badge bg-danger-lighter text-danger font-semibold">ผิดพลาด ${errorCount} แถว</span>`
        : ''
    }
  `;

  if (rows.length === 0) {
    els.csvPreviewBody.innerHTML = `
      <tr>
        <td colspan="11" class="px-3 py-8 text-center text-subtle">ไม่พบข้อมูลในไฟล์ CSV</td>
      </tr>
    `;
  } else {
    els.csvPreviewBody.innerHTML = rows
      .map((row, idx) => {
        const data = getRowData(row);
        const valid = getRowValid(row);
        const rowNum = row.rowNumber ?? idx + 2;
        const errors = Array.isArray(row.errors) ? row.errors : [];
        const statusBadge = valid
          ? '<span class="badge bg-primary-lighter text-primary font-semibold">ผ่าน</span>'
          : '<span class="badge bg-danger-lighter text-danger font-semibold">ผิดพลาด</span>';
        const detailText = valid
          ? data.note || '-'
          : errors.join('; ') || 'ข้อมูลไม่ถูกต้อง';

        return `
          <tr class="${valid ? '' : 'bg-danger-lighter/30'}">
            <td class="px-3 py-2 text-subtle tabular-nums">${escapeHtml(rowNum)}</td>
            <td class="px-3 py-2">${statusBadge}</td>
            <td class="px-3 py-2 whitespace-nowrap tabular-nums">${escapeHtml(data.date || '-')}</td>
            <td class="px-3 py-2 font-semibold whitespace-nowrap">
              ${escapeHtml(data.ticker || '-')}
              ${row.isNewStock ? '<span class="ms-1 badge bg-info-lighter text-info text-[10px]">ใหม่</span>' : ''}
            </td>
            <td class="px-3 py-2">${escapeHtml(data.type || '-')}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.priceUsd ? escapeHtml(formatStockPrice(data.priceUsd)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.amountUsd ? escapeHtml(formatUSD(data.amountUsd)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.shares ? escapeHtml(formatShares(data.shares)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.fxRate ? escapeHtml(formatFxRate(data.fxRate)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.amountThb ? escapeHtml(formatTHB(data.amountThb)) : '-'}</td>
            <td class="px-3 py-2 ${valid ? 'text-subtle' : 'text-danger-darker font-medium'}">${escapeHtml(detailText)}</td>
          </tr>
        `;
      })
      .join('');
  }

  els.csvPreviewSection.classList.remove('hidden');
  updateImportConfirmState();
}

async function handleCsvFileChange(e) {
  const file = e.target.files?.[0];
  if (!file) {
    resetImportCsvModal();
    return;
  }

  try {
    const csvText = await file.text();
    state.parsedCsv = parseUsTransactionsCsv(csvText, state.stocks);
    renderCsvPreview(state.parsedCsv);
  } catch (err) {
    console.error('[us-transactions] parse CSV error:', err);
    showToast(err?.message || 'ไม่สามารถอ่านไฟล์ CSV ได้', 'error');
    resetImportCsvModal();
  }
}

async function handleConfirmCsvImport() {
  if (!state.parsedCsv || state.isImporting) return;

  state.isImporting = true;
  els.confirmImportBtn.disabled = true;
  els.confirmImportBtn.textContent = 'กำลังนำเข้าข้อมูล...';

  try {
    const autoCreate = els.autoCreateStocksCheckbox.checked;
    const stockMap = new Map(
      state.stocks.map((s) => [normalizeKey(s.ticker), s]),
    );

    const validRows = (state.parsedCsv.rows || []).filter(getRowValid);
    let createdStocksCount = 0;

    if (autoCreate) {
      const missingTickers = new Map();
      for (const row of validRows) {
        const data = getRowData(row);
        const ticker = normalizeKey(data.ticker);
        if (ticker && !stockMap.has(ticker)) {
          const price = Number(data.priceUsd);
          missingTickers.set(ticker, Number.isFinite(price) && price > 0 ? price : 0);
        }
      }

      for (const [ticker, latestPrice] of missingTickers.entries()) {
        const created = await createUsStock({
          ticker,
          name: ticker,
          assetSubtype: US_ASSET_SUBTYPES.STOCK,
          platform: 'อื่นๆ',
          priceSource: US_PRICE_SOURCES.YAHOO,
          currentPriceUsd: latestPrice,
        });
        if (created) {
          stockMap.set(ticker, created);
          createdStocksCount += 1;
        }
      }
    }

    const txInputs = [];
    for (const row of validRows) {
      const data = getRowData(row);
      const ticker = normalizeKey(data.ticker);
      const stock = stockMap.get(ticker);
      if (!stock) continue;

      txInputs.push({
        date: data.date,
        stockId: stock.id,
        ticker: stock.ticker,
        type: data.type,
        priceUsd: Number(data.priceUsd),
        amountUsd: Number(data.amountUsd),
        shares: Number(data.shares),
        fxRate: Number(data.fxRate),
        amountThb: Number(data.amountThb),
        fundingSource: data.fundingSource,
        note: data.note || '',
      });
    }

    if (txInputs.length === 0) {
      showToast('ไม่มีรายการที่สามารถนำเข้าได้', 'warning');
      return;
    }

    await batchCreateUsTransactions(txInputs);

    const summaryMsg =
      createdStocksCount > 0
        ? `นำเข้าสำเร็จ ${txInputs.length} รายการ (สร้างหุ้นสหรัฐฯ ใหม่ ${createdStocksCount} ตัว)`
        : `นำเข้าสำเร็จ ${txInputs.length} รายการ`;
    showToast(summaryMsg, 'success');

    closeModal(els.importCsvModal);
    resetImportCsvModal();
    await loadData();
    renderAll();
  } catch (err) {
    console.error('[us-transactions] import CSV error:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดระหว่างนำเข้าข้อมูล CSV', 'error');
  } finally {
    state.isImporting = false;
    updateImportConfirmState();
  }
}

function buildActiveFilterSummary() {
  const parts = [];
  if (els.filterStock.value) {
    const stock = getStockById(els.filterStock.value);
    parts.push(`หุ้น: ${stock ? stock.ticker : els.filterStock.value}`);
  }
  if (els.filterType.value) {
    parts.push(`ประเภท: ${els.filterType.value}`);
  }
  if (els.filterFundingSource.value) {
    const label =
      FUNDING_SOURCE_LABELS[els.filterFundingSource.value] ||
      els.filterFundingSource.value;
    parts.push(`ประเภทเงิน: ${label}`);
  }
  if (els.filterDateFrom.value || els.filterDateTo.value) {
    const from = els.filterDateFrom.value ? formatDateTH(els.filterDateFrom.value) : '...';
    const to = els.filterDateTo.value ? formatDateTH(els.filterDateTo.value) : '...';
    parts.push(`ช่วงวันที่: ${from} – ${to}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'ทั้งหมด';
}

function handleExportTransactionsReport(format) {
  const filteredTransactions = getFilteredTransactions();
  if (filteredTransactions.length === 0) {
    showToast('ไม่มีรายการธุรกรรมหุ้นสหรัฐฯ สำหรับออกรายงาน', 'info');
    return;
  }

  const stockMap = new Map();
  for (const s of state.stocks) {
    if (s.id) stockMap.set(s.id, s);
    if (s.ticker) stockMap.set(normalizeKey(s.ticker), s);
  }

  exportUsTransactionsReport(format, {
    transactions: filteredTransactions,
    stockMap,
    currentFxRate: state.fxRate,
    filterSummary: buildActiveFilterSummary(),
  });

  if (format === 'csv') {
    showToast('ดาวน์โหลดรายงานธุรกรรมหุ้นสหรัฐฯ (CSV) แล้ว', 'success');
  }
}

/* ---------- Events & Boot ---------- */

function bindEvents() {
  els.openAddTxBtn?.addEventListener('click', openAddTxModal);
  els.exportUsTxCsvBtn?.addEventListener('click', () =>
    handleExportTransactionsReport('csv'),
  );
  els.exportUsTxPdfBtn?.addEventListener('click', () =>
    handleExportTransactionsReport('pdf'),
  );

  const handleDownloadTemplate = () => {
    downloadUsCsvTemplate();
    showToast('ดาวน์โหลดไฟล์ตัวอย่าง CSV หุ้นสหรัฐฯ แล้ว', 'info');
  };
  els.downloadCsvTemplateBtn?.addEventListener('click', handleDownloadTemplate);
  els.modalDownloadCsvTemplateBtn?.addEventListener('click', handleDownloadTemplate);

  els.openImportCsvBtn?.addEventListener('click', () => {
    resetImportCsvModal();
    openModal(els.importCsvModal);
  });

  els.filterStock?.addEventListener('change', () => {
    renderStockSummary();
    renderTransactionsTable();
  });
  els.filterType?.addEventListener('change', renderTransactionsTable);
  els.filterFundingSource?.addEventListener('change', renderTransactionsTable);
  els.filterDateFrom?.addEventListener('change', renderTransactionsTable);
  els.filterDateTo?.addEventListener('change', renderTransactionsTable);

  els.resetFiltersBtn?.addEventListener('click', () => {
    els.filterStock.value = '';
    els.filterType.value = '';
    els.filterFundingSource.value = '';
    els.filterDateFrom.value = '';
    els.filterDateTo.value = '';
    renderStockSummary();
    renderTransactionsTable();
  });

  els.txTableBody?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'edit') {
      openEditTxModal(id);
    } else if (action === 'delete') {
      handleDeleteTx(id);
    }
  });

  els.txStockId?.addEventListener('change', () => {
    if (els.txId.value) return;
    const stock = getStockById(els.txStockId.value);
    if (stock && Number(stock.currentPriceUsd) > 0) {
      els.txPriceUsd.value = Number(stock.currentPriceUsd).toFixed(4);
      recalcSharesFromAmountUsd();
    }
  });

  // Two-way auto-calc between priceUsd, amountUsd, shares, fxRate, and amountThb
  els.txPriceUsd?.addEventListener('input', () => {
    if (Number(els.txAmountUsd.value) > 0) {
      recalcSharesFromAmountUsd();
    } else if (Number(els.txShares.value) > 0) {
      recalcAmountUsdFromShares();
    }
  });

  els.txAmountUsd?.addEventListener('input', () => {
    recalcSharesFromAmountUsd();
    recalcAmountThbFromUsd();
  });

  els.txShares?.addEventListener('input', recalcAmountUsdFromShares);

  els.txFxRate?.addEventListener('input', () => {
    if (Number(els.txAmountUsd.value) > 0) {
      recalcAmountThbFromUsd();
    } else if (Number(els.txAmountThb.value) > 0) {
      recalcAmountUsdFromThb();
    }
  });

  els.txAmountThb?.addEventListener('input', recalcAmountUsdFromThb);

  els.txForm?.addEventListener('submit', handleTxFormSubmit);

  els.closeTxModalBtn?.addEventListener('click', () => closeModal(els.txModal));
  els.cancelTxModalBtn?.addEventListener('click', () => closeModal(els.txModal));
  els.txModal?.addEventListener('click', (e) => {
    if (e.target === els.txModal) closeModal(els.txModal);
  });

  els.closeImportCsvModalBtn?.addEventListener('click', () =>
    closeModal(els.importCsvModal),
  );
  els.cancelImportCsvBtn?.addEventListener('click', () =>
    closeModal(els.importCsvModal),
  );
  els.importCsvModal?.addEventListener('click', (e) => {
    if (e.target === els.importCsvModal) closeModal(els.importCsvModal);
  });

  els.csvFileInput?.addEventListener('change', handleCsvFileChange);
  els.autoCreateStocksCheckbox?.addEventListener('change', updateImportConfirmState);
  els.confirmImportBtn?.addEventListener('click', handleConfirmCsvImport);

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (els.txModal && !els.txModal.classList.contains('hidden')) {
      closeModal(els.txModal);
    }
    if (els.importCsvModal && !els.importCsvModal.classList.contains('hidden')) {
      closeModal(els.importCsvModal);
    }
  });
}

bindEvents();

requireAuth(async () => {
  try {
    await loadData();
    populateStockSelects();
    applyInitialUrlFilter();
    renderStockSummary();
    renderTransactionsTable();
  } catch (err) {
    console.error('[us-transactions] init error:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลธุรกรรมหุ้นสหรัฐฯ ได้', 'error');
    if (els.txTableBody) {
      els.txTableBody.innerHTML = `
        <tr>
          <td colspan="12" class="py-12 text-center text-danger">
            เกิดข้อผิดพลาดในการโหลดข้อมูล กรุณารีเฟรชหน้าเว็บ
          </td>
        </tr>
      `;
    }
  } finally {
    hideAuthLoading();
  }
});
