import * as echarts from 'echarts/core';
import { PieChart, BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

import { requireAuth } from './auth.js';
import { getAllFunds } from './services/funds.service.js';
import { getAllTransactions } from './services/transactions.service.js';
import { syncAllFundNavs, isNavApiConfigured } from './services/nav.service.js';
import { calculatePortfolio } from './services/portfolio.calc.js';
import { getAllUsStocks } from './services/us-stocks.service.js';
import { getAllUsTransactions } from './services/us-transactions.service.js';
import { getUsdThbRate } from './services/fx.service.js';
import { syncAllUsStockPrices, isUsPriceApiConfigured } from './services/us-price.service.js';
import { calculateUsPortfolio } from './services/us-portfolio.calc.js';
import { calculateOverviewPortfolio, ASSET_TYPES } from './services/overview.calc.js';
import { exportOverviewReport } from './services/report.service.js';
import {
  formatTHB,
  formatUSD,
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

const ASSET_TYPE_STYLES = {
  [ASSET_TYPES.MUTUAL_FUND]: {
    color: '#00b074',
    badgeClass: 'bg-primary-lighter text-primary',
    barClass: 'bg-primary',
    iconBgClass: 'bg-primary-lighter text-primary',
    btnClass: 'btn-subtle-primary',
    txHref: 'transactions.html',
    unitLabel: 'กองทุน',
  },
  [ASSET_TYPES.US_STOCK]: {
    color: '#2d9cdb',
    badgeClass: 'bg-info-lighter text-info',
    barClass: 'bg-info',
    iconBgClass: 'bg-info-lighter text-info',
    btnClass: 'btn-subtle-info',
    txHref: 'us-transactions.html',
    unitLabel: 'หุ้น/ETF',
  },
};

const FALLBACK_COLORS = ['#00b074', '#2d9cdb', '#f7c604', '#8b5cf6', '#f97316', '#ec4899'];

const PRIVACY_STORAGE_KEY = 'fp_hide_amounts';
const MASKED_AMOUNT = '******';

function getFontFamily() {
  return getComputedStyle(document.body).fontFamily || 'Barlow, "Noto Sans Thai", sans-serif';
}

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

function parseDateSafe(value) {
  if (!value) return null;
  let d = null;
  if (typeof value === 'object' && typeof value.toDate === 'function') {
    d = value.toDate();
  } else if (value instanceof Date) {
    d = value;
  } else {
    d = new Date(value);
  }
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function formatDateTimeTH(value) {
  const dateObj = parseDateSafe(value);
  if (!dateObj) return 'ยังไม่มีการอัปเดต';
  return dateObj.toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function pickLatestTimestamp(...values) {
  let latest = null;
  for (const v of values) {
    const d = parseDateSafe(v);
    if (d && (!latest || d.getTime() > latest.getTime())) {
      latest = d;
    }
  }
  return latest;
}

function formatMonthLabelTH(ym) {
  const match = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return ym;
  const yearBE = (Number(match[1]) + 543) % 100;
  const monthIdx = Number(match[2]) - 1;
  const monthName = THAI_MONTHS_SHORT[monthIdx] || match[2];
  return `${monthName} ${String(yearBE).padStart(2, '0')}`;
}

function formatCompactTHB(v) {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}฿${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}฿${(abs / 1_000).toFixed(0)}k`;
  return `${sign}฿${abs.toFixed(0)}`;
}

/* ---------- State ---------- */

let allFunds = [];
let allFundTransactions = [];
let allUsStocks = [];
let allUsTransactions = [];
let fxInfo = { rate: 34.0, source: 'default', updatedAt: null };
let currentOverview = null;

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

function displayTHB(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatTHB(n)}`;
}

function displayUSD(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatUSD(n)}`;
}

/* ---------- DOM Elements ---------- */

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  overviewLastUpdate: () => document.getElementById('overviewLastUpdate'),
  fxRateBadgeValue: () => document.getElementById('fxRateBadgeValue'),
  togglePrivacyBtn: () => document.getElementById('togglePrivacyBtn'),
  privacyIconHide: () => document.getElementById('privacyIconHide'),
  privacyIconShow: () => document.getElementById('privacyIconShow'),
  togglePrivacyLabel: () => document.getElementById('togglePrivacyLabel'),
  syncAllBtn: () => document.getElementById('syncAllBtn'),
  syncAllIcon: () => document.getElementById('syncAllIcon'),
  syncAllBtnText: () => document.getElementById('syncAllBtnText'),
  exportOverviewCsvBtn: () => document.getElementById('exportOverviewCsvBtn'),
  exportOverviewPdfBtn: () => document.getElementById('exportOverviewPdfBtn'),

  statTotalMarketValue: () => document.getElementById('statTotalMarketValue'),
  statAssetTypesCount: () => document.getElementById('statAssetTypesCount'),
  statTotalInvested: () => document.getElementById('statTotalInvested'),
  statTotalInvestedSub: () => document.getElementById('statTotalInvestedSub'),
  statTotalNetPL: () => document.getElementById('statTotalNetPL'),
  statTotalNetPLPercent: () => document.getElementById('statTotalNetPLPercent'),
  statTotalNetPLIcon: () => document.getElementById('statTotalNetPLIcon'),
  statTotalAssetsCount: () => document.getElementById('statTotalAssetsCount'),
  statTotalAssetsDetail: () => document.getElementById('statTotalAssetsDetail'),

  allocationChart: () => document.getElementById('overviewAllocationChart'),
  allocationEmpty: () => document.getElementById('overviewAllocationEmpty'),
  monthlyChart: () => document.getElementById('overviewMonthlyChart'),
  monthlyEmpty: () => document.getElementById('overviewMonthlyEmpty'),

  assetTypeCards: () => document.getElementById('assetTypeCards'),

  topHoldingsTableWrap: () => document.getElementById('topHoldingsTableWrap'),
  topHoldingsTableBody: () => document.getElementById('topHoldingsTableBody'),
  topHoldingsTableFoot: () => document.getElementById('topHoldingsTableFoot'),
  topHoldingsEmpty: () => document.getElementById('topHoldingsEmpty'),
};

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

/* ---------- Render KPI Stats ---------- */

function renderStats(overview, latestUpdatedAt) {
  const { summary, assetTypes } = overview;

  const lastUpdateEl = els.overviewLastUpdate();
  if (lastUpdateEl) {
    lastUpdateEl.textContent = formatDateTimeTH(latestUpdatedAt);
  }

  const fxBadgeEl = els.fxRateBadgeValue();
  if (fxBadgeEl) {
    fxBadgeEl.textContent = `฿${formatFxRate(summary.currentFxRate)}`;
  }

  const marketValueEl = els.statTotalMarketValue();
  if (marketValueEl) {
    marketValueEl.textContent = displayTHB(summary.totalMarketValueThb);
  }

  const activeTypeCount = assetTypes.filter((t) => t.marketValueThb > 0 || t.assetCount > 0).length;
  const assetTypesCountEl = els.statAssetTypesCount();
  if (assetTypesCountEl) {
    assetTypesCountEl.textContent = `${activeTypeCount} ประเภทสินทรัพย์ที่ถือครอง`;
  }

  const investedEl = els.statTotalInvested();
  if (investedEl) {
    investedEl.textContent = displayTHB(summary.totalInvestedThb);
  }

  const investedSubEl = els.statTotalInvestedSub();
  if (investedSubEl) {
    const mf = assetTypes.find((a) => a.key === ASSET_TYPES.MUTUAL_FUND);
    const us = assetTypes.find((a) => a.key === ASSET_TYPES.US_STOCK);
    if (hideAmounts) {
      investedSubEl.textContent = 'ต้นทุนรวมทุกประเภทสินทรัพย์';
    } else {
      investedSubEl.textContent = `กองทุน ${formatCompactTHB(mf?.costBasisThb || 0)} • หุ้นสหรัฐฯ ${formatCompactTHB(us?.costBasisThb || 0)}`;
    }
  }

  const netPLEl = els.statTotalNetPL();
  const netPLPercentEl = els.statTotalNetPLPercent();
  const netPLIconEl = els.statTotalNetPLIcon();
  const pl = Number(summary.netPLThb) || 0;
  const isPositive = pl > 0;
  const isNegative = pl < 0;

  if (netPLEl) {
    netPLEl.textContent = displayTHB(pl, { signed: true });
    netPLEl.classList.remove('text-primary', 'text-danger', 'text-muted');
    netPLEl.classList.add(
      isPositive ? 'text-primary' : isNegative ? 'text-danger' : 'text-muted',
    );
  }

  if (netPLPercentEl) {
    netPLPercentEl.textContent = formatPercent(summary.netPLPercent, true);
    netPLPercentEl.classList.remove(
      'bg-primary-lighter',
      'text-primary',
      'bg-danger-lighter',
      'text-danger',
      'bg-subtle',
      'text-subtle',
    );
    if (isNegative) {
      netPLPercentEl.classList.add('bg-danger-lighter', 'text-danger');
    } else if (isPositive) {
      netPLPercentEl.classList.add('bg-primary-lighter', 'text-primary');
    } else {
      netPLPercentEl.classList.add('bg-subtle', 'text-subtle');
    }
  }

  if (netPLIconEl) {
    netPLIconEl.classList.remove(
      'bg-primary-lighter',
      'text-primary',
      'bg-danger-lighter',
      'text-danger',
    );
    if (isNegative) {
      netPLIconEl.classList.add('bg-danger-lighter', 'text-danger');
    } else {
      netPLIconEl.classList.add('bg-primary-lighter', 'text-primary');
    }
  }

  const assetsCountEl = els.statTotalAssetsCount();
  if (assetsCountEl) {
    assetsCountEl.textContent = `${summary.totalAssetCount} รายการ`;
  }

  const assetsDetailEl = els.statTotalAssetsDetail();
  if (assetsDetailEl) {
    assetsDetailEl.textContent = `กองทุน ${summary.mutualFundCount} • หุ้นสหรัฐฯ ${summary.usStockCount}`;
  }
}

/* ---------- Render Charts ---------- */

function ensureResizeObserver() {
  if (resizeObserver) return;
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === els.allocationChart() && allocationChart) {
        allocationChart.resize();
      }
      if (entry.target === els.monthlyChart() && monthlyChart) {
        monthlyChart.resize();
      }
    }
  });

  const allocEl = els.allocationChart();
  const monthlyEl = els.monthlyChart();
  if (allocEl) resizeObserver.observe(allocEl);
  if (monthlyEl) resizeObserver.observe(monthlyEl);
}

function renderAllocationChart(assetTypes) {
  const chartEl = els.allocationChart();
  const emptyEl = els.allocationEmpty();
  if (!chartEl || !emptyEl) return;

  const activeTypes = assetTypes.filter((a) => a.marketValueThb > 0);
  if (activeTypes.length === 0) {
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
  const data = activeTypes.map((a, idx) => {
    const style = ASSET_TYPE_STYLES[a.key];
    const color = style?.color || a.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
    return {
      name: a.label,
      value: Number(a.marketValueThb.toFixed(2)),
      allocationPercent: a.allocationPercent,
      assetCount: a.assetCount,
      itemStyle: {
        color,
        borderRadius: 6,
        borderColor: theme.cardBg,
        borderWidth: 2,
      },
    };
  });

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
          const pct = params.data?.allocationPercent ?? params.percent ?? 0;
          const count = params.data?.assetCount ?? 0;
          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;color:${theme.textPrimary}">${escapeHtml(params.name)}</div>
              <div>มูลค่า: <b>${displayTHB(params.value)}</b></div>
              <div>สัดส่วน: <b>${formatPercent(pct)}</b></div>
              <div style="font-size:12px;color:${theme.textSubtle}">จำนวนสินทรัพย์: ${count} รายการ</div>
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
        itemGap: 18,
        textStyle: { color: theme.textPrimary, fontSize: 13, fontFamily: font },
      },
      series: [
        {
          name: 'สัดส่วนตามประเภทสินทรัพย์',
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
              formatter: (p) => `${p.name}\n${formatPercent(p.data?.allocationPercent ?? p.percent)}`,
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

function renderMonthlyChart(combinedMonthlySeries) {
  const chartEl = els.monthlyChart();
  const emptyEl = els.monthlyEmpty();
  if (!chartEl || !emptyEl) return;

  if (!combinedMonthlySeries || combinedMonthlySeries.length === 0) {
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
  const labels = combinedMonthlySeries.map((m) => formatMonthLabelTH(m.month));
  const fundData = combinedMonthlySeries.map((m) => Number((m.mutualFundInvested || 0).toFixed(2)));
  const usData = combinedMonthlySeries.map((m) => Number((m.usStockInvested || 0).toFixed(2)));
  const cumulativeData = combinedMonthlySeries.map((m) =>
    Number((m.cumulativeInvested || 0).toFixed(2)),
  );

  monthlyChart.setOption(
    {
      textStyle: { fontFamily: font },
      grid: { top: 44, right: 16, bottom: 44, left: 60 },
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
          const row = combinedMonthlySeries[idx];
          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;margin-bottom:4px">${escapeHtml(labels[idx])}</div>
              <div><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#00b074;margin-right:6px"></span>กองทุนรวม: <b>${displayTHB(row?.mutualFundInvested || 0)}</b></div>
              <div><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#2d9cdb;margin-right:6px"></span>หุ้นสหรัฐฯ: <b>${displayTHB(row?.usStockInvested || 0)}</b></div>
              <div style="margin-top:4px;padding-top:4px;border-top:1px solid ${theme.splitLine}">
                รวมเดือนนี้: <b>${displayTHB(row?.totalNetInvested || 0)}</b>
              </div>
              <div>ยอดลงทุนสะสม: <b style="color:#f7c604">${displayTHB(row?.cumulativeInvested || 0)}</b></div>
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
        itemGap: 14,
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
          formatter: (val) => (hideAmounts ? MASKED_AMOUNT : formatCompactTHB(val)),
        },
        splitLine: { lineStyle: { color: theme.splitLine } },
      },
      series: [
        {
          name: 'กองทุนรวม',
          type: 'bar',
          stack: 'invested',
          barMaxWidth: 28,
          itemStyle: { color: '#00b074', borderRadius: [0, 0, 0, 0] },
          data: fundData,
        },
        {
          name: 'หุ้นสหรัฐฯ',
          type: 'bar',
          stack: 'invested',
          barMaxWidth: 28,
          itemStyle: { color: '#2d9cdb', borderRadius: [4, 4, 0, 0] },
          data: usData,
        },
        {
          name: 'ยอดลงทุนสะสม',
          type: 'line',
          smooth: 0.35,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 3, color: '#f7c604' },
          itemStyle: { color: '#f7c604', borderColor: theme.cardBg, borderWidth: 2 },
          data: cumulativeData,
        },
      ],
    },
    true,
  );

  monthlyChart.resize();
}

/* ---------- Render Asset Type Summary Cards ---------- */

function renderAssetTypeCards(assetTypes) {
  const container = els.assetTypeCards();
  if (!container) return;

  container.innerHTML = assetTypes
    .map((asset) => {
      const style = ASSET_TYPE_STYLES[asset.key] || ASSET_TYPE_STYLES[ASSET_TYPES.MUTUAL_FUND];
      const pl = Number(asset.netPLThb) || 0;
      const plColor = pl > 0 ? 'text-primary' : pl < 0 ? 'text-danger' : 'text-muted';
      const plBadge =
        pl > 0
          ? 'bg-primary-lighter text-primary'
          : pl < 0
            ? 'bg-danger-lighter text-danger'
            : 'bg-subtle text-subtle';
      const allocWidth = Math.min(100, Math.max(0, Number(asset.allocationPercent) || 0));

      const secondaryUsdHtml =
        asset.key === ASSET_TYPES.US_STOCK && Number.isFinite(asset.marketValueUsd)
          ? `<span class="text-xs font-medium text-subtle tabular-nums">(${displayUSD(asset.marketValueUsd)})</span>`
          : '';

      return `
        <div class="card transition-transform duration-150 hover:-translate-y-0.5">
          <div class="card-body flex flex-col gap-5">
            <div class="flex items-start justify-between gap-3">
              <div class="flex items-center gap-3.5">
                <span class="flex size-12 shrink-0 items-center justify-center rounded-xl ${style.iconBgClass}">
                  ${
                    asset.key === ASSET_TYPES.US_STOCK
                      ? '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></svg>'
                      : '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" /><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" /></svg>'
                  }
                </span>
                <div>
                  <h4 class="mb-0.5 text-lg font-bold text-muted">${escapeHtml(asset.label)}</h4>
                  <p class="mb-0 text-xs font-medium text-subtle">ถือครอง ${asset.assetCount} ${escapeHtml(style.unitLabel)}</p>
                </div>
              </div>
              <span class="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold tabular-nums ${style.badgeClass}">
                ${formatPercent(asset.allocationPercent)}
              </span>
            </div>

            <div class="grid grid-cols-1 gap-4 rounded-xl bg-subtle/60 p-4 sm:grid-cols-3">
              <div class="min-w-0">
                <p class="mb-1 text-xs font-medium text-subtle">มูลค่าปัจจุบัน</p>
                <p class="mb-0 truncate text-base font-bold text-muted tabular-nums">${displayTHB(asset.marketValueThb)}</p>
                ${secondaryUsdHtml}
              </div>
              <div class="min-w-0">
                <p class="mb-1 text-xs font-medium text-subtle">เงินลงทุนรวม</p>
                <p class="mb-0 truncate text-base font-semibold text-default tabular-nums">${displayTHB(asset.costBasisThb)}</p>
              </div>
              <div class="min-w-0">
                <p class="mb-1 text-xs font-medium text-subtle">กำไร/ขาดทุนสุทธิ</p>
                <p class="mb-1 truncate text-base font-bold tabular-nums ${plColor}">${displayTHB(pl, { signed: true })}</p>
                <span class="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${plBadge}">
                  ${formatPercent(asset.netPLPercent, true)}
                </span>
              </div>
            </div>

            <div>
              <div class="mb-1.5 flex items-center justify-between text-xs text-subtle">
                <span>สัดส่วนต่อพอร์ตรวม</span>
                <span class="font-semibold text-muted tabular-nums">${formatPercent(asset.allocationPercent)}</span>
              </div>
              <div class="h-2 w-full overflow-hidden rounded-full bg-subtle">
                <div class="h-full rounded-full ${style.barClass}" style="width:${allocWidth.toFixed(1)}%"></div>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <a href="${escapeHtml(style.txHref)}" class="text-sm font-medium text-subtle transition-colors hover:text-muted">
                + บันทึกรายการซื้อ/ขาย
              </a>
              <a href="${escapeHtml(asset.href)}" class="btn ${style.btnClass} btn-sm rounded-[10px] px-4 py-2 text-sm font-semibold">
                ดู Dashboard ${escapeHtml(asset.label)} &rarr;
              </a>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

/* ---------- Render Top Holdings Table ---------- */

function renderTopHoldingsTable(topHoldings, summary) {
  const wrapEl = els.topHoldingsTableWrap();
  const tbodyEl = els.topHoldingsTableBody();
  const tfootEl = els.topHoldingsTableFoot();
  const emptyEl = els.topHoldingsEmpty();
  if (!wrapEl || !tbodyEl || !tfootEl || !emptyEl) return;

  if (!topHoldings || topHoldings.length === 0) {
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

  tbodyEl.innerHTML = topHoldings
    .map((h, idx) => {
      const style = ASSET_TYPE_STYLES[h.assetType] || ASSET_TYPE_STYLES[ASSET_TYPES.MUTUAL_FUND];
      const pl = Number(h.netPLThb) || 0;
      const plColor = pl > 0 ? 'text-primary' : pl < 0 ? 'text-danger' : 'text-muted';
      const txUrl = `${style.txHref}?ticker=${encodeURIComponent(h.ticker)}`;
      const allocWidth = Math.min(100, Math.max(0, Number(h.allocationPercent) || 0));

      return `
        <tr class="transition-colors hover:bg-subtle/40">
          <td class="px-4 py-3.5 text-center align-middle text-xs font-semibold text-subtle tabular-nums">${idx + 1}</td>
          <td class="px-4 py-3.5 align-middle">
            <a href="${txUrl}" class="font-semibold text-primary hover:underline">
              ${escapeHtml(h.ticker)}
            </a>
            ${
              h.name
                ? `<div class="mt-0.5 max-w-[240px] truncate text-xs text-subtle">${escapeHtml(h.name)}</div>`
                : ''
            }
          </td>
          <td class="px-4 py-3.5 align-middle">
            <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.badgeClass}">
              ${escapeHtml(h.assetTypeLabel)}
            </span>
          </td>
          <td class="px-4 py-3.5 align-middle">
            ${
              h.platform
                ? `<span class="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-muted">${escapeHtml(h.platform)}</span>`
                : '<span class="text-subtle">—</span>'
            }
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${displayTHB(h.costBasisThb)}</td>
          <td class="px-4 py-3.5 text-end align-middle font-semibold text-muted tabular-nums">${displayTHB(h.marketValueThb)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums ${plColor}">
            <div class="font-semibold">${displayTHB(pl, { signed: true })}</div>
            <div class="text-xs">${formatPercent(h.netPLPercent, true)}</div>
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div class="font-medium text-muted">${formatPercent(h.allocationPercent)}</div>
            <div class="ms-auto mt-1 h-1.5 w-16 overflow-hidden rounded-full bg-subtle">
              <div class="h-full rounded-full ${style.barClass}" style="width:${allocWidth.toFixed(1)}%"></div>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  const totalPL = Number(summary.netPLThb) || 0;
  const totalPLColor = totalPL > 0 ? 'text-primary' : totalPL < 0 ? 'text-danger' : 'text-muted';
  const totalAlloc = summary.totalMarketValueThb > 0 ? 100 : 0;

  tfootEl.innerHTML = `
    <tr>
      <td colspan="4" class="px-4 py-3.5 text-start">รวมทั้งหมด (${topHoldings.length} สินทรัพย์)</td>
      <td class="px-4 py-3.5 text-end tabular-nums">${displayTHB(summary.totalCostBasisThb)}</td>
      <td class="px-4 py-3.5 text-end tabular-nums">${displayTHB(summary.totalMarketValueThb)}</td>
      <td class="px-4 py-3.5 text-end tabular-nums ${totalPLColor}">
        <div>${displayTHB(totalPL, { signed: true })}</div>
        <div class="text-xs">${formatPercent(summary.netPLPercent, true)}</div>
      </td>
      <td class="px-4 py-3.5 text-end tabular-nums">${formatPercent(totalAlloc)}</td>
    </tr>
  `;
}

/* ---------- Full Render ---------- */

function renderOverview() {
  const fundsPortfolio = calculatePortfolio(allFunds, allFundTransactions);
  const usPortfolio = calculateUsPortfolio(allUsStocks, allUsTransactions, fxInfo.rate);
  const overview = calculateOverviewPortfolio({
    fundsPortfolio,
    usPortfolio,
    currentFxRate: fxInfo.rate,
  });
  currentOverview = overview;

  const latestUpdatedAt = pickLatestTimestamp(
    fundsPortfolio.summary.lastNavUpdatedAt,
    usPortfolio.summary.lastPriceUpdatedAt,
    fxInfo.updatedAt,
  );

  renderStats(overview, latestUpdatedAt);
  renderAllocationChart(overview.assetTypes);
  renderMonthlyChart(overview.combinedMonthlySeries);
  renderAssetTypeCards(overview.assetTypes);
  renderTopHoldingsTable(overview.topHoldings, overview.summary);
  ensureResizeObserver();
}

/* ---------- Data Loading & Sync All ---------- */

async function loadOverviewData() {
  const [funds, fundTxs, usStocks, usTxs, fx] = await Promise.all([
    getAllFunds(),
    getAllTransactions(),
    getAllUsStocks(),
    getAllUsTransactions(),
    getUsdThbRate(),
  ]);

  allFunds = funds;
  allFundTransactions = fundTxs;
  allUsStocks = usStocks;
  allUsTransactions = usTxs;
  fxInfo = fx || { rate: 34.0, source: 'default', updatedAt: null };

  renderOverview();
}

function setSyncButtonLoading(loading) {
  const btn = els.syncAllBtn();
  const icon = els.syncAllIcon();
  const text = els.syncAllBtnText();
  if (btn) btn.disabled = loading;
  if (icon) icon.classList.toggle('animate-spin', loading);
  if (text) text.textContent = loading ? 'กำลังอัปเดต...' : 'อัปเดตราคาทั้งหมด';
}

async function handleSyncAll() {
  if (isSyncing) return;

  const canSyncFunds = isNavApiConfigured() && allFunds.length > 0;
  const canSyncUs = isUsPriceApiConfigured();

  if (!canSyncFunds && !canSyncUs) {
    showToast('ยังไม่ได้ตั้งค่า API สำหรับอัปเดตราคากองทุนหรือหุ้นสหรัฐฯ', 'warning');
    return;
  }

  isSyncing = true;
  setSyncButtonLoading(true);

  const summaryParts = [];
  let hasError = false;

  try {
    const tasks = [];

    if (canSyncFunds) {
      tasks.push(
        syncAllFundNavs(allFunds)
          .then((res) => {
            if (res.updated > 0) summaryParts.push(`กองทุน ${res.updated}`);
            if (res.failed > 0) {
              hasError = true;
              summaryParts.push(`กองทุนไม่สำเร็จ ${res.failed}`);
            }
          })
          .catch((err) => {
            hasError = true;
            console.error('[overview] sync fund NAV error:', err);
          }),
      );
    }

    if (canSyncUs) {
      tasks.push(
        syncAllUsStockPrices(allUsStocks)
          .then((res) => {
            if (res.updated > 0) summaryParts.push(`หุ้นสหรัฐฯ ${res.updated}`);
            if (res.fxUpdated && res.fxRate) {
              summaryParts.push(`USD/THB ฿${formatFxRate(res.fxRate)}`);
            }
            if (res.failed > 0) {
              hasError = true;
              summaryParts.push(`หุ้นสหรัฐฯไม่สำเร็จ ${res.failed}`);
            }
          })
          .catch((err) => {
            hasError = true;
            console.error('[overview] sync US stock prices error:', err);
          }),
      );
    }

    await Promise.all(tasks);
    await loadOverviewData();

    if (summaryParts.length > 0) {
      showToast(`อัปเดตราคาแล้ว: ${summaryParts.join(', ')}`, hasError ? 'warning' : 'success');
    } else if (hasError) {
      showToast('อัปเดตราคาไม่สำเร็จ กรุณาตรวจสอบการตั้งค่า API', 'error');
    } else {
      showToast('ไม่มีรายการที่ต้องอัปเดตอัตโนมัติ', 'info');
    }
  } catch (err) {
    console.error('[overview] sync all error:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดในการอัปเดตราคาทั้งหมด', 'error');
  } finally {
    isSyncing = false;
    setSyncButtonLoading(false);
  }
}

/* ---------- Events & Boot ---------- */

function bindEvents() {
  const privacyBtn = els.togglePrivacyBtn();
  if (privacyBtn) {
    privacyBtn.addEventListener('click', () => {
      hideAmounts = !hideAmounts;
      try {
        localStorage.setItem(PRIVACY_STORAGE_KEY, String(hideAmounts));
      } catch {
        // ignore storage errors
      }
      syncPrivacyButtonUI();
      renderOverview();
    });
  }

  const syncBtn = els.syncAllBtn();
  if (syncBtn) {
    syncBtn.addEventListener('click', handleSyncAll);
  }

  const handleExportOverview = (format) => {
    if (!currentOverview) {
      showToast('ยังไม่มีข้อมูลสำหรับออกรายงาน', 'warning');
      return;
    }
    try {
      exportOverviewReport(format, {
        overview: currentOverview,
        currentFxRate: fxInfo.rate,
      });
      if (format === 'csv') {
        showToast('ดาวน์โหลดรายงาน CSV เรียบร้อยแล้ว', 'success');
      }
    } catch (err) {
      console.error('[overview] export report error:', err);
      showToast(err?.message || 'ไม่สามารถออกรายงานได้', 'error');
    }
  };

  const exportCsvBtn = els.exportOverviewCsvBtn();
  if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', () => handleExportOverview('csv'));
  }

  const exportPdfBtn = els.exportOverviewPdfBtn();
  if (exportPdfBtn) {
    exportPdfBtn.addEventListener('click', () => handleExportOverview('pdf'));
  }

  window.addEventListener('fp:theme-changed', () => {
    renderOverview();
  });
}

syncPrivacyButtonUI();
bindEvents();

requireAuth(async () => {
  const loadingOverlay = els.authLoading();
  if (loadingOverlay) {
    loadingOverlay.classList.add('hidden');
  }

  try {
    await loadOverviewData();
  } catch (err) {
    console.error('[overview] load data error:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลภาพรวมพอร์ตได้', 'error');
  }
});
