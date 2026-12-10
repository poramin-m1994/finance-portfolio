import { requireAuth } from './auth.js';
import { getAllFunds, createFund } from './services/funds.service.js';
import {
  getAllTransactions,
  createTransaction,
  updateTransaction,
  deleteTransaction,
  batchCreateTransactions,
} from './services/transactions.service.js';
import {
  validateTransactionInput,
  FUNDING_SOURCE_LABELS,
} from './dto/transaction.dto.js';
import { calculatePortfolio, calculateLotPL } from './services/portfolio.calc.js';
import {
  downloadCsvTemplate,
  parseTransactionsCsv,
} from './services/csv.service.js';
import { exportFundsTransactionsReport } from './services/report.service.js';
import {
  formatTHB,
  formatNav,
  formatUnits,
  formatPercent,
  formatDateTH,
  showToast,
  escapeHtml,
} from './utils/format.js';

const state = {
  funds: [],
  transactions: [],
  portfolio: null,
  parsedCsv: null,
  hasAppliedUrlFilter: false,
  isSaving: false,
  isImporting: false,
};

const els = {
  authLoading: document.getElementById('auth-loading'),
  openAddTxBtn: document.getElementById('openAddTxBtn'),
  downloadCsvTemplateBtn: document.getElementById('downloadCsvTemplateBtn'),
  openImportCsvBtn: document.getElementById('openImportCsvBtn'),
  exportFundsTxCsvBtn: document.getElementById('exportFundsTxCsvBtn'),
  exportFundsTxPdfBtn: document.getElementById('exportFundsTxPdfBtn'),

  filterFund: document.getElementById('filterFund'),
  filterType: document.getElementById('filterType'),
  filterFundingSource: document.getElementById('filterFundingSource'),
  txCountLabel: document.getElementById('txCountLabel'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),

  fundSummaryPanel: document.getElementById('fundSummaryPanel'),
  summaryFundTicker: document.getElementById('summaryFundTicker'),
  summaryFundName: document.getElementById('summaryFundName'),
  summaryPlatform: document.getElementById('summaryPlatform'),
  summaryCurrentNav: document.getElementById('summaryCurrentNav'),
  summaryPrincipal: document.getElementById('summaryPrincipal'),
  summaryTotalUnits: document.getElementById('summaryTotalUnits'),
  summaryAvgCost: document.getElementById('summaryAvgCost'),
  summaryCurrentValue: document.getElementById('summaryCurrentValue'),
  summaryDividendReinvested: document.getElementById('summaryDividendReinvested'),
  summaryTotalInvested: document.getElementById('summaryTotalInvested'),
  summaryTotalPL: document.getElementById('summaryTotalPL'),
  summaryTotalPLPct: document.getElementById('summaryTotalPLPct'),

  txTableBody: document.getElementById('txTableBody'),

  txModal: document.getElementById('txModal'),
  txModalTitle: document.getElementById('txModalTitle'),
  closeTxModalBtn: document.getElementById('closeTxModalBtn'),
  cancelTxModalBtn: document.getElementById('cancelTxModalBtn'),
  txForm: document.getElementById('txForm'),
  txId: document.getElementById('txId'),
  txFormError: document.getElementById('txFormError'),
  txFundId: document.getElementById('txFundId'),
  txNoFundsHint: document.getElementById('txNoFundsHint'),
  txType: document.getElementById('txType'),
  txDate: document.getElementById('txDate'),
  txNavPrice: document.getElementById('txNavPrice'),
  txAmount: document.getElementById('txAmount'),
  txUnits: document.getElementById('txUnits'),
  txFundingSource: document.getElementById('txFundingSource'),
  txNote: document.getElementById('txNote'),
  saveTxBtn: document.getElementById('saveTxBtn'),

  importCsvModal: document.getElementById('importCsvModal'),
  closeImportCsvModalBtn: document.getElementById('closeImportCsvModalBtn'),
  cancelImportCsvBtn: document.getElementById('cancelImportCsvBtn'),
  modalDownloadCsvTemplateBtn: document.getElementById('modalDownloadCsvTemplateBtn'),
  csvFileInput: document.getElementById('csvFileInput'),
  autoCreateFundsCheckbox: document.getElementById('autoCreateFundsCheckbox'),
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
  if (els.authLoading) {
    els.authLoading.classList.add('hidden');
  }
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

function getFundById(fundId) {
  if (!fundId) return null;
  return state.funds.find((f) => f.id === fundId) || null;
}

function getFundByTicker(ticker) {
  const key = normalizeKey(ticker);
  if (!key) return null;
  return state.funds.find((f) => normalizeKey(f.ticker) === key) || null;
}

function resolveFundForTx(tx) {
  return getFundById(tx.fundId) || getFundByTicker(tx.ticker) || null;
}

function extractLotPL(result) {
  if (typeof result === 'number') {
    return Number.isFinite(result) ? { pl: result, plPercent: null } : null;
  }
  if (result && typeof result === 'object') {
    const pl = Number(result.pl ?? result.unrealizedPL ?? result.profitLoss);
    const pct = result.plPercent ?? result.returnPercent ?? result.percent ?? null;
    return Number.isFinite(pl)
      ? { pl, plPercent: Number.isFinite(Number(pct)) ? Number(pct) : null }
      : null;
  }
  return null;
}

function formatSignedTHB(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return formatTHB(0);
  if (n > 0) return `+${formatTHB(n)}`;
  return formatTHB(n);
}

async function loadData() {
  const [funds, transactions] = await Promise.all([
    getAllFunds(),
    getAllTransactions(),
  ]);

  state.funds = Array.isArray(funds) ? funds : [];
  state.transactions = Array.isArray(transactions) ? transactions : [];
  state.portfolio = calculatePortfolio(state.funds, state.transactions);
}

function populateFundSelects() {
  const sortedFunds = [...state.funds].sort((a, b) =>
    normalizeKey(a.ticker).localeCompare(normalizeKey(b.ticker)),
  );

  const prevFilterVal = els.filterFund.value;
  els.filterFund.innerHTML =
    '<option value="">ทุกกองทุน</option>' +
    sortedFunds
      .map((f) => {
        const label = f.name ? `${f.ticker} — ${f.name}` : f.ticker;
        return `<option value="${escapeHtml(f.id)}">${escapeHtml(label)}</option>`;
      })
      .join('');

  if (prevFilterVal && sortedFunds.some((f) => f.id === prevFilterVal)) {
    els.filterFund.value = prevFilterVal;
  }

  const prevTxFundVal = els.txFundId.value;
  els.txFundId.innerHTML =
    '<option value="">-- เลือกกองทุน --</option>' +
    sortedFunds
      .map((f) => {
        const label = f.name ? `${f.ticker} — ${f.name}` : f.ticker;
        return `<option value="${escapeHtml(f.id)}">${escapeHtml(label)}</option>`;
      })
      .join('');

  if (prevTxFundVal && sortedFunds.some((f) => f.id === prevTxFundVal)) {
    els.txFundId.value = prevTxFundVal;
  }

  if (els.txNoFundsHint) {
    els.txNoFundsHint.classList.toggle('hidden', sortedFunds.length > 0);
  }
}

function applyInitialUrlFilter() {
  if (state.hasAppliedUrlFilter) return;
  state.hasAppliedUrlFilter = true;

  const params = new URLSearchParams(window.location.search);
  const tickerParam = params.get('ticker');
  const fundIdParam = params.get('fundId');

  let matched = null;
  if (fundIdParam) {
    matched = getFundById(fundIdParam);
  }
  if (!matched && tickerParam) {
    matched = getFundByTicker(tickerParam) || getFundById(tickerParam);
  }

  if (matched) {
    els.filterFund.value = matched.id;
  }
}

function getFilteredTransactions() {
  const selectedFundId = els.filterFund.value;
  const selectedType = els.filterType.value;
  const selectedSource = els.filterFundingSource.value;
  const selectedFund = selectedFundId ? getFundById(selectedFundId) : null;
  const selectedTicker = selectedFund ? normalizeKey(selectedFund.ticker) : '';

  return state.transactions
    .filter((tx) => {
      if (selectedFundId) {
        const matchesId = tx.fundId && tx.fundId === selectedFundId;
        const matchesTicker =
          selectedTicker && normalizeKey(tx.ticker) === selectedTicker;
        if (!matchesId && !matchesTicker) return false;
      }
      if (selectedType && tx.type !== selectedType) return false;
      if (selectedSource && tx.fundingSource !== selectedSource) return false;
      return true;
    })
    .sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    });
}

function renderFundSummary() {
  const selectedFundId = els.filterFund.value;
  if (!selectedFundId) {
    els.fundSummaryPanel.classList.add('hidden');
    return;
  }

  const fund = getFundById(selectedFundId);
  if (!fund) {
    els.fundSummaryPanel.classList.add('hidden');
    return;
  }

  const holdings = state.portfolio?.holdings || [];
  const holding =
    holdings.find(
      (h) =>
        h.fundId === fund.id ||
        h.id === fund.id ||
        normalizeKey(h.ticker) === normalizeKey(fund.ticker),
    ) || null;

  const currentNav = Number(holding?.currentNav ?? fund.currentNav ?? 0);
  const principal = Number(holding?.principal ?? holding?.principalInvested ?? 0);
  const dividendReinvested = Number(
    holding?.dividendReinvested ?? holding?.dividendReinvest ?? 0,
  );
  const totalUnits = Number(holding?.units ?? holding?.totalUnits ?? 0);
  const avgCost = Number(holding?.avgCost ?? holding?.averageCost ?? 0);
  const currentValue = Number(holding?.marketValue ?? totalUnits * currentNav);
  const totalInvested = Number(
    holding?.totalInvested ??
      holding?.costBasis ??
      principal + dividendReinvested,
  );
  const totalPL = Number(
    holding?.netPL ?? holding?.unrealizedPL ?? currentValue - totalInvested,
  );
  const totalPLPct =
    holding?.netPLPercent ??
    holding?.unrealizedPLPercent ??
    (totalInvested > 0 ? (totalPL / totalInvested) * 100 : 0);

  els.summaryFundTicker.textContent = fund.ticker || '-';
  els.summaryFundName.textContent = fund.name || '';
  els.summaryPlatform.textContent = fund.platform || 'ไม่ระบุ';
  els.summaryCurrentNav.textContent = currentNav > 0 ? formatNav(currentNav) : '-';
  els.summaryPrincipal.textContent = formatTHB(principal);
  els.summaryTotalUnits.textContent = formatUnits(totalUnits);
  els.summaryAvgCost.textContent = avgCost > 0 ? formatNav(avgCost) : '-';
  els.summaryCurrentValue.textContent = formatTHB(currentValue);
  els.summaryDividendReinvested.textContent = formatTHB(dividendReinvested);
  els.summaryTotalInvested.textContent = formatTHB(totalInvested);

  const plColorClass =
    totalPL > 0
      ? 'text-primary'
      : totalPL < 0
        ? 'text-danger'
        : 'text-default';

  els.summaryTotalPL.className = `mb-0 text-lg font-bold tabular-nums ${plColorClass}`;
  els.summaryTotalPL.textContent = formatSignedTHB(totalPL);

  els.summaryTotalPLPct.className = `text-xs font-semibold tabular-nums ${plColorClass}`;
  els.summaryTotalPLPct.textContent = `(${formatPercent(totalPLPct, true)})`;

  els.fundSummaryPanel.classList.remove('hidden');
}

function renderTransactionsTable() {
  const filtered = getFilteredTransactions();
  const hasFilter = Boolean(
    els.filterFund.value || els.filterType.value || els.filterFundingSource.value,
  );

  els.resetFiltersBtn.classList.toggle('hidden', !hasFilter);
  els.txCountLabel.textContent = hasFilter
    ? `แสดง ${filtered.length} จากทั้งหมด ${state.transactions.length} รายการ`
    : `ทั้งหมด ${state.transactions.length} รายการ`;

  if (state.transactions.length === 0) {
    els.txTableBody.innerHTML = `
      <tr>
        <td colspan="10" class="py-12 text-center">
          <p class="mb-1 text-base font-medium text-muted">ยังไม่มีรายการซื้อ / ขายกองทุน</p>
          <p class="mb-0 text-sm text-subtle">กดปุ่ม "+ เพิ่มรายการ" หรือ "นำเข้าข้อมูล CSV" เพื่อเริ่มต้นบันทึกพอร์ตของคุณ</p>
        </td>
      </tr>
    `;
    return;
  }

  if (filtered.length === 0) {
    els.txTableBody.innerHTML = `
      <tr>
        <td colspan="10" class="py-12 text-center text-subtle">
          ไม่พบรายการที่ตรงกับเงื่อนไขการกรอง
        </td>
      </tr>
    `;
    return;
  }

  els.txTableBody.innerHTML = filtered
    .map((tx) => {
      const fund = resolveFundForTx(tx);
      const ticker = tx.ticker || fund?.ticker || '-';
      const platform = fund?.platform || '';
      const currentNav = Number(fund?.currentNav ?? 0);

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

      let plHtml = '<span class="text-subtle">-</span>';
      if (isBuy && currentNav > 0) {
        const lotResult = extractLotPL(calculateLotPL(tx, currentNav));
        if (lotResult) {
          const plColor =
            lotResult.pl > 0
              ? 'text-primary'
              : lotResult.pl < 0
                ? 'text-danger'
                : 'text-muted';
          plHtml = `<span class="font-semibold tabular-nums ${plColor}">${escapeHtml(formatSignedTHB(lotResult.pl))}</span>`;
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
          <td class="text-right tabular-nums">${escapeHtml(formatNav(tx.navPrice))}</td>
          <td class="text-right font-medium tabular-nums">${escapeHtml(formatTHB(tx.amount))}</td>
          <td class="text-right tabular-nums">${escapeHtml(formatUnits(tx.units))}</td>
          <td class="text-right">${plHtml}</td>
          <td class="whitespace-nowrap">${sourceBadge}</td>
          <td class="max-w-[200px] truncate text-subtle" title="${escapeHtml(tx.note || '')}">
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
  populateFundSelects();
  renderFundSummary();
  renderTransactionsTable();
}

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

function openAddTxModal() {
  els.txForm.reset();
  els.txId.value = '';
  els.txType.value = 'BUY';
  els.txDate.value = getTodayIsoDate();
  els.txFundingSource.value = 'PRINCIPAL';
  els.txModalTitle.textContent = 'เพิ่มรายการซื้อ / ขาย';
  els.saveTxBtn.textContent = 'บันทึกรายการ';
  showTxFormError([]);

  if (els.filterFund.value) {
    els.txFundId.value = els.filterFund.value;
    const fund = getFundById(els.filterFund.value);
    if (fund && Number(fund.currentNav) > 0) {
      els.txNavPrice.value = Number(fund.currentNav).toFixed(4);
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

  const matchedFund = resolveFundForTx(tx);
  els.txId.value = tx.id;
  els.txFundId.value = matchedFund?.id || tx.fundId || '';
  els.txType.value = tx.type || 'BUY';
  els.txDate.value = tx.date || getTodayIsoDate();
  els.txNavPrice.value = tx.navPrice ? Number(tx.navPrice).toFixed(4) : '';
  els.txAmount.value = tx.amount ? Number(tx.amount).toFixed(2) : '';
  els.txUnits.value = tx.units ? Number(tx.units).toFixed(4) : '';
  els.txFundingSource.value = tx.fundingSource || 'PRINCIPAL';
  els.txNote.value = tx.note || '';

  els.txModalTitle.textContent = 'แก้ไขรายการซื้อ / ขาย';
  els.saveTxBtn.textContent = 'บันทึกการแก้ไข';
  openModal(els.txModal);
}

function recalcUnitsFromAmount() {
  const amount = Number(els.txAmount.value);
  const nav = Number(els.txNavPrice.value);
  if (Number.isFinite(amount) && amount > 0 && Number.isFinite(nav) && nav > 0) {
    els.txUnits.value = (amount / nav).toFixed(4);
  }
}

function recalcAmountFromUnits() {
  const units = Number(els.txUnits.value);
  const nav = Number(els.txNavPrice.value);
  if (Number.isFinite(units) && units > 0 && Number.isFinite(nav) && nav > 0) {
    els.txAmount.value = (units * nav).toFixed(2);
  }
}

async function handleTxFormSubmit(e) {
  e.preventDefault();
  if (state.isSaving) return;

  const selectedFund = getFundById(els.txFundId.value);
  const payload = {
    fundId: els.txFundId.value,
    ticker: selectedFund?.ticker || '',
    type: els.txType.value,
    date: els.txDate.value,
    navPrice: Number(els.txNavPrice.value),
    amount: Number(els.txAmount.value),
    units: Number(els.txUnits.value),
    fundingSource: els.txFundingSource.value,
    note: els.txNote.value.trim(),
  };

  const validation = validateTransactionInput(payload);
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
      await updateTransaction(editingId, payload);
      showToast('แก้ไขรายการสำเร็จ', 'success');
    } else {
      await createTransaction(payload);
      showToast('เพิ่มรายการสำเร็จ', 'success');
    }

    closeModal(els.txModal);
    await loadData();
    renderAll();
  } catch (err) {
    console.error('Failed to save transaction:', err);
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

  const confirmText = `ยืนยันการลบรายการ ${tx.type} ${tx.ticker} วันที่ ${formatDateTH(tx.date)} จำนวน ${formatTHB(tx.amount)} ใช่หรือไม่?`;
  if (!window.confirm(confirmText)) return;

  try {
    await deleteTransaction(txId);
    showToast('ลบรายการเรียบร้อยแล้ว', 'success');
    await loadData();
    renderAll();
  } catch (err) {
    console.error('Failed to delete transaction:', err);
    showToast(err?.message || 'ไม่สามารถลบรายการได้', 'error');
  }
}

function resetImportCsvModal() {
  state.parsedCsv = null;
  els.csvFileInput.value = '';
  els.autoCreateFundsCheckbox.checked = true;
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
  if (typeof row?.isValid === 'boolean') return row.isValid;
  return !Array.isArray(row?.errors) || row.errors.length === 0;
}

function updateImportConfirmState() {
  const parsed = state.parsedCsv;
  if (!parsed) {
    els.confirmImportBtn.disabled = true;
    els.confirmImportBtn.textContent = 'ยืนยันนำเข้าข้อมูล';
    return;
  }

  const autoCreate = els.autoCreateFundsCheckbox.checked;
  const existingTickers = new Set(state.funds.map((f) => normalizeKey(f.ticker)));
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
      ? `จะสร้างกองทุนใหม่อัตโนมัติ ${newTickers.length} กองทุน: ${newTickers.join(', ')}`
      : `พบกองทุนที่ยังไม่มีในระบบ ${newTickers.length} กองทุน (${newTickers.join(', ')}) — จะถูกข้ามหากไม่เปิดสร้างอัตโนมัติ`;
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
        <td colspan="10" class="px-3 py-8 text-center text-subtle">ไม่พบข้อมูลในไฟล์ CSV</td>
      </tr>
    `;
  } else {
    els.csvPreviewBody.innerHTML = rows
      .map((row, idx) => {
        const data = getRowData(row);
        const valid = getRowValid(row);
        const rowNum = row.rowNumber ?? row.lineNumber ?? idx + 2;
        const errors = Array.isArray(row.errors) ? row.errors : [];
        const statusBadge = valid
          ? '<span class="badge bg-primary-lighter text-primary font-semibold">ผ่าน</span>'
          : '<span class="badge bg-danger-lighter text-danger font-semibold">ผิดพลาด</span>';
        const sourceLabel =
          FUNDING_SOURCE_LABELS[data.fundingSource] || data.fundingSource || '-';
        const detailText = valid
          ? data.note || '-'
          : errors.join('; ') || 'ข้อมูลไม่ถูกต้อง';

        return `
          <tr class="${valid ? '' : 'bg-danger-lighter/30'}">
            <td class="px-3 py-2 text-subtle tabular-nums">${escapeHtml(rowNum)}</td>
            <td class="px-3 py-2">${statusBadge}</td>
            <td class="px-3 py-2 whitespace-nowrap tabular-nums">${escapeHtml(data.date || '-')}</td>
            <td class="px-3 py-2 font-semibold">
              ${escapeHtml(data.ticker || '-')}
              ${row.isNewFund ? '<span class="ms-1 badge bg-info-lighter text-info text-[10px]">ใหม่</span>' : ''}
            </td>
            <td class="px-3 py-2">${escapeHtml(data.type || '-')}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.navPrice ? escapeHtml(formatNav(data.navPrice)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.amount ? escapeHtml(formatTHB(data.amount)) : '-'}</td>
            <td class="px-3 py-2 text-right tabular-nums">${data.units ? escapeHtml(formatUnits(data.units)) : '-'}</td>
            <td class="px-3 py-2 whitespace-nowrap">${escapeHtml(sourceLabel)}</td>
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
    state.parsedCsv = parseTransactionsCsv(csvText, state.funds);
    renderCsvPreview(state.parsedCsv);
  } catch (err) {
    console.error('Failed to parse CSV:', err);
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
    const autoCreate = els.autoCreateFundsCheckbox.checked;
    const fundMap = new Map(
      state.funds.map((f) => [normalizeKey(f.ticker), f]),
    );

    const validRows = (state.parsedCsv.rows || []).filter(getRowValid);
    let createdFundsCount = 0;

    if (autoCreate) {
      const missingTickers = new Map();
      for (const row of validRows) {
        const data = getRowData(row);
        const ticker = normalizeKey(data.ticker);
        if (ticker && !fundMap.has(ticker)) {
          const nav = Number(data.navPrice);
          missingTickers.set(ticker, Number.isFinite(nav) && nav > 0 ? nav : 0);
        }
      }

      for (const [ticker, latestNav] of missingTickers.entries()) {
        const created = await createFund({
          ticker,
          name: ticker,
          platform: 'อื่นๆ',
          priceSource: 'settrade',
          currentNav: latestNav,
        });
        if (created) {
          fundMap.set(ticker, created);
          createdFundsCount += 1;
        }
      }
    }

    const txInputs = [];
    for (const row of validRows) {
      const data = getRowData(row);
      const ticker = normalizeKey(data.ticker);
      const fund = fundMap.get(ticker);
      if (!fund) continue;

      txInputs.push({
        date: data.date,
        fundId: fund.id,
        ticker: fund.ticker,
        type: data.type,
        navPrice: Number(data.navPrice),
        amount: Number(data.amount),
        units: Number(data.units),
        fundingSource: data.fundingSource,
        note: data.note || '',
      });
    }

    if (txInputs.length === 0) {
      showToast('ไม่มีรายการที่สามารถนำเข้าได้', 'warning');
      return;
    }

    await batchCreateTransactions(txInputs);

    const summaryMsg =
      createdFundsCount > 0
        ? `นำเข้าสำเร็จ ${txInputs.length} รายการ (สร้างกองทุนใหม่ ${createdFundsCount} กองทุน)`
        : `นำเข้าสำเร็จ ${txInputs.length} รายการ`;
    showToast(summaryMsg, 'success');

    closeModal(els.importCsvModal);
    resetImportCsvModal();
    await loadData();
    renderAll();
  } catch (err) {
    console.error('Failed to import CSV:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดระหว่างนำเข้าข้อมูล CSV', 'error');
  } finally {
    state.isImporting = false;
    updateImportConfirmState();
  }
}

function bindEvents() {
  els.openAddTxBtn?.addEventListener('click', openAddTxModal);

  const handleDownloadTemplate = () => {
    downloadCsvTemplate();
    showToast('ดาวน์โหลดไฟล์ตัวอย่าง CSV แล้ว', 'info');
  };
  els.downloadCsvTemplateBtn?.addEventListener('click', handleDownloadTemplate);
  els.modalDownloadCsvTemplateBtn?.addEventListener('click', handleDownloadTemplate);

  els.openImportCsvBtn?.addEventListener('click', () => {
    resetImportCsvModal();
    openModal(els.importCsvModal);
  });

  els.filterFund?.addEventListener('change', () => {
    renderFundSummary();
    renderTransactionsTable();
  });
  els.filterType?.addEventListener('change', renderTransactionsTable);
  els.filterFundingSource?.addEventListener('change', renderTransactionsTable);
  els.resetFiltersBtn?.addEventListener('click', () => {
    els.filterFund.value = '';
    els.filterType.value = '';
    els.filterFundingSource.value = '';
    renderFundSummary();
    renderTransactionsTable();
  });

  const handleExportFundsTx = (format) => {
    const filteredTransactions = getFilteredTransactions();
    if (filteredTransactions.length === 0) {
      showToast('ไม่มีรายการธุรกรรมสำหรับออกรายงาน', 'warning');
      return;
    }

    const fundMap = new Map();
    for (const f of state.funds) {
      if (f.id) fundMap.set(f.id, f);
      const key = normalizeKey(f.ticker);
      if (key && !fundMap.has(key)) fundMap.set(key, f);
    }

    const filterParts = [];
    const selectedFundId = els.filterFund?.value || '';
    if (selectedFundId) {
      const f = getFundById(selectedFundId);
      filterParts.push(`กองทุน: ${f ? f.ticker : selectedFundId}`);
    }
    const selectedType = els.filterType?.value || '';
    if (selectedType) {
      filterParts.push(`ประเภท: ${selectedType}`);
    }
    const selectedSource = els.filterFundingSource?.value || '';
    if (selectedSource) {
      filterParts.push(
        `ประเภทเงิน: ${FUNDING_SOURCE_LABELS[selectedSource] || selectedSource}`,
      );
    }
    const filterSummary = filterParts.length > 0 ? filterParts.join(' • ') : 'ทั้งหมด';

    try {
      exportFundsTransactionsReport(format, {
        transactions: filteredTransactions,
        fundMap,
        filterSummary,
      });
      if (format === 'csv') {
        showToast('ดาวน์โหลดรายงาน CSV เรียบร้อยแล้ว', 'success');
      }
    } catch (err) {
      console.error('[transactions] export report error:', err);
      showToast(err?.message || 'ไม่สามารถออกรายงานได้', 'error');
    }
  };

  els.exportFundsTxCsvBtn?.addEventListener('click', () => handleExportFundsTx('csv'));
  els.exportFundsTxPdfBtn?.addEventListener('click', () => handleExportFundsTx('pdf'));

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

  els.txFundId?.addEventListener('change', () => {
    if (els.txId.value) return;
    const fund = getFundById(els.txFundId.value);
    if (fund && Number(fund.currentNav) > 0) {
      els.txNavPrice.value = Number(fund.currentNav).toFixed(4);
      recalcUnitsFromAmount();
    }
  });

  els.txAmount?.addEventListener('input', recalcUnitsFromAmount);
  els.txNavPrice?.addEventListener('input', () => {
    if (Number(els.txAmount.value) > 0) {
      recalcUnitsFromAmount();
    } else if (Number(els.txUnits.value) > 0) {
      recalcAmountFromUnits();
    }
  });
  els.txUnits?.addEventListener('input', recalcAmountFromUnits);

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
  els.autoCreateFundsCheckbox?.addEventListener('change', updateImportConfirmState);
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
    populateFundSelects();
    applyInitialUrlFilter();
    renderFundSummary();
    renderTransactionsTable();
  } catch (err) {
    console.error('Failed to initialize transactions page:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลธุรกรรมได้', 'error');
    if (els.txTableBody) {
      els.txTableBody.innerHTML = `
        <tr>
          <td colspan="10" class="py-12 text-center text-danger">
            เกิดข้อผิดพลาดในการโหลดข้อมูล กรุณารีเฟรชหน้าเว็บ
          </td>
        </tr>
      `;
    }
  } finally {
    hideAuthLoading();
  }
});
