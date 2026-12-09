import { requireAuth } from './auth.js';
import { getAllFunds, createFund, updateFund, deleteFund } from './services/funds.service.js';
import { validateFundInput, PRICE_SOURCES } from './dto/fund.dto.js';
import { syncAllFundNavs, syncSingleFundNav, isNavApiConfigured } from './services/nav.service.js';
import { formatNav, formatDateTH, showToast, escapeHtml } from './utils/format.js';

const state = {
  funds: [],
  searchQuery: '',
  syncingAll: false,
  syncingIds: new Set(),
  pendingDeleteFund: null,
  initialized: false,
};

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  navApiNotice: () => document.getElementById('navApiNotice'),
  openAddFundBtn: () => document.getElementById('openAddFundBtn'),
  syncAllNavBtn: () => document.getElementById('syncAllNavBtn'),
  syncAllNavIcon: () => document.getElementById('syncAllNavIcon'),
  syncAllNavLabel: () => document.getElementById('syncAllNavLabel'),
  fundCountBadge: () => document.getElementById('fundCountBadge'),
  searchFundInput: () => document.getElementById('searchFundInput'),
  fundsLoading: () => document.getElementById('fundsLoading'),
  fundsEmptyState: () => document.getElementById('fundsEmptyState'),
  fundsTableWrapper: () => document.getElementById('fundsTableWrapper'),
  fundsTableBody: () => document.getElementById('fundsTableBody'),
  // Add/Edit Modal
  fundModal: () => document.getElementById('fundModal'),
  fundModalTitle: () => document.getElementById('fundModalTitle'),
  closeFundModalBtn: () => document.getElementById('closeFundModalBtn'),
  cancelFundModalBtn: () => document.getElementById('cancelFundModalBtn'),
  saveFundBtn: () => document.getElementById('saveFundBtn'),
  fundForm: () => document.getElementById('fundForm'),
  fundFormErrors: () => document.getElementById('fundFormErrors'),
  fundId: () => document.getElementById('fundId'),
  fundTicker: () => document.getElementById('fundTicker'),
  fundName: () => document.getElementById('fundName'),
  fundPlatform: () => document.getElementById('fundPlatform'),
  fundPriceSource: () => document.getElementById('fundPriceSource'),
  fundCurrentNav: () => document.getElementById('fundCurrentNav'),
  navHelperText: () => document.getElementById('navHelperText'),
  // Delete Modal
  deleteFundModal: () => document.getElementById('deleteFundModal'),
  deleteFundTargetName: () => document.getElementById('deleteFundTargetName'),
  cancelDeleteFundBtn: () => document.getElementById('cancelDeleteFundBtn'),
  confirmDeleteFundBtn: () => document.getElementById('confirmDeleteFundBtn'),
};

function normalizeDateValue(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (typeof value.seconds === 'number') return new Date(value.seconds * 1000).toISOString();
  return null;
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
    !els.fundModal()?.classList.contains('hidden') ||
    !els.deleteFundModal()?.classList.contains('hidden');
  if (!anyOpen) {
    document.body.classList.remove('overflow-hidden');
  }
}

function updateNavHelperText() {
  const helper = els.navHelperText();
  const source = els.fundPriceSource()?.value;
  if (!helper) return;
  if (source === PRICE_SOURCES.MANUAL) {
    helper.textContent = 'กรอกราคา NAV ล่าสุดด้วยตนเอง (ระบบจะไม่ดึงราคาจาก Settrade อัตโนมัติ)';
  } else {
    helper.textContent = 'สามารถใส่เป็น 0 แล้วกดอัปเดตราคา NAV จาก Settrade ภายหลังได้';
  }
}

function setFormErrors(errors = []) {
  const box = els.fundFormErrors();
  if (!box) return;
  if (!errors.length) {
    box.innerHTML = '';
    box.classList.add('hidden');
    return;
  }
  box.innerHTML = `<ul class="mb-0 list-disc space-y-1 ps-4">${errors
    .map((err) => `<li>${escapeHtml(err)}</li>`)
    .join('')}</ul>`;
  box.classList.remove('hidden');
}

function openFundModal(fund = null) {
  const form = els.fundForm();
  if (!form) return;
  form.reset();
  setFormErrors([]);

  const isEdit = Boolean(fund);
  els.fundModalTitle().textContent = isEdit ? 'แก้ไขข้อมูลกองทุน' : 'เพิ่มกองทุนใหม่';
  els.saveFundBtn().textContent = isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มกองทุน';

  if (isEdit) {
    els.fundId().value = fund.id || '';
    els.fundTicker().value = fund.ticker || '';
    els.fundName().value = fund.name || '';
    els.fundPlatform().value = fund.platform || '';
    els.fundPriceSource().value =
      fund.priceSource === PRICE_SOURCES.MANUAL ? PRICE_SOURCES.MANUAL : PRICE_SOURCES.SETTRADE;
    els.fundCurrentNav().value =
      fund.currentNav !== undefined && fund.currentNav !== null ? String(fund.currentNav) : '0';
  } else {
    els.fundId().value = '';
    els.fundPriceSource().value = PRICE_SOURCES.SETTRADE;
    els.fundCurrentNav().value = '0';
  }

  updateNavHelperText();
  showModal(els.fundModal());
  els.fundTicker()?.focus();
}

function closeFundModal() {
  hideModal(els.fundModal());
  setFormErrors([]);
}

function openDeleteModal(fund) {
  state.pendingDeleteFund = fund;
  const targetName = fund.name ? `${fund.ticker} (${fund.name})` : fund.ticker;
  els.deleteFundTargetName().textContent = targetName;
  showModal(els.deleteFundModal());
}

function closeDeleteModal() {
  state.pendingDeleteFund = null;
  hideModal(els.deleteFundModal());
}

function updateNavNoticeVisibility() {
  const notice = els.navApiNotice();
  if (!notice) return;
  if (isNavApiConfigured()) {
    notice.classList.add('hidden');
  } else {
    notice.classList.remove('hidden');
  }
}

function getFilteredFunds() {
  const q = state.searchQuery.trim().toLowerCase();
  if (!q) return state.funds;
  return state.funds.filter((f) => {
    const ticker = (f.ticker || '').toLowerCase();
    const name = (f.name || '').toLowerCase();
    const platform = (f.platform || '').toLowerCase();
    return ticker.includes(q) || name.includes(q) || platform.includes(q);
  });
}

function renderFundsTable() {
  const loadingEl = els.fundsLoading();
  const emptyEl = els.fundsEmptyState();
  const tableWrapper = els.fundsTableWrapper();
  const tbody = els.fundsTableBody();
  const badge = els.fundCountBadge();

  loadingEl?.classList.add('hidden');
  if (badge) {
    badge.textContent = `${state.funds.length} กองทุน`;
  }

  if (state.funds.length === 0) {
    emptyEl?.classList.remove('hidden');
    emptyEl?.classList.add('flex');
    tableWrapper?.classList.add('hidden');
    return;
  }

  emptyEl?.classList.add('hidden');
  emptyEl?.classList.remove('flex');
  tableWrapper?.classList.remove('hidden');

  const rows = getFilteredFunds();
  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="py-10 text-center text-sm text-subtle">
          ไม่พบกองทุนที่ตรงกับคำค้นหา "${escapeHtml(state.searchQuery.trim())}"
        </td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = rows
    .map((fund) => {
      const isManual = fund.priceSource === PRICE_SOURCES.MANUAL;
      const isSyncing = state.syncingIds.has(fund.id) || state.syncingAll;
      const navValue = Number(fund.currentNav || 0);
      const updatedIso = normalizeDateValue(fund.navUpdatedAt);
      const updatedLabel = updatedIso ? formatDateTH(updatedIso) : '-';
      const txHref = `transactions.html?ticker=${encodeURIComponent(fund.ticker || '')}`;

      const sourceBadge = isManual
        ? `<span class="inline-flex items-center rounded-full bg-secondary-lighter px-2.5 py-1 text-xs font-semibold text-secondary">กรอกเอง</span>`
        : `<span class="inline-flex items-center rounded-full bg-info-lighter px-2.5 py-1 text-xs font-semibold text-info">Settrade อัตโนมัติ</span>`;

      const refreshBtn = isManual
        ? ''
        : `
          <button
            type="button"
            data-action="refresh-nav"
            data-id="${escapeHtml(fund.id)}"
            class="inline-flex size-8 items-center justify-center rounded-lg bg-info-lighter text-info transition hover:bg-info hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            title="อัปเดต NAV จาก Settrade"
            aria-label="อัปเดต NAV สำหรับ ${escapeHtml(fund.ticker)}"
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
              title="ดูรายการซื้อ/ขายของ ${escapeHtml(fund.ticker)}"
            >
              ${escapeHtml(fund.ticker)}
            </a>
          </td>
          <td class="px-4 py-3.5 text-default">
            ${fund.name ? escapeHtml(fund.name) : '<span class="text-subtle">-</span>'}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap text-muted">
            ${fund.platform ? escapeHtml(fund.platform) : '<span class="text-subtle">-</span>'}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap">
            ${sourceBadge}
          </td>
          <td class="px-4 py-3.5 text-end font-semibold whitespace-nowrap tabular-nums ${navValue > 0 ? 'text-default' : 'text-subtle'}">
            ${navValue > 0 ? escapeHtml(formatNav(navValue)) : '0.0000'}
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
                data-id="${escapeHtml(fund.id)}"
                class="inline-flex size-8 items-center justify-center rounded-lg bg-primary-lighter text-primary transition hover:bg-primary hover:text-white"
                title="แก้ไขกองทุน"
                aria-label="แก้ไข ${escapeHtml(fund.ticker)}"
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
                data-id="${escapeHtml(fund.id)}"
                class="inline-flex size-8 items-center justify-center rounded-lg bg-danger-lighter text-danger transition hover:bg-danger hover:text-white"
                title="ลบกองทุน"
                aria-label="ลบ ${escapeHtml(fund.ticker)}"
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

async function loadFunds({ showSpinner = false } = {}) {
  if (showSpinner) {
    els.fundsLoading()?.classList.remove('hidden');
    els.fundsTableWrapper()?.classList.add('hidden');
    els.fundsEmptyState()?.classList.add('hidden');
  }

  try {
    const funds = await getAllFunds();
    state.funds = [...(funds || [])].sort((a, b) =>
      (a.ticker || '').localeCompare(b.ticker || '', 'en', { sensitivity: 'base' })
    );
    renderFundsTable();
  } catch (err) {
    console.error('Failed to load funds:', err);
    els.fundsLoading()?.classList.add('hidden');
    showToast(err?.message || 'ไม่สามารถโหลดรายชื่อกองทุนได้', 'error');
  }
}

async function handleFundFormSubmit(event) {
  event.preventDefault();
  setFormErrors([]);

  const id = els.fundId().value.trim();
  const rawNav = els.fundCurrentNav().value.trim();
  const payload = {
    ticker: els.fundTicker().value.trim(),
    name: els.fundName().value.trim(),
    platform: els.fundPlatform().value.trim(),
    priceSource: els.fundPriceSource().value || PRICE_SOURCES.SETTRADE,
    currentNav: rawNav === '' ? 0 : Number(rawNav),
  };

  const validation = validateFundInput(payload);
  const errors = Array.isArray(validation?.errors) ? [...validation.errors] : [];

  const normalizedTicker = payload.ticker.toUpperCase();
  if (normalizedTicker) {
    const duplicate = state.funds.find(
      (f) => f.id !== id && (f.ticker || '').trim().toUpperCase() === normalizedTicker
    );
    if (duplicate) {
      errors.push(`มีกองทุน "${payload.ticker}" อยู่ในระบบแล้ว`);
    }
  }

  if (!validation?.valid || errors.length > 0) {
    setFormErrors(errors.length > 0 ? errors : ['กรุณาตรวจสอบข้อมูลที่กรอกให้ถูกต้อง']);
    return;
  }

  const saveBtn = els.saveFundBtn();
  const originalLabel = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = 'กำลังบันทึก...';

  try {
    if (id) {
      await updateFund(id, payload);
      showToast(`บันทึกการแก้ไข ${payload.ticker} เรียบร้อยแล้ว`, 'success');
    } else {
      await createFund(payload);
      showToast(`เพิ่มกองทุน ${payload.ticker} เรียบร้อยแล้ว`, 'success');
    }
    closeFundModal();
    await loadFunds();
  } catch (err) {
    console.error('Failed to save fund:', err);
    const msg = err?.message || 'ไม่สามารถบันทึกข้อมูลกองทุนได้';
    setFormErrors([msg]);
    showToast(msg, 'error');
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = originalLabel;
  }
}

async function handleConfirmDelete() {
  const fund = state.pendingDeleteFund;
  if (!fund) return;

  const confirmBtn = els.confirmDeleteFundBtn();
  const originalLabel = confirmBtn.textContent;
  confirmBtn.disabled = true;
  confirmBtn.textContent = 'กำลังลบ...';

  try {
    await deleteFund(fund.id);
    showToast(`ลบกองทุน ${fund.ticker} เรียบร้อยแล้ว`, 'success');
    closeDeleteModal();
    await loadFunds();
  } catch (err) {
    console.error('Failed to delete fund:', err);
    showToast(err?.message || 'ไม่สามารถลบกองทุนได้', 'error');
  } finally {
    confirmBtn.disabled = false;
    confirmBtn.textContent = originalLabel;
  }
}

async function handleSingleNavSync(fund) {
  if (!isNavApiConfigured()) {
    updateNavNoticeVisibility();
    showToast('ยังไม่ได้ตั้งค่า VITE_NAV_API_URL กรุณาเชื่อมต่อ Google Apps Script ก่อน', 'warning');
    return;
  }

  if (state.syncingIds.has(fund.id) || state.syncingAll) return;

  state.syncingIds.add(fund.id);
  renderFundsTable();

  try {
    const result = await syncSingleFundNav(fund);
    const nav =
      typeof result === 'number'
        ? result
        : result?.nav ?? result?.currentNav ?? result?.data?.[fund.ticker];
    const navText = typeof nav === 'number' && !Number.isNaN(nav) ? ` (${formatNav(nav)})` : '';
    showToast(`อัปเดต NAV ของ ${fund.ticker} สำเร็จ${navText}`, 'success');
    await loadFunds();
  } catch (err) {
    console.error(`Failed to sync NAV for ${fund.ticker}:`, err);
    showToast(err?.message || `ไม่สามารถอัปเดต NAV ของ ${fund.ticker} ได้`, 'error');
  } finally {
    state.syncingIds.delete(fund.id);
    renderFundsTable();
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

async function handleBulkNavSync() {
  if (!isNavApiConfigured()) {
    updateNavNoticeVisibility();
    showToast('ยังไม่ได้ตั้งค่า VITE_NAV_API_URL กรุณาเชื่อมต่อ Google Apps Script ก่อน', 'warning');
    return;
  }

  const settradeFunds = state.funds.filter((f) => f.priceSource !== PRICE_SOURCES.MANUAL);
  if (settradeFunds.length === 0) {
    showToast('ไม่มีกองทุนที่ตั้งค่าดึงราคาอัตโนมัติจาก Settrade', 'info');
    return;
  }

  if (state.syncingAll) return;

  state.syncingAll = true;
  const btn = els.syncAllNavBtn();
  const icon = els.syncAllNavIcon();
  const label = els.syncAllNavLabel();
  const originalLabel = label?.textContent || 'อัปเดตราคา NAV จาก Settrade ทั้งหมด';

  if (btn) btn.disabled = true;
  icon?.classList.add('animate-spin');
  if (label) label.textContent = 'กำลังอัปเดตราคา NAV...';
  renderFundsTable();

  try {
    const result = await syncAllFundNavs(state.funds);
    const { updatedCount, failedCount, skippedCount } = summarizeBulkSyncResult(result);

    if (failedCount > 0 && updatedCount === 0) {
      showToast(`ไม่สามารถอัปเดตราคา NAV ได้ (${failedCount} กองทุนล้มเหลว)`, 'error');
    } else if (failedCount > 0) {
      showToast(
        `อัปเดต NAV สำเร็จ ${updatedCount} กองทุน, ล้มเหลว ${failedCount} กองทุน`,
        'warning'
      );
    } else {
      const skippedSuffix = skippedCount > 0 ? ` (ข้ามแบบกรอกเอง ${skippedCount})` : '';
      showToast(`อัปเดต NAV สำเร็จ ${updatedCount} กองทุน${skippedSuffix}`, 'success');
    }

    await loadFunds();
  } catch (err) {
    console.error('Failed to bulk sync NAVs:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดระหว่างอัปเดตราคา NAV', 'error');
  } finally {
    state.syncingAll = false;
    if (btn) btn.disabled = false;
    icon?.classList.remove('animate-spin');
    if (label) label.textContent = originalLabel;
    renderFundsTable();
  }
}

function bindEvents() {
  if (state.initialized) return;
  state.initialized = true;

  els.openAddFundBtn()?.addEventListener('click', () => openFundModal(null));
  document.querySelectorAll('[data-open-add-fund]').forEach((btn) => {
    btn.addEventListener('click', () => openFundModal(null));
  });

  els.syncAllNavBtn()?.addEventListener('click', handleBulkNavSync);

  els.searchFundInput()?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value || '';
    renderFundsTable();
  });

  els.fundPriceSource()?.addEventListener('change', updateNavHelperText);
  els.fundForm()?.addEventListener('submit', handleFundFormSubmit);

  els.closeFundModalBtn()?.addEventListener('click', closeFundModal);
  els.cancelFundModalBtn()?.addEventListener('click', closeFundModal);
  els.fundModal()?.addEventListener('click', (e) => {
    if (e.target === els.fundModal()) closeFundModal();
  });

  els.cancelDeleteFundBtn()?.addEventListener('click', closeDeleteModal);
  els.confirmDeleteFundBtn()?.addEventListener('click', handleConfirmDelete);
  els.deleteFundModal()?.addEventListener('click', (e) => {
    if (e.target === els.deleteFundModal()) closeDeleteModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.deleteFundModal()?.classList.contains('hidden')) {
      closeDeleteModal();
    } else if (!els.fundModal()?.classList.contains('hidden')) {
      closeFundModal();
    }
  });

  els.fundsTableBody()?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;
    const fund = state.funds.find((f) => f.id === id);
    if (!fund) return;

    if (action === 'edit') {
      openFundModal(fund);
    } else if (action === 'delete') {
      openDeleteModal(fund);
    } else if (action === 'refresh-nav') {
      handleSingleNavSync(fund);
    }
  });
}

requireAuth(async () => {
  els.authLoading()?.classList.add('hidden');
  updateNavNoticeVisibility();
  bindEvents();
  await loadFunds({ showSpinner: true });
});
