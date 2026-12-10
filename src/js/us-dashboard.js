import * as echarts from 'echarts/core';
import { PieChart, BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

import { requireAuth } from './auth.js';
import {
  US_ASSET_SUBTYPES,
  US_ASSET_SUBTYPE_LABELS,
} from './dto/us-stock.dto.js';
import { getAllUsStocks } from './services/us-stocks.service.js';
import { getAllUsTransactions } from './services/us-transactions.service.js';
import { getUsdThbRate, saveUsdThbRate } from './services/fx.service.js';
import {
  syncAllUsStockPrices,
  syncUsdThbRate,
} from './services/us-price.service.js';
import { calculateUsPortfolio } from './services/us-portfolio.calc.js';
import { exportUsDashboardReport } from './services/report.service.js';
import {
  formatTHB,
  formatUSD,
  formatStockPrice,
  formatShares,
  formatFxRate,
  formatPercent,
  showToast,
  escapeHtml,
} from './utils/format.js';

echarts.use([
  PieChart,
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

/* ---------- Constants & Helpers ---------- */

const PRIVACY_STORAGE_KEY = 'fp_hide_amounts';
const CURRENCY_STORAGE_KEY = 'fp_us_currency';
const MASKED_AMOUNT = '******';

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const CHART_PALETTE = [
  '#00b074',
  '#2d9cdb',
  '#f7c604',
  '#ff5b5b',
  '#5e6c93',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#6366f1',
];

function getFontFamily() {
  return getComputedStyle(document.body).fontFamily || 'Barlow, "Noto Sans Thai", sans-serif';
}

function formatDateTimeTH(value) {
  if (!value) return 'ยังไม่มีการอัปเดต';

  let dateObj = null;
  if (typeof value === 'object' && typeof value.toDate === 'function') {
    dateObj = value.toDate();
  } else if (value instanceof Date) {
    dateObj = value;
  } else {
    dateObj = new Date(value);
  }

  if (!dateObj || Number.isNaN(dateObj.getTime())) {
    return 'ยังไม่มีการอัปเดต';
  }

  return dateObj.toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function formatMonthLabelTH(ym) {
  const match = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  const yearBE = (Number(match[1]) + 543) % 100;
  const monthIdx = Number(match[2]) - 1;
  const monthName = THAI_MONTHS_SHORT[monthIdx] || match[2];
  return `${monthName} ${String(yearBE).padStart(2, '0')}`;
}

function formatCompactMoney(v, currency) {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  const sym = currency === 'THB' ? '฿' : '$';
  if (abs >= 1_000_000) return `${sign}${sym}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${sym}${(abs / 1_000).toFixed(0)}k`;
  return `${sign}${sym}${abs.toFixed(0)}`;
}

/* ---------- State ---------- */

let allStocks = [];
let allTransactions = [];
let currentPortfolio = null;
let fxInfo = { rate: 34.0, source: 'default', updatedAt: null };
let selectedSubtype = 'ALL';
let selectedPlatform = 'ALL';
let allocationMode = 'ticker'; // 'ticker' | 'subtype'

let displayCurrency = (() => {
  try {
    const saved = localStorage.getItem(CURRENCY_STORAGE_KEY);
    return saved === 'THB' ? 'THB' : 'USD';
  } catch {
    return 'USD';
  }
})();

let hideAmounts = (() => {
  try {
    return localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
})();

let allocationChart = null;
let monthlyChart = null;
let resizeObserver = null;
let isSyncing = false;
let isSyncingFxModal = false;

function isDarkMode() {
  return document.documentElement.classList.contains('dark');
}

function getChartTheme() {
  if (isDarkMode()) {
    return {
      cardBg: '#181b26',
      tooltipBg: '#232736',
      tooltipBorder: '#2d3244',
      textPrimary: '#f3f4f6',
      textSubtle: '#9ca3af',
      splitLine: '#2d3244',
      shadow: 'box-shadow: 0 10px 30px rgb(0 0 0 / 0.45); border-radius: 12px;',
    };
  }
  return {
    cardBg: '#ffffff',
    tooltipBg: '#ffffff',
    tooltipBorder: 'transparent',
    textPrimary: '#464255',
    textSubtle: '#a3a3a3',
    splitLine: '#f1f1f1',
    shadow: 'box-shadow: 0 10px 30px rgb(0 0 0 / 0.08); border-radius: 12px;',
  };
}

function displayUsd(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatUSD(n)}`;
}

function displayThb(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatTHB(n)}`;
}

function displayByCurrency(usdVal, thbVal, { signed = false } = {}) {
  return displayCurrency === 'THB'
    ? displayThb(thbVal, { signed })
    : displayUsd(usdVal, { signed });
}

/* ---------- DOM Elements ---------- */

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  lastPriceUpdate: () => document.getElementById('lastPriceUpdate'),
  currencyUsdBtn: () => document.getElementById('currencyUsdBtn'),
  currencyThbBtn: () => document.getElementById('currencyThbBtn'),
  togglePrivacyBtn: () => document.getElementById('togglePrivacyBtn'),
  privacyIconHide: () => document.getElementById('privacyIconHide'),
  privacyIconShow: () => document.getElementById('privacyIconShow'),
  togglePrivacyLabel: () => document.getElementById('togglePrivacyLabel'),
  editFxRateBtn: () => document.getElementById('editFxRateBtn'),
  fxRateBadgeValue: () => document.getElementById('fxRateBadgeValue'),
  subtypeFilter: () => document.getElementById('subtypeFilter'),
  platformFilter: () => document.getElementById('platformFilter'),
  syncPricesBtn: () => document.getElementById('syncPricesBtn'),
  syncPricesIcon: () => document.getElementById('syncPricesIcon'),
  syncPricesBtnText: () => document.getElementById('syncPricesBtnText'),
  exportUsDashCsvBtn: () => document.getElementById('exportUsDashCsvBtn'),
  exportUsDashPdfBtn: () => document.getElementById('exportUsDashPdfBtn'),

  statMarketValue: () => document.getElementById('statMarketValue'),
  statMarketValueSub: () => document.getElementById('statMarketValueSub'),
  statTotalInvested: () => document.getElementById('statTotalInvested'),
  statTotalInvestedSub: () => document.getElementById('statTotalInvestedSub'),
  statNetPL: () => document.getElementById('statNetPL'),
  statNetPLPercent: () => document.getElementById('statNetPLPercent'),
  statNetPLSub: () => document.getElementById('statNetPLSub'),
  statNetPLIcon: () => document.getElementById('statNetPLIcon'),
  statStockCount: () => document.getElementById('statStockCount'),
  statPrincipalRatio: () => document.getElementById('statPrincipalRatio'),

  allocationSubtitle: () => document.getElementById('allocationSubtitle'),
  allocModeTickerBtn: () => document.getElementById('allocModeTickerBtn'),
  allocModeSubtypeBtn: () => document.getElementById('allocModeSubtypeBtn'),
  allocationChart: () => document.getElementById('allocationChart'),
  allocationEmpty: () => document.getElementById('allocationEmpty'),
  monthlyChartSubtitle: () => document.getElementById('monthlyChartSubtitle'),
  monthlyChart: () => document.getElementById('monthlyChart'),
  monthlyEmpty: () => document.getElementById('monthlyEmpty'),

  holdingsTableWrap: () => document.getElementById('holdingsTableWrap'),
  holdingsTableBody: () => document.getElementById('holdingsTableBody'),
  holdingsTableFoot: () => document.getElementById('holdingsTableFoot'),
  holdingsEmpty: () => document.getElementById('holdingsEmpty'),

  // FX Modal
  fxRateModal: () => document.getElementById('fxRateModal'),
  closeFxModalBtn: () => document.getElementById('closeFxModalBtn'),
  cancelFxModalBtn: () => document.getElementById('cancelFxModalBtn'),
  fxRateForm: () => document.getElementById('fxRateForm'),
  fxFormError: () => document.getElementById('fxFormError'),
  fxRateInput: () => document.getElementById('fxRateInput'),
  fxModalMeta: () => document.getElementById('fxModalMeta'),
  modalSyncFxBtn: () => document.getElementById('modalSyncFxBtn'),
  saveFxRateBtn: () => document.getElementById('saveFxRateBtn'),
};

/* ---------- UI Sync Helpers ---------- */

function syncCurrencyToggleUI() {
  const usdBtn = els.currencyUsdBtn();
  const thbBtn = els.currencyThbBtn();
  const isUsd = displayCurrency === 'USD';

  if (usdBtn) {
    usdBtn.setAttribute('aria-pressed', String(isUsd));
    usdBtn.className = isUsd
      ? 'h-8 rounded-lg px-3 text-xs font-semibold transition-colors bg-primary text-white'
      : 'h-8 rounded-lg px-3 text-xs font-semibold text-subtle transition-colors hover:text-muted';
  }
  if (thbBtn) {
    thbBtn.setAttribute('aria-pressed', String(!isUsd));
    thbBtn.className = !isUsd
      ? 'h-8 rounded-lg px-3 text-xs font-semibold transition-colors bg-primary text-white'
      : 'h-8 rounded-lg px-3 text-xs font-semibold text-subtle transition-colors hover:text-muted';
  }
}

function syncPrivacyButtonUI() {
  const btn = els.togglePrivacyBtn();
  const iconHide = els.privacyIconHide();
  const iconShow = els.privacyIconShow();
  const label = els.togglePrivacyLabel();
  if (btn) btn.setAttribute('aria-pressed', String(hideAmounts));
  if (iconHide) iconHide.classList.toggle('hidden', hideAmounts);
  if (iconShow) iconShow.classList.toggle('hidden', !hideAmounts);
  if (label) label.textContent = hideAmounts ? 'แสดงจำนวนเงิน' : 'ซ่อนจำนวนเงิน';
}

function syncAllocModeUI() {
  const tickerBtn = els.allocModeTickerBtn();
  const subtypeBtn = els.allocModeSubtypeBtn();
  const isTicker = allocationMode === 'ticker';

  if (tickerBtn) {
    tickerBtn.setAttribute('aria-pressed', String(isTicker));
    tickerBtn.className = isTicker
      ? 'rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors'
      : 'rounded-lg px-3 py-1.5 text-xs font-semibold text-subtle transition-colors hover:text-muted';
  }
  if (subtypeBtn) {
    subtypeBtn.setAttribute('aria-pressed', String(!isTicker));
    subtypeBtn.className = !isTicker
      ? 'rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors'
      : 'rounded-lg px-3 py-1.5 text-xs font-semibold text-subtle transition-colors hover:text-muted';
  }
}

function renderFxBadge() {
  const badgeVal = els.fxRateBadgeValue();
  if (badgeVal) {
    badgeVal.textContent = `฿${formatFxRate(fxInfo.rate)}`;
  }
}

/* ---------- Filtering ---------- */

function populatePlatformFilter(platforms) {
  const select = els.platformFilter();
  if (!select) return;

  const previous = selectedPlatform;
  select.innerHTML = [
    '<option value="ALL">ทุกแพลตฟอร์ม</option>',
    ...platforms.map(
      (p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`,
    ),
  ].join('');

  if (previous !== 'ALL' && platforms.includes(previous)) {
    select.value = previous;
  } else {
    selectedPlatform = 'ALL';
    select.value = 'ALL';
  }
}

function getFilteredData() {
  if (selectedSubtype === 'ALL' && selectedPlatform === 'ALL') {
    return { stocks: allStocks, transactions: allTransactions };
  }

  const stocks = allStocks.filter((s) => {
    if (selectedSubtype !== 'ALL' && s.assetSubtype !== selectedSubtype) {
      return false;
    }
    if (selectedPlatform !== 'ALL' && (s.platform || '') !== selectedPlatform) {
      return false;
    }
    return true;
  });

  const stockIds = new Set(stocks.map((s) => s.id).filter(Boolean));
  const tickers = new Set(
    stocks.map((s) => String(s.ticker || '').trim().toUpperCase()).filter(Boolean),
  );

  const transactions = allTransactions.filter((tx) => {
    if (tx.stockId && stockIds.has(tx.stockId)) return true;
    const ticker = String(tx.ticker || '').trim().toUpperCase();
    return Boolean(ticker && tickers.has(ticker));
  });

  return { stocks, transactions };
}

/* ---------- Render Stats ---------- */

function renderStats(summary) {
  const lastUpdateEl = els.lastPriceUpdate();
  if (lastUpdateEl) {
    lastUpdateEl.textContent = formatDateTimeTH(summary.lastPriceUpdatedAt);
  }

  const isUsd = displayCurrency === 'USD';

  // 1) Market Value
  const mvEl = els.statMarketValue();
  const mvSubEl = els.statMarketValueSub();
  if (mvEl) {
    mvEl.textContent = isUsd
      ? displayUsd(summary.totalMarketValueUsd)
      : displayThb(summary.totalMarketValueThb);
  }
  if (mvSubEl) {
    mvSubEl.textContent = isUsd
      ? `≈ ${displayThb(summary.totalMarketValueThb)}`
      : `≈ ${displayUsd(summary.totalMarketValueUsd)}`;
  }

  // 2) Total Invested (USD & THB cost basis at purchase FX)
  const invEl = els.statTotalInvested();
  const invSubEl = els.statTotalInvestedSub();
  if (invEl) {
    invEl.textContent = isUsd
      ? displayUsd(summary.totalInvestedUsd)
      : displayThb(summary.totalInvestedThb);
  }
  if (invSubEl) {
    invSubEl.textContent = isUsd
      ? `ต้นทุนบาทวันซื้อ: ${displayThb(summary.totalInvestedThb)}`
      : `ต้นทุน USD: ${displayUsd(summary.totalInvestedUsd)}`;
  }

  // 3) Net P/L (USD stock return + THB total return including FX)
  const plEl = els.statNetPL();
  const plPctEl = els.statNetPLPercent();
  const plSubEl = els.statNetPLSub();
  const plIconEl = els.statNetPLIcon();

  const primaryPL = isUsd ? Number(summary.netPLUsd) || 0 : Number(summary.netPLThb) || 0;
  const primaryPct = isUsd ? summary.netPLUsdPercent : summary.netPLThbPercent;
  const isPositive = primaryPL > 0;
  const isNegative = primaryPL < 0;

  if (plEl) {
    plEl.textContent = isUsd
      ? displayUsd(summary.netPLUsd, { signed: true })
      : displayThb(summary.netPLThb, { signed: true });
    plEl.classList.remove('text-primary', 'text-danger', 'text-muted');
    plEl.classList.add(
      isPositive ? 'text-primary' : isNegative ? 'text-danger' : 'text-muted',
    );
  }

  if (plPctEl) {
    plPctEl.textContent = formatPercent(primaryPct, true);
    plPctEl.classList.remove(
      'bg-primary-lighter',
      'text-primary',
      'bg-danger-lighter',
      'text-danger',
      'bg-subtle',
      'text-subtle',
    );
    if (isNegative) {
      plPctEl.classList.add('bg-danger-lighter', 'text-danger');
    } else if (isPositive) {
      plPctEl.classList.add('bg-primary-lighter', 'text-primary');
    } else {
      plPctEl.classList.add('bg-subtle', 'text-subtle');
    }
  }

  if (plSubEl) {
    plSubEl.textContent = isUsd
      ? `THB (รวมค่าเงิน): ${displayThb(summary.netPLThb, { signed: true })} (${formatPercent(summary.netPLThbPercent, true)})`
      : `USD (จากราคาหุ้น): ${displayUsd(summary.netPLUsd, { signed: true })} (${formatPercent(summary.netPLUsdPercent, true)})`;
  }

  if (plIconEl) {
    plIconEl.classList.remove(
      'bg-primary-lighter',
      'text-primary',
      'bg-danger-lighter',
      'text-danger',
    );
    if (isNegative) {
      plIconEl.classList.add('bg-danger-lighter', 'text-danger');
    } else {
      plIconEl.classList.add('bg-primary-lighter', 'text-primary');
    }
  }

  // 4) Principal Ratio & Active Stocks Count
  const countEl = els.statStockCount();
  const ratioEl = els.statPrincipalRatio();
  if (countEl) {
    if (summary.totalStocks > summary.stockCount) {
      countEl.textContent = `${summary.stockCount} / ${summary.totalStocks} รายการ`;
    } else {
      countEl.textContent = `${summary.stockCount} รายการ`;
    }
  }
  if (ratioEl) {
    const divText = displayByCurrency(
      summary.totalDividendReinvestedUsd,
      summary.totalDividendReinvestedThb,
    );
    ratioEl.textContent = `เงินต้น ${formatPercent(summary.principalRatio)} • ปันผล ${divText}`;
  }
}

/* ---------- Render Charts ---------- */

function ensureResizeObserver() {
  if (resizeObserver) return;
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const target = entry.target;
      if (target === els.allocationChart() && allocationChart) {
        allocationChart.resize();
      }
      if (target === els.monthlyChart() && monthlyChart) {
        monthlyChart.resize();
      }
    }
  });

  const allocEl = els.allocationChart();
  const monthlyEl = els.monthlyChart();
  if (allocEl) resizeObserver.observe(allocEl);
  if (monthlyEl) resizeObserver.observe(monthlyEl);
}

function renderAllocationChart(holdings, subtypeBreakdown) {
  const chartEl = els.allocationChart();
  const emptyEl = els.allocationEmpty();
  const subtitleEl = els.allocationSubtitle();
  if (!chartEl || !emptyEl) return;

  const isUsd = displayCurrency === 'USD';
  if (subtitleEl) {
    subtitleEl.textContent =
      allocationMode === 'subtype'
        ? `สัดส่วนระหว่าง หุ้นรายตัว และ ETF (${displayCurrency})`
        : `Portfolio Allocation รายหุ้น/ETF ตามมูลค่าตลาด (${displayCurrency})`;
  }

  let items = [];
  if (allocationMode === 'subtype') {
    items = (subtypeBreakdown || [])
      .filter((b) => b.marketValueUsd > 0)
      .map((b, i) => ({
        name: `${b.label} (${b.count})`,
        value: Number((isUsd ? b.marketValueUsd : b.marketValueThb).toFixed(2)),
        valueUsd: b.marketValueUsd,
        valueThb: b.marketValueThb,
        allocationPercent: b.allocationPercent,
        color: b.subtype === US_ASSET_SUBTYPES.ETF ? '#f7c604' : '#00b074',
        idx: i,
      }));
  } else {
    items = (holdings || [])
      .filter((h) => h.marketValueUsd > 0)
      .map((h, i) => ({
        name: h.ticker,
        value: Number((isUsd ? h.marketValueUsd : h.marketValueThb).toFixed(2)),
        valueUsd: h.marketValueUsd,
        valueThb: h.marketValueThb,
        allocationPercent: h.allocationPercent,
        color: CHART_PALETTE[i % CHART_PALETTE.length],
        idx: i,
      }));
  }

  if (items.length === 0) {
    chartEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    if (allocationChart) allocationChart.clear();
    return;
  }

  chartEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  emptyEl.classList.remove('flex');

  if (!allocationChart) {
    allocationChart = echarts.init(chartEl);
  }

  const font = getFontFamily();
  const theme = getChartTheme();
  const data = items.map((item) => ({
    name: item.name,
    value: item.value,
    valueUsd: item.valueUsd,
    valueThb: item.valueThb,
    allocationPercent: item.allocationPercent,
    itemStyle: {
      color: item.color,
      borderRadius: 6,
      borderColor: theme.cardBg,
      borderWidth: 2,
    },
  }));

  allocationChart.setOption(
    {
      textStyle: { fontFamily: font },
      tooltip: {
        trigger: 'item',
        backgroundColor: theme.tooltipBg,
        borderColor: theme.tooltipBorder,
        borderWidth: isDarkMode() ? 1 : 0,
        padding: [10, 14],
        extraCssText: theme.shadow,
        textStyle: { fontFamily: font, color: theme.textPrimary, fontSize: 13 },
        formatter: (params) => {
          const d = params.data || {};
          const pct = d.allocationPercent ?? params.percent ?? 0;
          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;color:${theme.textPrimary}">${escapeHtml(params.name)}</div>
              <div>มูลค่า USD: <b>${displayUsd(d.valueUsd)}</b></div>
              <div>มูลค่า THB: <b>${displayThb(d.valueThb)}</b></div>
              <div>สัดส่วน: <b>${formatPercent(pct)}</b></div>
            </div>
          `;
        },
      },
      legend: {
        type: 'scroll',
        bottom: 0,
        icon: 'circle',
        itemWidth: 10,
        itemHeight: 10,
        itemGap: 14,
        textStyle: { color: theme.textPrimary, fontSize: 12, fontFamily: font },
      },
      series: [
        {
          name: 'สัดส่วนหุ้นสหรัฐฯ',
          type: 'pie',
          radius: ['52%', '76%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          label: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 6,
            label: {
              show: true,
              fontSize: 14,
              fontWeight: 'bold',
              color: theme.textPrimary,
              formatter: (p) =>
                `${p.name}\n${formatPercent(p.data?.allocationPercent ?? p.percent)}`,
            },
          },
          data,
        },
      ],
    },
    true,
  );

  allocationChart.resize();
}

function renderMonthlyChart(monthlySeries) {
  const chartEl = els.monthlyChart();
  const emptyEl = els.monthlyEmpty();
  const subtitleEl = els.monthlyChartSubtitle();
  if (!chartEl || !emptyEl) return;

  const isUsd = displayCurrency === 'USD';
  if (subtitleEl) {
    subtitleEl.textContent = `เงินลงทุนสุทธิรายเดือนและยอดลงทุนสะสม (${displayCurrency})`;
  }

  if (!monthlySeries || monthlySeries.length === 0) {
    chartEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    if (monthlyChart) monthlyChart.clear();
    return;
  }

  chartEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  emptyEl.classList.remove('flex');

  if (!monthlyChart) {
    monthlyChart = echarts.init(chartEl);
  }

  const font = getFontFamily();
  const theme = getChartTheme();
  const labels = monthlySeries.map((m) => formatMonthLabelTH(m.month));
  const monthlyData = monthlySeries.map((m) => {
    const val = isUsd ? m.netInvestedUsd : m.netInvestedThb;
    return {
      value: Number(val.toFixed(2)),
      itemStyle: {
        color: val >= 0 ? '#00b074' : '#ff5b5b',
        borderRadius: val >= 0 ? [6, 6, 0, 0] : [0, 0, 6, 6],
      },
    };
  });
  const cumulativeData = monthlySeries.map((m) =>
    Number((isUsd ? m.cumulativeInvestedUsd : m.cumulativeInvestedThb).toFixed(2)),
  );

  monthlyChart.setOption(
    {
      textStyle: { fontFamily: font },
      grid: { top: 44, right: 16, bottom: 44, left: 64 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: theme.tooltipBg,
        borderColor: theme.tooltipBorder,
        borderWidth: isDarkMode() ? 1 : 0,
        padding: [10, 14],
        extraCssText: theme.shadow,
        textStyle: { fontFamily: font, color: theme.textPrimary, fontSize: 13 },
        formatter: (params) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const idx = params[0].dataIndex;
          const row = monthlySeries[idx];
          const netVal = isUsd
            ? displayUsd(row?.netInvestedUsd || 0)
            : displayThb(row?.netInvestedThb || 0);
          const cumVal = isUsd
            ? displayUsd(row?.cumulativeInvestedUsd || 0)
            : displayThb(row?.cumulativeInvestedThb || 0);
          const divVal = isUsd
            ? row?.dividendReinvestedUsd || 0
            : row?.dividendReinvestedThb || 0;
          const divStr = isUsd ? displayUsd(divVal) : displayThb(divVal);

          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;margin-bottom:4px">${escapeHtml(labels[idx])}</div>
              <div>ลงทุนสุทธิเดือนนี้: <b>${netVal}</b></div>
              <div>ยอดลงทุนสะสม: <b style="color:#2d9cdb">${cumVal}</b></div>
              ${
                divVal > 0
                  ? `<div style="font-size:12px;color:${theme.textSubtle}">ปันผลลงทุนต่อ: ${divStr}</div>`
                  : ''
              }
            </div>
          `;
        },
      },
      legend: {
        top: 0,
        right: 0,
        icon: 'roundRect',
        itemWidth: 12,
        itemHeight: 8,
        itemGap: 16,
        textStyle: { color: theme.textPrimary, fontSize: 12, fontFamily: font },
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: theme.textSubtle, fontSize: 12, margin: 12, hideOverlap: true },
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: theme.textSubtle,
          fontSize: 12,
          formatter: (val) =>
            hideAmounts ? MASKED_AMOUNT : formatCompactMoney(val, displayCurrency),
        },
        splitLine: { lineStyle: { color: theme.splitLine } },
      },
      series: [
        {
          name: 'ลงทุนสุทธิรายเดือน',
          type: 'bar',
          barMaxWidth: 28,
          data: monthlyData,
        },
        {
          name: 'ยอดลงทุนสะสม',
          type: 'line',
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 3, color: '#2d9cdb' },
          itemStyle: { color: '#2d9cdb', borderColor: theme.cardBg, borderWidth: 2 },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: 'rgba(45, 156, 219, 0.22)' },
              { offset: 1, color: 'rgba(45, 156, 219, 0.0)' },
            ]),
          },
          data: cumulativeData,
        },
      ],
    },
    true,
  );

  monthlyChart.resize();
}

/* ---------- Render Holdings Table ---------- */

function renderHoldingsTable(holdings, summary) {
  const wrapEl = els.holdingsTableWrap();
  const tbodyEl = els.holdingsTableBody();
  const tfootEl = els.holdingsTableFoot();
  const emptyEl = els.holdingsEmpty();
  if (!wrapEl || !tbodyEl || !tfootEl || !emptyEl) return;

  if (!holdings || holdings.length === 0) {
    wrapEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    tbodyEl.innerHTML = '';
    tfootEl.innerHTML = '';
    return;
  }

  wrapEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  emptyEl.classList.remove('flex');

  const isUsd = displayCurrency === 'USD';

  tbodyEl.innerHTML = holdings
    .map((h) => {
      const plUsd = Number(h.netPLUsd) || 0;
      const plThb = Number(h.netPLThb) || 0;
      const plUsdColor = plUsd > 0 ? 'text-primary' : plUsd < 0 ? 'text-danger' : 'text-muted';
      const plThbColor = plThb > 0 ? 'text-primary' : plThb < 0 ? 'text-danger' : 'text-muted';

      const isEtf = h.assetSubtype === US_ASSET_SUBTYPES.ETF;
      const subtypeLabel =
        US_ASSET_SUBTYPE_LABELS[h.assetSubtype] || h.assetSubtype || 'หุ้นรายตัว';
      const subtypeBadge = isEtf
        ? `<span class="inline-flex items-center rounded-full bg-warning-lighter px-2.5 py-0.5 text-xs font-semibold text-warning-dark">${escapeHtml(subtypeLabel)}</span>`
        : `<span class="inline-flex items-center rounded-full bg-primary-lighter px-2.5 py-0.5 text-xs font-semibold text-primary">${escapeHtml(subtypeLabel)}</span>`;

      const txUrl = `us-transactions.html?ticker=${encodeURIComponent(h.ticker)}`;
      const allocWidth = Math.min(100, Math.max(0, Number(h.allocationPercent) || 0));

      const investedPrimary = isUsd
        ? displayUsd(h.totalInvestedUsd)
        : displayThb(h.totalInvestedThb);
      const investedSecondary = isUsd
        ? displayThb(h.totalInvestedThb)
        : displayUsd(h.totalInvestedUsd);

      const valuePrimary = isUsd
        ? displayUsd(h.marketValueUsd)
        : displayThb(h.marketValueThb);
      const valueSecondary = isUsd
        ? displayThb(h.marketValueThb)
        : displayUsd(h.marketValueUsd);

      return `
        <tr class="transition-colors hover:bg-subtle/40">
          <td class="px-4 py-3.5 align-middle">
            <a href="${txUrl}" class="font-semibold text-primary hover:underline">
              ${escapeHtml(h.ticker)}
            </a>
            ${
              h.name
                ? `<div class="mt-0.5 max-w-[200px] truncate text-xs text-subtle">${escapeHtml(h.name)}</div>`
                : ''
            }
          </td>
          <td class="px-4 py-3.5 align-middle whitespace-nowrap">${subtypeBadge}</td>
          <td class="px-4 py-3.5 align-middle whitespace-nowrap">
            ${
              h.platform
                ? `<span class="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-muted">${escapeHtml(h.platform)}</span>`
                : '<span class="text-subtle">—</span>'
            }
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${escapeHtml(formatShares(h.shares))}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${escapeHtml(formatStockPrice(h.avgCostUsd))}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div>${escapeHtml(formatStockPrice(h.currentPriceUsd))}</div>
            ${
              h.priceSource === 'manual'
                ? '<span class="text-[11px] text-subtle">Manual</span>'
                : ''
            }
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div class="font-medium text-default">${investedPrimary}</div>
            <div class="text-xs text-subtle">${investedSecondary}</div>
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div class="font-semibold text-muted">${valuePrimary}</div>
            <div class="text-xs text-subtle">${valueSecondary}</div>
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div class="font-semibold ${plUsdColor}">
              ${displayUsd(plUsd, { signed: true })} <span class="text-xs font-medium">(${formatPercent(h.netPLUsdPercent, true)})</span>
            </div>
            <div class="text-xs ${plThbColor}">
              ${displayThb(plThb, { signed: true })} (${formatPercent(h.netPLThbPercent, true)})
            </div>
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div class="font-medium text-muted">${formatPercent(h.allocationPercent)}</div>
            <div class="ms-auto mt-1 h-1.5 w-16 overflow-hidden rounded-full bg-subtle">
              <div class="h-full rounded-full bg-primary" style="width:${allocWidth.toFixed(1)}%"></div>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const totalPLUsd = Number(summary.netPLUsd) || 0;
  const totalPLThb = Number(summary.netPLThb) || 0;
  const totalPLUsdColor =
    totalPLUsd > 0 ? 'text-primary' : totalPLUsd < 0 ? 'text-danger' : 'text-muted';
  const totalPLThbColor =
    totalPLThb > 0 ? 'text-primary' : totalPLThb < 0 ? 'text-danger' : 'text-muted';
  const totalAlloc = summary.totalMarketValueUsd > 0 ? 100 : 0;

  const footInvestedPrimary = isUsd
    ? displayUsd(summary.totalInvestedUsd)
    : displayThb(summary.totalInvestedThb);
  const footInvestedSecondary = isUsd
    ? displayThb(summary.totalInvestedThb)
    : displayUsd(summary.totalInvestedUsd);

  const footValuePrimary = isUsd
    ? displayUsd(summary.totalMarketValueUsd)
    : displayThb(summary.totalMarketValueThb);
  const footValueSecondary = isUsd
    ? displayThb(summary.totalMarketValueThb)
    : displayUsd(summary.totalMarketValueUsd);

  tfootEl.innerHTML = `
    <tr>
      <td colspan="6" class="px-4 py-3.5 text-start">รวมทั้งหมด (${holdings.length} รายการ)</td>
      <td class="px-4 py-3.5 text-end tabular-nums">
        <div>${footInvestedPrimary}</div>
        <div class="text-xs font-normal text-subtle">${footInvestedSecondary}</div>
      </td>
      <td class="px-4 py-3.5 text-end tabular-nums">
        <div>${footValuePrimary}</div>
        <div class="text-xs font-normal text-subtle">${footValueSecondary}</div>
      </td>
      <td class="px-4 py-3.5 text-end tabular-nums">
        <div class="${totalPLUsdColor}">
          ${displayUsd(totalPLUsd, { signed: true })} <span class="text-xs">(${formatPercent(summary.netPLUsdPercent, true)})</span>
        </div>
        <div class="text-xs ${totalPLThbColor}">
          ${displayThb(totalPLThb, { signed: true })} (${formatPercent(summary.netPLThbPercent, true)})
        </div>
      </td>
      <td class="px-4 py-3.5 text-end tabular-nums">${formatPercent(totalAlloc)}</td>
    </tr>
  `;
}

/* ---------- Full Render ---------- */

function renderDashboard() {
  renderFxBadge();
  const { stocks, transactions } = getFilteredData();
  const portfolio = calculateUsPortfolio(stocks, transactions, fxInfo.rate);
  currentPortfolio = portfolio;

  renderStats(portfolio.summary);
  renderAllocationChart(portfolio.holdings, portfolio.subtypeBreakdown);
  renderMonthlyChart(portfolio.monthlySeries);
  renderHoldingsTable(portfolio.holdings, portfolio.summary);
  ensureResizeObserver();
}

function handleExportReport(format) {
  if (!currentPortfolio || !currentPortfolio.holdings || currentPortfolio.holdings.length === 0) {
    showToast('ยังไม่มีข้อมูลหุ้นสหรัฐฯ สำหรับออกรายงาน', 'info');
    return;
  }

  const subtypeLabel =
    selectedSubtype === 'ALL'
      ? 'ทุกประเภท'
      : US_ASSET_SUBTYPE_LABELS[selectedSubtype] || selectedSubtype;
  const platformLabel =
    selectedPlatform === 'ALL' ? 'ทุกแพลตฟอร์ม' : selectedPlatform;

  exportUsDashboardReport(format, {
    portfolio: currentPortfolio,
    currentFxRate: fxInfo.rate,
    subtypeLabel,
    platformLabel,
    currency: displayCurrency,
  });

  if (format === 'csv') {
    showToast('ดาวน์โหลดรายงานพอร์ตหุ้นสหรัฐฯ (CSV) แล้ว', 'success');
  }
}

/* ---------- FX Modal ---------- */

function openFxModal() {
  const modal = els.fxRateModal();
  const errBox = els.fxFormError();
  if (errBox) {
    errBox.innerHTML = '';
    errBox.classList.add('hidden');
  }
  if (els.fxRateInput()) {
    els.fxRateInput().value = fxInfo.rate ? String(fxInfo.rate) : '';
  }
  if (els.fxModalMeta()) {
    const updated = fxInfo.updatedAt ? formatDateTimeTH(fxInfo.updatedAt) : 'ค่าเริ่มต้น';
    els.fxModalMeta().textContent = `แหล่งข้อมูลปัจจุบัน: ${fxInfo.source || 'default'} • อัปเดต: ${updated}`;
  }
  if (modal) {
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.classList.add('overflow-hidden');
  }
  els.fxRateInput()?.focus();
}

function closeFxModal() {
  const modal = els.fxRateModal();
  if (modal) {
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }
  document.body.classList.remove('overflow-hidden');
}

async function handleSaveFxRate(e) {
  e.preventDefault();
  const errBox = els.fxFormError();
  const rate = Number(els.fxRateInput()?.value);
  if (!Number.isFinite(rate) || rate <= 0) {
    if (errBox) {
      errBox.textContent = 'กรุณาระบุอัตราแลกเปลี่ยน USD/THB ที่มากกว่า 0';
      errBox.classList.remove('hidden');
    }
    return;
  }

  const saveBtn = els.saveFxRateBtn();
  const origText = saveBtn?.textContent || 'บันทึกเรท';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'กำลังบันทึก...';
  }

  try {
    fxInfo = await saveUsdThbRate(rate, 'manual');
    closeFxModal();
    renderDashboard();
    showToast(`อัปเดตเรท USD/THB = ฿${formatFxRate(fxInfo.rate)} แล้ว`, 'success');
  } catch (err) {
    console.error('[us-dashboard] save fx error:', err);
    if (errBox) {
      errBox.textContent = err?.message || 'ไม่สามารถบันทึกเรทได้';
      errBox.classList.remove('hidden');
    }
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = origText;
    }
  }
}

async function handleModalSyncFx() {
  if (isSyncingFxModal) return;
  isSyncingFxModal = true;
  const btn = els.modalSyncFxBtn();
  const orig = btn?.textContent || 'ดึงเรทจาก Yahoo';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'กำลังดึงเรท...';
  }

  try {
    fxInfo = await syncUsdThbRate();
    if (els.fxRateInput()) {
      els.fxRateInput().value = String(fxInfo.rate);
    }
    renderDashboard();
    showToast(`ดึงเรท USD/THB จาก Yahoo สำเร็จ (฿${formatFxRate(fxInfo.rate)})`, 'success');
    closeFxModal();
  } catch (err) {
    console.error('[us-dashboard] sync fx error:', err);
    showToast(err?.message || 'ไม่สามารถดึงเรท USD/THB จาก Yahoo ได้', 'error');
  } finally {
    isSyncingFxModal = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

/* ---------- Data Loading & Sync ---------- */

async function loadDashboardData() {
  const [stocks, transactions, fx] = await Promise.all([
    getAllUsStocks(),
    getAllUsTransactions(),
    getUsdThbRate(),
  ]);

  allStocks = stocks || [];
  allTransactions = transactions || [];
  fxInfo = fx || { rate: 34.0, source: 'default', updatedAt: null };

  const fullPortfolio = calculateUsPortfolio(allStocks, allTransactions, fxInfo.rate);
  populatePlatformFilter(fullPortfolio.platforms);
  renderDashboard();
}

function setSyncButtonLoading(loading) {
  const btn = els.syncPricesBtn();
  const icon = els.syncPricesIcon();
  const text = els.syncPricesBtnText();
  if (btn) btn.disabled = loading;
  if (icon) icon.classList.toggle('animate-spin', loading);
  if (text) text.textContent = loading ? 'กำลังอัปเดต...' : 'อัปเดตราคาหุ้น & ค่าเงิน';
}

async function handleSyncPrices() {
  if (isSyncing) return;

  isSyncing = true;
  setSyncButtonLoading(true);

  try {
    const result = await syncAllUsStockPrices(allStocks);
    const [stocks, fx] = await Promise.all([
      getAllUsStocks(),
      getUsdThbRate(),
    ]);
    allStocks = stocks || [];
    fxInfo = fx || fxInfo;
    renderDashboard();

    const fxNote = result.fxUpdated && result.fxRate
      ? ` • USD/THB = ฿${formatFxRate(result.fxRate)}`
      : '';

    if (result.updated === 0 && result.failed === 0 && result.fxUpdated) {
      showToast(`อัปเดตเรทค่าเงินสำเร็จ${fxNote}`, 'success');
    } else if (result.updated === 0 && result.failed === 0) {
      showToast(
        `ไม่มีหุ้นแบบ Yahoo ที่ต้องอัปเดต (ข้าม Manual ${result.skipped} รายการ)`,
        'info',
      );
    } else if (result.failed > 0 && result.updated > 0) {
      showToast(
        `อัปเดตราคาสำเร็จ ${result.updated} รายการ, ล้มเหลว ${result.failed} รายการ${fxNote}`,
        'warning',
      );
    } else if (result.failed > 0) {
      showToast(
        `อัปเดตราคาไม่สำเร็จ ${result.failed} รายการ${fxNote}`,
        'error',
      );
    } else {
      showToast(`อัปเดตราคาหุ้นสำเร็จ ${result.updated} รายการ${fxNote}`, 'success');
    }
  } catch (err) {
    console.error('[us-dashboard] sync prices error:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดในการอัปเดตราคาหุ้นสหรัฐฯ', 'error');
  } finally {
    isSyncing = false;
    setSyncButtonLoading(false);
  }
}

/* ---------- Event Listeners & Boot ---------- */

function setCurrency(nextCurrency) {
  displayCurrency = nextCurrency === 'THB' ? 'THB' : 'USD';
  try {
    localStorage.setItem(CURRENCY_STORAGE_KEY, displayCurrency);
  } catch {
    // ignore storage errors
  }
  syncCurrencyToggleUI();
  renderDashboard();
}

function bindEvents() {
  els.currencyUsdBtn()?.addEventListener('click', () => setCurrency('USD'));
  els.currencyThbBtn()?.addEventListener('click', () => setCurrency('THB'));

  els.togglePrivacyBtn()?.addEventListener('click', () => {
    hideAmounts = !hideAmounts;
    try {
      localStorage.setItem(PRIVACY_STORAGE_KEY, String(hideAmounts));
    } catch {
      // ignore storage errors
    }
    syncPrivacyButtonUI();
    renderDashboard();
  });

  els.editFxRateBtn()?.addEventListener('click', openFxModal);
  els.closeFxModalBtn()?.addEventListener('click', closeFxModal);
  els.cancelFxModalBtn()?.addEventListener('click', closeFxModal);
  els.fxRateModal()?.addEventListener('click', (e) => {
    if (e.target === els.fxRateModal()) closeFxModal();
  });
  els.fxRateForm()?.addEventListener('submit', handleSaveFxRate);
  els.modalSyncFxBtn()?.addEventListener('click', handleModalSyncFx);

  els.subtypeFilter()?.addEventListener('change', (e) => {
    selectedSubtype = e.target.value || 'ALL';
    renderDashboard();
  });

  els.platformFilter()?.addEventListener('change', (e) => {
    selectedPlatform = e.target.value || 'ALL';
    renderDashboard();
  });

  els.allocModeTickerBtn()?.addEventListener('click', () => {
    allocationMode = 'ticker';
    syncAllocModeUI();
    renderDashboard();
  });

  els.allocModeSubtypeBtn()?.addEventListener('click', () => {
    allocationMode = 'subtype';
    syncAllocModeUI();
    renderDashboard();
  });

  els.syncPricesBtn()?.addEventListener('click', handleSyncPrices);
  els.exportUsDashCsvBtn()?.addEventListener('click', () => handleExportReport('csv'));
  els.exportUsDashPdfBtn()?.addEventListener('click', () => handleExportReport('pdf'));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.fxRateModal()?.classList.contains('hidden')) {
      closeFxModal();
    }
  });

  window.addEventListener('fp:theme-changed', () => {
    renderDashboard();
  });
}

syncCurrencyToggleUI();
syncPrivacyButtonUI();
syncAllocModeUI();
bindEvents();

requireAuth(async () => {
  els.authLoading()?.classList.add('hidden');
  try {
    await loadDashboardData();
  } catch (err) {
    console.error('[us-dashboard] load data error:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลพอร์ตหุ้นสหรัฐฯ ได้', 'error');
  }
});
