import * as echarts from 'echarts/core';
import { PieChart, BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

import { requireAuth } from './auth.js';
import { getAllFunds } from './services/funds.service.js';
import { getAllTransactions } from './services/transactions.service.js';
import { syncAllFundNavs, isNavApiConfigured } from './services/nav.service.js';
import { calculatePortfolio } from './services/portfolio.calc.js';
import { exportFundsDashboardReport } from './services/report.service.js';
import {
  formatTHB,
  formatNav,
  formatUnits,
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

/* ---------- Constants & Theme ---------- */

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

function formatCompactTHB(v) {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}฿${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}฿${(abs / 1_000).toFixed(0)}k`;
  return `${sign}฿${abs.toFixed(0)}`;
}

/* ---------- State ---------- */

const PRIVACY_STORAGE_KEY = 'fp_hide_amounts';
const MASKED_AMOUNT = '******';

let allFunds = [];
let allTransactions = [];
let selectedPlatform = 'ALL';
let currentPortfolio = null;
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

function displayMoney(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatTHB(n)}`;
}

function syncPrivacyButtonUI() {
  const btn = els.togglePrivacyBtn();
  const iconHide = els.privacyIconHide();
  const iconShow = els.privacyIconShow();
  const label = els.togglePrivacyLabel();
  if (btn) {
    btn.setAttribute('aria-pressed', String(hideAmounts));
  }
  if (iconHide) iconHide.classList.toggle('hidden', hideAmounts);
  if (iconShow) iconShow.classList.toggle('hidden', !hideAmounts);
  if (label) {
    label.textContent = hideAmounts ? 'แสดงจำนวนเงิน' : 'ซ่อนจำนวนเงิน';
  }
}

/* ---------- DOM Elements ---------- */

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  lastNavUpdate: () => document.getElementById('lastNavUpdate'),
  togglePrivacyBtn: () => document.getElementById('togglePrivacyBtn'),
  privacyIconHide: () => document.getElementById('privacyIconHide'),
  privacyIconShow: () => document.getElementById('privacyIconShow'),
  togglePrivacyLabel: () => document.getElementById('togglePrivacyLabel'),
  platformFilter: () => document.getElementById('platformFilter'),
  syncNavBtn: () => document.getElementById('syncNavBtn'),
  syncNavIcon: () => document.getElementById('syncNavIcon'),
  syncNavBtnText: () => document.getElementById('syncNavBtnText'),
  exportFundsCsvBtn: () => document.getElementById('exportFundsCsvBtn'),
  exportFundsPdfBtn: () => document.getElementById('exportFundsPdfBtn'),

  statMarketValue: () => document.getElementById('statMarketValue'),
  statFundCount: () => document.getElementById('statFundCount'),
  statPrincipal: () => document.getElementById('statPrincipal'),
  statPrincipalRatio: () => document.getElementById('statPrincipalRatio'),
  statTotalInvested: () => document.getElementById('statTotalInvested'),
  statDividendReinvest: () => document.getElementById('statDividendReinvest'),
  statNetPL: () => document.getElementById('statNetPL'),
  statNetPLPercent: () => document.getElementById('statNetPLPercent'),
  statNetPLIcon: () => document.getElementById('statNetPLIcon'),

  allocationChart: () => document.getElementById('allocationChart'),
  allocationEmpty: () => document.getElementById('allocationEmpty'),
  monthlyChart: () => document.getElementById('monthlyChart'),
  monthlyEmpty: () => document.getElementById('monthlyEmpty'),

  holdingsTableWrap: () => document.getElementById('holdingsTableWrap'),
  holdingsTableBody: () => document.getElementById('holdingsTableBody'),
  holdingsTableFoot: () => document.getElementById('holdingsTableFoot'),
  holdingsEmpty: () => document.getElementById('holdingsEmpty'),
};

/* ---------- Filtering ---------- */

function populatePlatformFilter(platforms) {
  const select = els.platformFilter();
  if (!select) return;

  const previous = selectedPlatform;
  const optionsHtml = [
    '<option value="ALL">ทุกแพลตฟอร์ม</option>',
    ...platforms.map(
      (p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`,
    ),
  ].join('');

  select.innerHTML = optionsHtml;

  if (previous !== 'ALL' && platforms.includes(previous)) {
    select.value = previous;
  } else {
    selectedPlatform = 'ALL';
    select.value = 'ALL';
  }
}

function getFilteredData() {
  if (selectedPlatform === 'ALL') {
    return { funds: allFunds, transactions: allTransactions };
  }

  const funds = allFunds.filter((f) => (f.platform || '') === selectedPlatform);
  const fundIds = new Set(funds.map((f) => f.id).filter(Boolean));
  const tickers = new Set(
    funds.map((f) => String(f.ticker || '').trim().toUpperCase()).filter(Boolean),
  );

  const transactions = allTransactions.filter((tx) => {
    if (tx.fundId && fundIds.has(tx.fundId)) return true;
    const ticker = String(tx.ticker || '').trim().toUpperCase();
    return Boolean(ticker && tickers.has(ticker));
  });

  return { funds, transactions };
}

/* ---------- Render Stats ---------- */

function renderStats(summary) {
  const lastNavEl = els.lastNavUpdate();
  if (lastNavEl) {
    lastNavEl.textContent = formatDateTimeTH(summary.lastNavUpdatedAt);
  }

  const marketValueEl = els.statMarketValue();
  if (marketValueEl) {
    marketValueEl.textContent = displayMoney(summary.totalMarketValue);
  }

  const fundCountEl = els.statFundCount();
  if (fundCountEl) {
    if (summary.totalFunds > summary.fundCount) {
      fundCountEl.textContent = `${summary.fundCount} กองทุนที่ถือครอง (ทั้งหมด ${summary.totalFunds})`;
    } else {
      fundCountEl.textContent = `${summary.fundCount} กองทุน`;
    }
  }

  const principalEl = els.statPrincipal();
  if (principalEl) {
    principalEl.textContent = displayMoney(summary.totalPrincipal);
  }

  const principalRatioEl = els.statPrincipalRatio();
  if (principalRatioEl) {
    principalRatioEl.textContent = `${formatPercent(summary.principalRatio)} ของเงินลงทุนรวม`;
  }

  const totalInvestedEl = els.statTotalInvested();
  if (totalInvestedEl) {
    totalInvestedEl.textContent = displayMoney(summary.totalInvested);
  }

  const dividendEl = els.statDividendReinvest();
  if (dividendEl) {
    dividendEl.textContent = displayMoney(summary.totalDividendReinvested);
  }

  const netPLEl = els.statNetPL();
  const netPLPercentEl = els.statNetPLPercent();
  const netPLIconEl = els.statNetPLIcon();
  const pl = Number(summary.netPL) || 0;
  const isPositive = pl > 0;
  const isNegative = pl < 0;

  if (netPLEl) {
    netPLEl.textContent = displayMoney(pl, { signed: true });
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

function renderAllocationChart(holdings) {
  const chartEl = els.allocationChart();
  const emptyEl = els.allocationEmpty();
  if (!chartEl || !emptyEl) return;

  const activeHoldings = holdings.filter((h) => h.marketValue > 0);
  if (activeHoldings.length === 0) {
    chartEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    if (allocationChart) {
      allocationChart.clear();
    }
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
  const data = activeHoldings.map((h, i) => ({
    name: h.ticker,
    value: Number(h.marketValue.toFixed(2)),
    allocationPercent: h.allocationPercent,
    itemStyle: {
      color: CHART_PALETTE[i % CHART_PALETTE.length],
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
          const pct = params.data?.allocationPercent ?? params.percent ?? 0;
          return `
            <div style="line-height:1.6">
              <div style="font-weight:700;color:${theme.textPrimary}">${escapeHtml(params.name)}</div>
              <div>มูลค่า: <b>${displayMoney(params.value)}</b></div>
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
          name: 'สัดส่วนกองทุน',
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

function renderMonthlyChart(monthlySeries) {
  const chartEl = els.monthlyChart();
  const emptyEl = els.monthlyEmpty();
  if (!chartEl || !emptyEl) return;

  if (!monthlySeries || monthlySeries.length === 0) {
    chartEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    if (monthlyChart) {
      monthlyChart.clear();
    }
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
  const monthlyData = monthlySeries.map((m) => ({
    value: Number(m.netInvested.toFixed(2)),
    itemStyle: {
      color: m.netInvested >= 0 ? '#00b074' : '#ff5b5b',
      borderRadius: m.netInvested >= 0 ? [6, 6, 0, 0] : [0, 0, 6, 6],
    },
  }));
  const cumulativeData = monthlySeries.map((m) => Number(m.cumulativeInvested.toFixed(2)));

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
          const row = monthlySeries[idx];
          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;margin-bottom:4px">${escapeHtml(labels[idx])}</div>
              <div>ลงทุนสุทธิเดือนนี้: <b>${displayMoney(row?.netInvested || 0)}</b></div>
              <div>ยอดลงทุนสะสม: <b style="color:#2d9cdb">${displayMoney(row?.cumulativeInvested || 0)}</b></div>
              ${
                row?.dividendReinvested > 0
                  ? `<div style="font-size:12px;color:${theme.textSubtle}">ปันผลลงทุนต่อ: ${displayMoney(row.dividendReinvested)}</div>`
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
          formatter: (val) => (hideAmounts ? MASKED_AMOUNT : formatCompactTHB(val)),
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

  tbodyEl.innerHTML = holdings
    .map((h) => {
      const pl = Number(h.netPL) || 0;
      const plColor =
        pl > 0 ? 'text-primary' : pl < 0 ? 'text-danger' : 'text-muted';
      const plPrefix = pl > 0 ? '+' : '';
      const txUrl = `transactions.html?ticker=${encodeURIComponent(h.ticker)}`;
      const allocWidth = Math.min(100, Math.max(0, Number(h.allocationPercent) || 0));

      return `
        <tr class="transition-colors hover:bg-subtle/40">
          <td class="px-4 py-3.5 align-middle">
            <a href="${txUrl}" class="font-semibold text-primary hover:underline">
              ${escapeHtml(h.ticker)}
            </a>
            ${
              h.name
                ? `<div class="mt-0.5 max-w-[220px] truncate text-xs text-subtle">${escapeHtml(h.name)}</div>`
                : ''
            }
          </td>
          <td class="px-4 py-3.5 align-middle">
            ${
              h.platform
                ? `<span class="inline-flex items-center rounded-full bg-subtle px-2.5 py-0.5 text-xs font-medium text-muted">${escapeHtml(h.platform)}</span>`
                : '<span class="text-subtle">—</span>'
            }
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${formatUnits(h.units)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${formatNav(h.avgCost)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">
            <div>${formatNav(h.currentNav)}</div>
            ${
              h.priceSource === 'manual'
                ? '<span class="text-[11px] text-subtle">Manual</span>'
                : ''
            }
          </td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${displayMoney(h.principal)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${displayMoney(h.dividendReinvested)}</td>
          <td class="px-4 py-3.5 text-end align-middle font-semibold text-muted tabular-nums">${displayMoney(h.marketValue)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums ${plColor}">
            <div class="font-semibold">${displayMoney(pl, { signed: true })}</div>
            <div class="text-xs">${formatPercent(h.netPLPercent, true)}</div>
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

  const totalPL = Number(summary.netPL) || 0;
  const totalPLColor =
    totalPL > 0 ? 'text-primary' : totalPL < 0 ? 'text-danger' : 'text-muted';
  const totalPLPrefix = totalPL > 0 ? '+' : '';
  const totalAlloc = summary.totalMarketValue > 0 ? 100 : 0;

  tfootEl.innerHTML = `
    <tr>
      <td colspan="5" class="px-4 py-3.5 text-start">รวมทั้งหมด (${holdings.length} กองทุน)</td>
      <td class="px-4 py-3.5 text-end tabular-nums">${displayMoney(summary.totalPrincipal)}</td>
      <td class="px-4 py-3.5 text-end tabular-nums">${displayMoney(summary.totalDividendReinvested)}</td>
      <td class="px-4 py-3.5 text-end tabular-nums">${displayMoney(summary.totalMarketValue)}</td>
      <td class="px-4 py-3.5 text-end tabular-nums ${totalPLColor}">
        <div>${displayMoney(totalPL, { signed: true })}</div>
        <div class="text-xs">${formatPercent(summary.netPLPercent, true)}</div>
      </td>
      <td class="px-4 py-3.5 text-end tabular-nums">${formatPercent(totalAlloc)}</td>
    </tr>
  `;
}

/* ---------- Full Render ---------- */

function renderDashboard() {
  const { funds, transactions } = getFilteredData();
  const portfolio = calculatePortfolio(funds, transactions);
  currentPortfolio = portfolio;

  renderStats(portfolio.summary);
  renderAllocationChart(portfolio.holdings);
  renderMonthlyChart(portfolio.monthlySeries);
  renderHoldingsTable(portfolio.holdings, portfolio.summary);
  ensureResizeObserver();
}

/* ---------- Data Loading & Actions ---------- */

async function loadDashboardData() {
  const [funds, transactions] = await Promise.all([
    getAllFunds(),
    getAllTransactions(),
  ]);

  allFunds = funds;
  allTransactions = transactions;

  const fullPortfolio = calculatePortfolio(allFunds, allTransactions);
  populatePlatformFilter(fullPortfolio.platforms);
  renderDashboard();
}

function setSyncButtonLoading(loading) {
  const btn = els.syncNavBtn();
  const icon = els.syncNavIcon();
  const text = els.syncNavBtnText();
  if (btn) btn.disabled = loading;
  if (icon) icon.classList.toggle('animate-spin', loading);
  if (text) text.textContent = loading ? 'กำลังอัปเดต...' : 'อัปเดตราคา NAV';
}

async function handleSyncNav() {
  if (isSyncing) return;

  if (!isNavApiConfigured()) {
    showToast(
      'ยังไม่ได้ตั้งค่า VITE_NAV_API_URL กรุณาตั้งค่า Google Apps Script Web App URL ในไฟล์ .env ก่อนดึงราคา NAV',
      'warning',
    );
    return;
  }

  if (allFunds.length === 0) {
    showToast('ยังไม่มีรายชื่อกองทุนสำหรับอัปเดตราคา NAV', 'info');
    return;
  }

  isSyncing = true;
  setSyncButtonLoading(true);

  try {
    const result = await syncAllFundNavs(allFunds);
    allFunds = await getAllFunds();
    renderDashboard();

    if (result.updated === 0 && result.failed === 0) {
      showToast(
        `ไม่มีกองทุนแบบ Settrade ที่ต้องอัปเดต (ข้าม Manual ${result.skipped} กองทุน)`,
        'info',
      );
    } else if (result.failed > 0 && result.updated > 0) {
      showToast(
        `อัปเดตราคา NAV สำเร็จ ${result.updated} กองทุน, ไม่สำเร็จ ${result.failed} กองทุน`,
        'warning',
      );
    } else if (result.failed > 0) {
      showToast(
        `อัปเดตราคา NAV ไม่สำเร็จ ${result.failed} กองทุน`,
        'error',
      );
    } else {
      showToast(`อัปเดตราคา NAV สำเร็จ ${result.updated} กองทุน`, 'success');
    }
  } catch (err) {
    console.error('[dashboard] sync NAV error:', err);
    showToast(err?.message || 'เกิดข้อผิดพลาดในการอัปเดตราคา NAV', 'error');
  } finally {
    isSyncing = false;
    setSyncButtonLoading(false);
  }
}

/* ---------- Event Listeners & Boot ---------- */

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
      renderDashboard();
    });
  }

  const platformSelect = els.platformFilter();
  if (platformSelect) {
    platformSelect.addEventListener('change', (e) => {
      selectedPlatform = e.target.value || 'ALL';
      renderDashboard();
    });
  }

  const syncBtn = els.syncNavBtn();
  if (syncBtn) {
    syncBtn.addEventListener('click', handleSyncNav);
  }

  const handleExportFunds = (format) => {
    if (!currentPortfolio) {
      showToast('ยังไม่มีข้อมูลสำหรับออกรายงาน', 'warning');
      return;
    }
    const platformLabel =
      selectedPlatform === 'ALL' ? 'ทุกแพลตฟอร์ม' : selectedPlatform;
    try {
      exportFundsDashboardReport(format, {
        portfolio: currentPortfolio,
        platformLabel,
      });
      if (format === 'csv') {
        showToast('ดาวน์โหลดรายงาน CSV เรียบร้อยแล้ว', 'success');
      }
    } catch (err) {
      console.error('[dashboard] export report error:', err);
      showToast(err?.message || 'ไม่สามารถออกรายงานได้', 'error');
    }
  };

  const exportCsvBtn = els.exportFundsCsvBtn();
  if (exportCsvBtn) {
    exportCsvBtn.addEventListener('click', () => handleExportFunds('csv'));
  }

  const exportPdfBtn = els.exportFundsPdfBtn();
  if (exportPdfBtn) {
    exportPdfBtn.addEventListener('click', () => handleExportFunds('pdf'));
  }

  window.addEventListener('fp:theme-changed', () => {
    renderDashboard();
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
    await loadDashboardData();
  } catch (err) {
    console.error('[dashboard] load data error:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลพอร์ตได้', 'error');
  }
});
