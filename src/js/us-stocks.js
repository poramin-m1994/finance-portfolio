import { requireAuth } from './auth.js';
import {
  getAllUsStocks,
  createUsStock,
  updateUsStock,
  deleteUsStock,
} from './services/us-stocks.service.js';
import {
  US_ASSET_SUBTYPES,
  US_ASSET_SUBTYPE_LABELS,
  US_PRICE_SOURCES,
  validateUsStockInput,
} from './dto/us-stock.dto.js';
import { getUsdThbRate, saveUsdThbRate } from './services/fx.service.js';
import {
  syncSingleUsStockPrice,
  syncAllUsStockPrices,
  syncUsdThbRate,
  fetchUsStockMetadata,
} from './services/us-price.service.js';
import {
  formatStockPrice,
  formatFxRate,
  formatDateTH,
  showToast,
  escapeHtml,
} from './utils/format.js';

const state = {
  stocks: [],
  fxInfo: { rate: 34, source: 'default', updatedAt: null },
  searchQuery: '',
  filterSubtype: 'ALL',
  filterPlatform: 'ALL',
  syncingAll: false,
  syncingFx: false,
  syncingIds: new Set(),
  lookupLoading: false,
  lastLookupMeta: null,
  pendingDeleteStock: null,
  initialized: false,
};

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  openAddStockBtn: () => document.getElementById('openAddStockBtn'),
  syncAllPricesBtn: () => document.getElementById('syncAllPricesBtn'),
  syncAllPricesIcon: () => document.getElementById('syncAllPricesIcon'),
  syncAllPricesLabel: () => document.getElementById('syncAllPricesLabel'),

  // FX Rate Card
  currentFxRateDisplay: () => document.getElementById('currentFxRateDisplay'),
  fxRateSourceBadge: () => document.getElementById('fxRateSourceBadge'),
  fxRateUpdatedAt: () => document.getElementById('fxRateUpdatedAt'),
  syncFxBtn: () => document.getElementById('syncFxBtn'),
  syncFxIcon: () => document.getElementById('syncFxIcon'),
  syncFxLabel: () => document.getElementById('syncFxLabel'),
  editFxBtn: () => document.getElementById('editFxBtn'),

  // Table & Filters
  stockCountBadge: () => document.getElementById('stockCountBadge'),
  filterSubtype: () => document.getElementById('filterSubtype'),
  filterPlatform: () => document.getElementById('filterPlatform'),
  searchStockInput: () => document.getElementById('searchStockInput'),
  stocksLoading: () => document.getElementById('stocksLoading'),
  stocksEmptyState: () => document.getElementById('stocksEmptyState'),
  stocksTableWrapper: () => document.getElementById('stocksTableWrapper'),
  stocksTableBody: () => document.getElementById('stocksTableBody'),

  // Add/Edit Stock Modal
  stockModal: () => document.getElementById('stockModal'),
  stockModalTitle: () => document.getElementById('stockModalTitle'),
  closeStockModalBtn: () => document.getElementById('closeStockModalBtn'),
  cancelStockModalBtn: () => document.getElementById('cancelStockModalBtn'),
  saveStockBtn: () => document.getElementById('saveStockBtn'),
  stockForm: () => document.getElementById('stockForm'),
  stockFormErrors: () => document.getElementById('stockFormErrors'),
  stockId: () => document.getElementById('stockId'),
  stockTicker: () => document.getElementById('stockTicker'),
  stockName: () => document.getElementById('stockName'),
  stockSubtype: () => document.getElementById('stockSubtype'),
  stockPlatform: () => document.getElementById('stockPlatform'),
  stockPriceSource: () => document.getElementById('stockPriceSource'),
  stockCurrentPriceUsd: () => document.getElementById('stockCurrentPriceUsd'),
  priceHelperText: () => document.getElementById('priceHelperText'),
  // Ticker Lookup UX
  lookupTickerBtn: () => document.getElementById('lookupTickerBtn'),
  lookupTickerIcon: () => document.getElementById('lookupTickerIcon'),
  lookupTickerSpinner: () => document.getElementById('lookupTickerSpinner'),
  lookupTickerLabel: () => document.getElementById('lookupTickerLabel'),
  tickerLookupPreview: () => document.getElementById('tickerLookupPreview'),
  tickerLookupMetaLine: () => document.getElementById('tickerLookupMetaLine'),
  tickerLookupSubtypeBadge: () => document.getElementById('tickerLookupSubtypeBadge'),
  tickerLookupName: () => document.getElementById('tickerLookupName'),
  tickerLookupPrice: () => document.getElementById('tickerLookupPrice'),
  tickerLookupAutoFilledNote: () => document.getElementById('tickerLookupAutoFilledNote'),
  applyTickerLookupBtn: () => document.getElementById('applyTickerLookupBtn'),
  tickerLookupError: () => document.getElementById('tickerLookupError'),

  // FX Modal
  fxModal: () => document.getElementById('fxModal'),
  closeFxModalBtn: () => document.getElementById('closeFxModalBtn'),
  cancelFxModalBtn: () => document.getElementById('cancelFxModalBtn'),
  fxForm: () => document.getElementById('fxForm'),
  fxFormErrors: () => document.getElementById('fxFormErrors'),
  fxRateInput: () => document.getElementById('fxRateInput'),
  saveFxBtn: () => document.getElementById('saveFxBtn'),

  // Delete Modal
  deleteStockModal: () => document.getElementById('deleteStockModal'),
  deleteStockTargetName: () => document.getElementById('deleteStockTargetName'),
  cancelDeleteStockBtn: () => document.getElementById('cancelDeleteStockBtn'),
  confirmDeleteStockBtn: () => document.getElementById('confirmDeleteStockBtn'),
};

function normalizeDateValue(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  return null;
}

function normalizeFxResult(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return { rate: raw, source: 'manual', updatedAt: null };
  }
  if (raw && typeof raw === 'object') {
    const rate = Number(raw.rate ?? raw.usdThb ?? raw.value);
    return {
      rate: Number.isFinite(rate) && rate > 0 ? rate : 34,
      source: raw.source || 'default',
      updatedAt: normalizeDateValue(raw.updatedAt),
    };
  }
  return { rate: 34, source: 'default', updatedAt: null };
}

function showModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.remove('hidden');
  modalEl.classList.add('flex');
  document.body.classList.add('overflow-hidden');
}

function hideModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add('hidden');
  modalEl.classList.remove('flex');
  const anyOpen =
    !els.stockModal()?.classList.contains('hidden') ||
    !els.fxModal()?.classList.contains('hidden') ||
    !els.deleteStockModal()?.classList.contains('hidden');
  if (!anyOpen) {
    document.body.classList.remove('overflow-hidden');
  }
}

function updatePriceHelperText() {
  const helper = els.priceHelperText();
  const source = els.stockPriceSource()?.value;
  if (!helper) return;
  if (source === US_PRICE_SOURCES.MANUAL) {
    helper.textContent = 'กรอกราคาหุ้นล่าสุด (USD) ด้วยตนเอง (ระบบจะไม่ดึงราคาจาก Yahoo Finance อัตโนมัติ)';
  } else {
    helper.textContent = 'สามารถใส่เป็น 0 แล้วกดอัปเดตราคาจาก Yahoo Finance ภายหลังได้';
  }
}

function setFormErrors(boxEl, errors = []) {
  if (!boxEl) return;
  if (!errors.length) {
    boxEl.innerHTML = '';
    boxEl.classList.add('hidden');
    return;
  }
  boxEl.innerHTML = `<ul class="mb-0 list-disc space-y-1 ps-4">${errors
    .map((err) => `<li>${escapeHtml(err)}</li>`)
    .join('')}</ul>`;
  boxEl.classList.remove('hidden');
}

function renderFxCard() {
  const { rate, source, updatedAt } = state.fxInfo;
  const displayEl = els.currentFxRateDisplay();
  const sourceBadgeEl = els.fxRateSourceBadge();
  const updatedEl = els.fxRateUpdatedAt();

  if (displayEl) {
    displayEl.textContent = formatFxRate(rate);
  }

  if (sourceBadgeEl) {
    const isYahoo = String(source).toLowerCase() === 'yahoo';
    const isManual = String(source).toLowerCase() === 'manual';
    sourceBadgeEl.textContent = isYahoo
      ? 'Yahoo Finance'
      : isManual
        ? 'กำหนดเอง (Manual)'
        : 'ค่าเริ่มต้น';
    sourceBadgeEl.className = isYahoo
      ? 'inline-flex items-center rounded-full bg-info-lighter px-2.5 py-0.5 text-xs font-semibold text-info'
      : isManual
        ? 'inline-flex items-center rounded-full bg-secondary-lighter px-2.5 py-0.5 text-xs font-semibold text-secondary'
        : 'inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-subtle';
  }

  if (updatedEl) {
    updatedEl.textContent = updatedAt
      ? `อัปเดตล่าสุด: ${formatDateTH(updatedAt)}`
      : 'อัปเดตล่าสุด: ยังไม่ได้ซิงก์';
  }
}

function populatePlatformFilter() {
  const select = els.filterPlatform();
  if (!select) return;

  const platforms = [
    ...new Set(state.stocks.map((s) => (s.platform || '').trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));

  const prev = state.filterPlatform;
  select.innerHTML =
    '<option value="ALL">ทุกแพลตฟอร์ม</option>' +
    platforms
      .map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`)
      .join('');

  if (prev !== 'ALL' && platforms.includes(prev)) {
    select.value = prev;
  } else {
    state.filterPlatform = 'ALL';
    select.value = 'ALL';
  }
}

function getFilteredStocks() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.stocks.filter((s) => {
    if (state.filterSubtype !== 'ALL' && s.assetSubtype !== state.filterSubtype) {
      return false;
    }
    if (state.filterPlatform !== 'ALL' && (s.platform || '') !== state.filterPlatform) {
      return false;
    }
    if (!q) return true;
    const ticker = (s.ticker || '').toLowerCase();
    const name = (s.name || '').toLowerCase();
    const platform = (s.platform || '').toLowerCase();
    return ticker.includes(q) || name.includes(q) || platform.includes(q);
  });
}

function renderStocksTable() {
  const loadingEl = els.stocksLoading();
  const emptyEl = els.stocksEmptyState();
  const tableWrapper = els.stocksTableWrapper();
  const tbody = els.stocksTableBody();
  const badge = els.stockCountBadge();

  loadingEl?.classList.add('hidden');
  if (badge) {
    badge.textContent = `${state.stocks.length} รายการ`;
  }

  if (state.stocks.length === 0) {
    emptyEl?.classList.remove('hidden');
    emptyEl?.classList.add('flex');
    tableWrapper?.classList.add('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  emptyEl?.classList.remove('flex');
  tableWrapper?.classList.remove('hidden');

  const rows = getFilteredStocks();
  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="py-10 text-center text-sm text-subtle">
          ไม่พบหุ้นสหรัฐฯ ที่ตรงกับเงื่อนไขการค้นหา
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows
    .map((stock) => {
      const isManual = stock.priceSource === US_PRICE_SOURCES.MANUAL;
      const isEtf = stock.assetSubtype === US_ASSET_SUBTYPES.ETF;
      const isSyncing = state.syncingIds.has(stock.id) || state.syncingAll;
      const priceVal = Number(stock.currentPriceUsd || 0);
      const updatedIso = normalizeDateValue(stock.priceUpdatedAt);
      const updatedLabel = updatedIso ? formatDateTH(updatedIso) : '-';
      const txHref = `us-transactions.html?ticker=${encodeURIComponent(stock.ticker || '')}`;

      const subtypeLabel =
        US_ASSET_SUBTYPE_LABELS[stock.assetSubtype] || stock.assetSubtype || 'หุ้นรายตัว';
      const subtypeBadge = isEtf
        ? `<span class="inline-flex items-center rounded-full bg-warning-lighter px-2.5 py-1 text-xs font-semibold text-warning-dark">${escapeHtml(subtypeLabel)}</span>`
        : `<span class="inline-flex items-center rounded-full bg-primary-lighter px-2.5 py-1 text-xs font-semibold text-primary">${escapeHtml(subtypeLabel)}</span>`;

      const sourceBadge = isManual
        ? `<span class="inline-flex items-center rounded-full bg-secondary-lighter px-2.5 py-1 text-xs font-semibold text-secondary">กรอกเอง</span>`
        : `<span class="inline-flex items-center rounded-full bg-info-lighter px-2.5 py-1 text-xs font-semibold text-info">Yahoo Finance</span>`;

      const refreshBtn = isManual
        ? ''
        : `
          <button
            type="button"
            data-action="refresh-price"
            data-id="${escapeHtml(stock.id)}"
            class="inline-flex size-8 items-center justify-center rounded-lg bg-info-lighter text-info transition hover:bg-info hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            title="อัปเดตราคาจาก Yahoo Finance"
            aria-label="อัปเดตราคาสำหรับ ${escapeHtml(stock.ticker)}"
            ${isSyncing ? 'disabled' : ''}
          >
            <svg
              class="${isSyncing ? 'animate-spin' : ''}"
              xmlns="http://www.w3.org/2000/svg"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
              <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
              <path d="M16 16h5v5" />
            </svg>
          </button>
        `;

      return `
        <tr class="transition hover:bg-subtle/60">
          <td class="py-3.5 pe-4 whitespace-nowrap">
            <a
              href="${txHref}"
              class="font-semibold text-primary hover:underline"
              title="ดูรายการซื้อ/ขายของ ${escapeHtml(stock.ticker)}"
            >
              ${escapeHtml(stock.ticker)}
            </a>
          </td>
          <td class="px-4 py-3.5 text-default">
            ${stock.name ? escapeHtml(stock.name) : '<span class="text-subtle">-</span>'}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap">
            ${subtypeBadge}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap text-muted">
            ${stock.platform ? escapeHtml(stock.platform) : '<span class="text-subtle">-</span>'}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap">
            ${sourceBadge}
          </td>
          <td class="px-4 py-3.5 text-end font-semibold whitespace-nowrap tabular-nums ${priceVal > 0 ? 'text-default' : 'text-subtle'}">
            ${priceVal > 0 ? escapeHtml(formatStockPrice(priceVal)) : '$0.00'}
          </td>
          <td class="px-4 py-3.5 text-xs whitespace-nowrap text-subtle">
            ${escapeHtml(updatedLabel)}
          </td>
          <td class="py-3.5 ps-4 whitespace-nowrap">
            <div class="flex items-center justify-end gap-1.5">
              ${refreshBtn}
              <button
                type="button"
                data-action="edit"
                data-id="${escapeHtml(stock.id)}"
                class="inline-flex size-8 items-center justify-center rounded-lg bg-primary-lighter text-primary transition hover:bg-primary hover:text-white"
                title="แก้ไขหุ้นสหรัฐฯ"
                aria-label="แก้ไข ${escapeHtml(stock.ticker)}"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
                  <path d="m15 5 4 4" />
                </svg>
              </button>
              <button
                type="button"
                data-action="delete"
                data-id="${escapeHtml(stock.id)}"
                class="inline-flex size-8 items-center justify-center rounded-lg bg-danger-lighter text-danger transition hover:bg-danger hover:text-white"
                title="ลบหุ้นสหรัฐฯ"
                aria-label="ลบ ${escapeHtml(stock.ticker)}"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 6h18" />
                  <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                  <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                </svg>
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

/* ---------- Ticker Metadata Lookup ---------- */

function setTickerLookupLoading(loading) {
  state.lookupLoading = loading;
  const btn = els.lookupTickerBtn();
  const icon = els.lookupTickerIcon();
  const spinner = els.lookupTickerSpinner();
  const label = els.lookupTickerLabel();

  if (btn) btn.disabled = loading;
  icon?.classList.toggle('hidden', loading);
  spinner?.classList.toggle('hidden', !loading);
  if (label) label.textContent = loading ? 'กำลังตรวจสอบ...' : 'ตรวจสอบข้อมูล';
}

function clearTickerLookupState() {
  state.lastLookupMeta = null;
  els.tickerLookupPreview()?.classList.add('hidden');
  const errEl = els.tickerLookupError();
  if (errEl) {
    errEl.textContent = '';
    errEl.classList.add('hidden');
  }
}

function applyLookupMetadataToForm(meta) {
  if (!meta) return;
  if (meta.ticker && els.stockTicker()) {
    els.stockTicker().value = meta.ticker;
  }
  if (meta.assetSubtype && els.stockSubtype()) {
    els.stockSubtype().value =
      meta.assetSubtype === US_ASSET_SUBTYPES.ETF
        ? US_ASSET_SUBTYPES.ETF
        : US_ASSET_SUBTYPES.STOCK;
  }
  if (meta.name && els.stockName()) {
    els.stockName().value = meta.name;
  }
  if (
    typeof meta.priceUsd === 'number' &&
    Number.isFinite(meta.priceUsd) &&
    meta.priceUsd > 0 &&
    els.stockCurrentPriceUsd()
  ) {
    els.stockCurrentPriceUsd().value = Number(meta.priceUsd.toFixed(4)).toString();
  }
}

function renderTickerLookupPreview(meta, isEditMode) {
  const previewEl = els.tickerLookupPreview();
  const metaLineEl = els.tickerLookupMetaLine();
  const subtypeBadgeEl = els.tickerLookupSubtypeBadge();
  const nameEl = els.tickerLookupName();
  const priceEl = els.tickerLookupPrice();
  const autoNoteEl = els.tickerLookupAutoFilledNote();
  const applyBtn = els.applyTickerLookupBtn();

  if (!previewEl || !meta) return;

  const metaParts = [meta.ticker, meta.exchange, meta.currency].filter(Boolean);
  if (metaLineEl) {
    metaLineEl.textContent = metaParts.join(' • ');
  }

  const isEtf = meta.assetSubtype === US_ASSET_SUBTYPES.ETF;
  const subtypeLabel =
    US_ASSET_SUBTYPE_LABELS[meta.assetSubtype] || meta.assetSubtype || 'หุ้นรายตัว';
  if (subtypeBadgeEl) {
    subtypeBadgeEl.textContent = subtypeLabel;
    subtypeBadgeEl.className = isEtf
      ? 'inline-flex items-center rounded-full bg-warning-lighter px-2.5 py-0.5 text-xs font-semibold text-warning-dark'
      : 'inline-flex items-center rounded-full bg-primary-lighter px-2.5 py-0.5 text-xs font-semibold text-primary';
  }

  if (nameEl) {
    nameEl.textContent = meta.name || meta.ticker;
  }

  if (priceEl) {
    priceEl.textContent =
      Number(meta.priceUsd) > 0 ? formatStockPrice(meta.priceUsd) : 'ไม่พบราคา';
  }

  if (isEditMode) {
    if (autoNoteEl) {
      autoNoteEl.textContent = 'กดปุ่มเพื่ออัปเดตชื่อ ประเภท และราคาล่าสุดลงฟอร์ม';
    }
    applyBtn?.classList.remove('hidden');
  } else {
    if (autoNoteEl) {
      autoNoteEl.textContent = 'เติมข้อมูลตั้งต้นลงฟอร์มแล้ว สามารถแก้ไขต่อได้ก่อนบันทึก';
    }
    applyBtn?.classList.add('hidden');
  }

  previewEl.classList.remove('hidden');
}

async function handleTickerLookup() {
  if (state.lookupLoading) return;

  const rawTicker = (els.stockTicker()?.value || '').trim().toUpperCase();
  clearTickerLookupState();

  if (!rawTicker) {
    const errEl = els.tickerLookupError();
    if (errEl) {
      errEl.textContent = 'กรุณากรอกชื่อย่อหุ้นสหรัฐฯ (Ticker) ก่อนกดตรวจสอบข้อมูล';
      errEl.classList.remove('hidden');
    }
    els.stockTicker()?.focus();
    return;
  }

  if (els.stockTicker()) {
    els.stockTicker().value = rawTicker;
  }

  setTickerLookupLoading(true);
  try {
    const meta = await fetchUsStockMetadata(rawTicker);
    state.lastLookupMeta = meta;

    const isEditMode = Boolean((els.stockId()?.value || '').trim());
    if (!isEditMode) {
      applyLookupMetadataToForm(meta);
    }
    renderTickerLookupPreview(meta, isEditMode);
  } catch (err) {
    console.error('[us-stocks] ticker lookup error:', err);
    const errEl = els.tickerLookupError();
    if (errEl) {
      errEl.textContent =
        err?.message || `ไม่พบข้อมูลหุ้น ${rawTicker} บน Yahoo Finance`;
      errEl.classList.remove('hidden');
    }
  } finally {
    setTickerLookupLoading(false);
  }
}

/* ---------- Modals ---------- */

function openStockModal(stock = null) {
  const form = els.stockForm();
  if (!form) return;
  form.reset();
  setFormErrors(els.stockFormErrors(), []);
  clearTickerLookupState();
  setTickerLookupLoading(false);

  const isEdit = Boolean(stock);
  els.stockModalTitle().textContent = isEdit ? 'แก้ไขข้อมูลหุ้นสหรัฐฯ' : 'เพิ่มหุ้นสหรัฐฯ ใหม่';
  els.saveStockBtn().textContent = isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มหุ้นสหรัฐฯ';

  if (isEdit) {
    els.stockId().value = stock.id || '';
    els.stockTicker().value = stock.ticker || '';
    els.stockName().value = stock.name || '';
    els.stockSubtype().value =
      stock.assetSubtype === US_ASSET_SUBTYPES.ETF
        ? US_ASSET_SUBTYPES.ETF
        : US_ASSET_SUBTYPES.STOCK;
    els.stockPlatform().value = stock.platform || '';
    els.stockPriceSource().value =
      stock.priceSource === US_PRICE_SOURCES.MANUAL
        ? US_PRICE_SOURCES.MANUAL
        : US_PRICE_SOURCES.YAHOO;
    els.stockCurrentPriceUsd().value =
      stock.currentPriceUsd !== undefined && stock.currentPriceUsd !== null
        ? String(stock.currentPriceUsd)
        : '0';
  } else {
    els.stockId().value = '';
    els.stockSubtype().value = US_ASSET_SUBTYPES.STOCK;
    els.stockPriceSource().value = US_PRICE_SOURCES.YAHOO;
    els.stockCurrentPriceUsd().value = '0';
  }

  updatePriceHelperText();
  showModal(els.stockModal());
  els.stockTicker()?.focus();
}

function closeStockModal() {
  hideModal(els.stockModal());
  setFormErrors(els.stockFormErrors(), []);
  clearTickerLookupState();
  setTickerLookupLoading(false);
}

function openFxModal() {
  setFormErrors(els.fxFormErrors(), []);
  els.fxRateInput().value = state.fxInfo.rate ? String(state.fxInfo.rate) : '';
  showModal(els.fxModal());
  els.fxRateInput()?.focus();
}

function closeFxModal() {
  hideModal(els.fxModal());
  setFormErrors(els.fxFormErrors(), []);
}

function openDeleteModal(stock) {
  state.pendingDeleteStock = stock;
  const targetName = stock.name ? `${stock.ticker} (${stock.name})` : stock.ticker;
  els.deleteStockTargetName().textContent = targetName;
  showModal(els.deleteStockModal());
}

function closeDeleteModal() {
  state.pendingDeleteStock = null;
  hideModal(els.deleteStockModal());
}

/* ---------- Data Loading & Actions ---------- */

async function loadAllData({ showSpinner = false } = {}) {
  if (showSpinner) {
    els.stocksLoading()?.classList.remove('hidden');
    els.stocksTableWrapper()?.classList.add('hidden');
    els.stocksEmptyState()?.classList.add('hidden');
  }

  try {
    const [stocks, fxRaw] = await Promise.all([
      getAllUsStocks(),
      getUsdThbRate().catch(() => null),
    ]);

    state.stocks = [...(stocks || [])].sort((a, b) =>
      (a.ticker || '').localeCompare(b.ticker || '', 'en', { sensitivity: 'base' }),
    );
    state.fxInfo = normalizeFxResult(fxRaw);

    renderFxCard();
    populatePlatformFilter();
    renderStocksTable();
  } catch (err) {
    console.error('[us-stocks] load error:', err);
    els.stocksLoading()?.classList.add('hidden');
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลหุ้นสหรัฐฯ ได้', 'error');
  }
}

async function handleStockFormSubmit(event) {
  event.preventDefault();
  setFormErrors(els.stockFormErrors(), []);

  const id = els.stockId().value.trim();
  const rawPrice = els.stockCurrentPriceUsd().value.trim();
  const payload = {
    ticker: els.stockTicker().value.trim().toUpperCase(),
    name: els.stockName().value.trim(),
    assetSubtype: els.stockSubtype().value || US_ASSET_SUBTYPES.STOCK,
    platform: els.stockPlatform().value.trim(),
    priceSource: els.stockPriceSource().value || US_PRICE_SOURCES.YAHOO,
    currentPriceUsd: rawPrice === '' ? 0 : Number(rawPrice),
  };

  const validation = validateUsStockInput(payload);
  const errors = Array.isArray(validation?.errors) ? [...validation.errors] : [];

  if (payload.ticker) {
    const duplicate = state.stocks.find(
      (s) => s.id !== id && (s.ticker || '').trim().toUpperCase() === payload.ticker,
    );
    if (duplicate) {
      errors.push(`มีหุ้น "${payload.ticker}" อยู่ในระบบแล้ว`);
    }
  }

  if (!validation?.valid || errors.length > 0) {
    setFormErrors(
      els.stockFormErrors(),
      errors.length > 0 ? errors : ['กรุณาตรวจสอบข้อมูลที่กรอกให้ถูกต้อง'],
    );
    return;
  }

  const saveBtn = els.saveStockBtn();
  const originalLabel = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = 'กำลังบันทึก...';

  try {
    if (id) {
      await updateUsStock(id, payload);
      showToast(`บันทึกการแก้ไข ${payload.ticker} เรียบร้อยแล้ว`, 'success');
    } else {
      await createUsStock(payload);
      showToast(`เพิ่มหุ้น ${payload.ticker} เรียบร้อยแล้ว`, 'success');
    }
    closeStockModal();
    await loadAllData();
  } catch (err) {
    console.error('[us-stocks] save error:', err);
    const msg = err?.message || 'ไม่สามารถบันทึกข้อมูลหุ้นสหรัฐฯ ได้';
    setFormErrors(els.stockFormErrors(), [msg]);
    showToast(msg, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalLabel;
  }
}

async function handleFxFormSubmit(event) {
  event.preventDefault();
  setFormErrors(els.fxFormErrors(), []);

  const rate = Number(els.fxRateInput().value);
  if (!Number.isFinite(rate) || rate <= 0) {
    setFormErrors(els.fxFormErrors(), ['กรุณาระบุอัตราแลกเปลี่ยน USD/THB ที่มากกว่า 0']);
    return;
  }

  const saveBtn = els.saveFxBtn();
  const originalLabel = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = 'กำลังบันทึก...';

  try {
    const saved = await saveUsdThbRate(rate, 'manual');
    state.fxInfo = normalizeFxResult(saved ?? { rate, source: 'manual', updatedAt: new Date() });
    renderFxCard();
    closeFxModal();
    showToast(`บันทึกอัตราแลกเปลี่ยน USD/THB = ${formatFxRate(rate)} แล้ว`, 'success');
  } catch (err) {
    console.error('[us-stocks] save fx error:', err);
    const msg = err?.message || 'ไม่สามารถบันทึกอัตราแลกเปลี่ยนได้';
    setFormErrors(els.fxFormErrors(), [msg]);
    showToast(msg, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalLabel;
  }
}

async function handleSyncFx() {
  if (state.syncingFx) return;
  state.syncingFx = true;

  const btn = els.syncFxBtn();
  const icon = els.syncFxIcon();
  const label = els.syncFxLabel();
  const originalLabel = label?.textContent || 'ดึงเรทจาก Yahoo';

  if (btn) btn.disabled = true;
  icon?.classList.add('animate-spin');
  if (label) label.textContent = 'กำลังดึงเรท...';

  try {
    const result = await syncUsdThbRate();
    state.fxInfo = normalizeFxResult(result);
    renderFxCard();
    showToast(
      `อัปเดตเรท USD/THB สำเร็จ (${formatFxRate(state.fxInfo.rate)})`,
      'success',
    );
  } catch (err) {
    console.error('[us-stocks] sync fx error:', err);
    showToast(err?.message || 'ไม่สามารถดึงเรท USD/THB จาก Yahoo ได้', 'error');
  } finally {
    state.syncingFx = false;
    if (btn) btn.disabled = false;
    icon?.classList.remove('animate-spin');
    if (label) label.textContent = originalLabel;
  }
}

async function handleConfirmDelete() {
  const stock = state.pendingDeleteStock;
  if (!stock) return;

  const confirmBtn = els.confirmDeleteStockBtn();
  const originalLabel = confirmBtn.textContent;
  confirmBtn.disabled = true;
  confirmBtn.textContent = 'กำลังลบ...';

  try {
    await deleteUsStock(stock.id);
    showToast(`ลบหุ้น ${stock.ticker} เรียบร้อยแล้ว`, 'success');
    closeDeleteModal();
    await loadAllData();
  } catch (err) {
    console.error('[us-stocks] delete error:', err);
    showToast(err?.message || 'ไม่สามารถลบหุ้นสหรัฐฯ ได้', 'error');
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = originalLabel;
  }
}

async function handleSinglePriceSync(stock) {
  if (state.syncingIds.has(stock.id) || state.syncingAll) return;

  state.syncingIds.add(stock.id);
  renderStocksTable();

  try {
    const result = await syncSingleUsStockPrice(stock);
    const price =
      typeof result === 'number'
        ? result
        : result?.priceUsd ?? result?.currentPriceUsd ?? result?.price;
    const priceText =
      typeof price === 'number' && Number.isFinite(price)
        ? ` (${formatStockPrice(price)})`
        : '';
    showToast(`อัปเดตราคา ${stock.ticker} สำเร็จ${priceText}`, 'success');
    await loadAllData();
  } catch (err) {
    console.error(`[us-stocks] sync single price error (${stock.ticker}):`, err);
    showToast(err?.message || `ไม่สามารถอัปเดตราคาของ ${stock.ticker} ได้`, 'error');
  } finally {
    state.syncingIds.delete(stock.id);
    renderStocksTable();
  }
}

function summarizeBulkSyncResult(result) {
  if (!result || typeof result !== 'object') {
    return { updatedCount: 0, failedCount: 0, skippedCount: 0 };
  }
  const updatedCount = Array.isArray(result.updated)
    ? result.updated.length
    : Number(result.updatedCount ?? result.updated ?? 0);
  const failedCount = Array.isArray(result.failed)
    ? result.failed.length
    : Number.isFinite(Number(result.failed))
      ? Number(result.failed)
      : Array.isArray(result.errors)
        ? result.errors.length
        : result.errors && typeof result.errors === 'object'
          ? Object.keys(result.errors).length
          : Number(result.failedCount ?? 0);
  const skippedCount = Array.isArray(result.skipped)
    ? result.skipped.length
    : Number(result.skippedCount ?? result.skipped ?? 0);

  return { updatedCount, failedCount, skippedCount };
}

async function handleBulkPriceSync() {
  if (state.syncingAll) return;

  const yahooStocks = state.stocks.filter(
    (s) => s.priceSource !== US_PRICE_SOURCES.MANUAL,
  );
  if (yahooStocks.length === 0) {
    showToast('ไม่มีหุ้นที่ตั้งค่าดึงราคาอัตโนมัติจาก Yahoo Finance', 'info');
    return;
  }

  state.syncingAll = true;
  const btn = els.syncAllPricesBtn();
  const icon = els.syncAllPricesIcon();
  const label = els.syncAllPricesLabel();
  const originalLabel = label?.textContent || 'อัปเดตราคาหุ้นทั้งหมด';

  if (btn) btn.disabled = true;
  icon?.classList.add('animate-spin');
  if (label) label.textContent = 'กำลังอัปเดตราคา...';
  renderStocksTable();

  try {
    const result = await syncAllUsStockPrices(state.stocks);
    const { updatedCount, failedCount, skippedCount } = summarizeBulkSyncResult(result);

    if (failedCount > 0 && updatedCount === 0) {
      showToast(`ไม่สามารถอัปเดตราคาหุ้นได้ (${failedCount} รายการล้มเหลว)`, 'error');
    } else if (failedCount > 0) {
      showToast(
        `อัปเดตราคาสำเร็จ ${updatedCount} รายการ, ล้มเหลว ${failedCount} รายการ`,
        'warning',
      );
    } else {
      const skippedSuffix = skippedCount > 0 ? ` (ข้ามแบบกรอกเอง ${skippedCount})` : '';
      showToast(`อัปเดตราคาหุ้นสำเร็จ ${updatedCount} รายการ${skippedSuffix}`, 'success');
    }

    await loadAllData();
  } catch (err) {
    console.error('[us-stocks] bulk sync error:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดระหว่างอัปเดตราคาหุ้น', 'error');
  } finally {
    state.syncingAll = false;
    if (btn) btn.disabled = false;
    icon?.classList.remove('animate-spin');
    if (label) label.textContent = originalLabel;
    renderStocksTable();
  }
}

/* ---------- Events & Boot ---------- */

function bindEvents() {
  if (state.initialized) return;
  state.initialized = true;

  els.openAddStockBtn()?.addEventListener('click', () => openStockModal(null));
  document.querySelectorAll('[data-open-add-stock]').forEach((btn) => {
    btn.addEventListener('click', () => openStockModal(null));
  });

  els.syncAllPricesBtn()?.addEventListener('click', handleBulkPriceSync);
  els.syncFxBtn()?.addEventListener('click', handleSyncFx);
  els.editFxBtn()?.addEventListener('click', openFxModal);

  els.searchStockInput()?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    renderStocksTable();
  });

  els.filterSubtype()?.addEventListener('change', (e) => {
    state.filterSubtype = e.target.value || 'ALL';
    renderStocksTable();
  });

  els.filterPlatform()?.addEventListener('change', (e) => {
    state.filterPlatform = e.target.value || 'ALL';
    renderStocksTable();
  });

  els.stockPriceSource()?.addEventListener('change', updatePriceHelperText);
  els.lookupTickerBtn()?.addEventListener('click', handleTickerLookup);
  els.stockTicker()?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleTickerLookup();
    }
  });
  els.stockTicker()?.addEventListener('input', () => {
    if (
      state.lastLookupMeta ||
      !els.tickerLookupPreview()?.classList.contains('hidden') ||
      !els.tickerLookupError()?.classList.contains('hidden')
    ) {
      clearTickerLookupState();
    }
  });
  els.applyTickerLookupBtn()?.addEventListener('click', () => {
    if (!state.lastLookupMeta) return;
    applyLookupMetadataToForm(state.lastLookupMeta);
    showToast(
      `อัปเดตข้อมูล ${state.lastLookupMeta.ticker} ลงฟอร์มแล้ว`,
      'success',
    );
  });
  els.stockForm()?.addEventListener('submit', handleStockFormSubmit);
  els.fxForm()?.addEventListener('submit', handleFxFormSubmit);

  els.closeStockModalBtn()?.addEventListener('click', closeStockModal);
  els.cancelStockModalBtn()?.addEventListener('click', closeStockModal);
  els.stockModal()?.addEventListener('click', (e) => {
    if (e.target === els.stockModal()) closeStockModal();
  });

  els.closeFxModalBtn()?.addEventListener('click', closeFxModal);
  els.cancelFxModalBtn()?.addEventListener('click', closeFxModal);
  els.fxModal()?.addEventListener('click', (e) => {
    if (e.target === els.fxModal()) closeFxModal();
  });

  els.cancelDeleteStockBtn()?.addEventListener('click', closeDeleteModal);
  els.confirmDeleteStockBtn()?.addEventListener('click', handleConfirmDelete);
  els.deleteStockModal()?.addEventListener('click', (e) => {
    if (e.target === els.deleteStockModal()) closeDeleteModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.deleteStockModal()?.classList.contains('hidden')) {
      closeDeleteModal();
    } else if (!els.fxModal()?.classList.contains('hidden')) {
      closeFxModal();
    } else if (!els.stockModal()?.classList.contains('hidden')) {
      closeStockModal();
    }
  });

  els.stocksTableBody()?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const stock = state.stocks.find((s) => s.id === id);
    if (!stock) return;

    if (action === 'edit') {
      openStockModal(stock);
    } else if (action === 'delete') {
      openDeleteModal(stock);
    } else if (action === 'refresh-price') {
      handleSinglePriceSync(stock);
    }
  });
}

requireAuth(async () => {
  els.authLoading()?.classList.add('hidden');
  bindEvents();
  await loadAllData({ showSpinner: true });
});
