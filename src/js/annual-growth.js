import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

import { requireAuth } from './auth.js';
import {
  getAllAnnualSnapshots,
  createAnnualSnapshot,
  updateAnnualSnapshot,
  deleteAnnualSnapshot,
} from './services/annual-snapshots.service.js';
import { calculateAnnualGrowth } from './services/annual-growth.calc.js';
import { validateAnnualSnapshotInput } from './dto/annual-snapshot.dto.js';
import { getAllFunds } from './services/funds.service.js';
import { getAllTransactions } from './services/transactions.service.js';
import { calculatePortfolio } from './services/portfolio.calc.js';
import { getAllUsStocks } from './services/us-stocks.service.js';
import { getAllUsTransactions } from './services/us-transactions.service.js';
import { getUsdThbRate } from './services/fx.service.js';
import { calculateUsPortfolio } from './services/us-portfolio.calc.js';
import { calculateOverviewPortfolio, ASSET_TYPES } from './services/overview.calc.js';
import { exportAnnualGrowthReport } from './services/report.service.js';
import {
  formatTHB,
  formatFxRate,
  formatPercent,
  showToast,
  escapeHtml,
} from './utils/format.js';

echarts.use([
  BarChart,
  LineChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

/* ---------- Constants & Helpers ---------- */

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

function formatCompactTHB(v) {
  const n = Number(v) || 0;
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}฿${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}฿${(abs / 1_000).toFixed(0)}k`;
  return `${sign}฿${abs.toFixed(0)}`;
}

/* ---------- State ---------- */

let snapshots = [];
let currentGrowthData = { rows: [], summary: {} };
let currentFxRate = 34.0;
let modalFxRate = 34.0;
let isSaving = false;
let isSweeping = false;

let hideAmounts = (() => {
  try {
    return localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
})();

let growthChart = null;
let resizeObserver = null;

function displayTHB(value, { signed = false } = {}) {
  if (hideAmounts) return MASKED_AMOUNT;
  const n = Number(value) || 0;
  const prefix = signed && n > 0 ? '+' : '';
  return `${prefix}${formatTHB(n)}`;
}

/* ---------- DOM Elements ---------- */

const els = {
  authLoading: () => document.getElementById('auth-loading'),
  annualHeaderSubtitle: () => document.getElementById('annualHeaderSubtitle'),
  togglePrivacyBtn: () => document.getElementById('togglePrivacyBtn'),
  privacyIconHide: () => document.getElementById('privacyIconHide'),
  privacyIconShow: () => document.getElementById('privacyIconShow'),
  togglePrivacyLabel: () => document.getElementById('togglePrivacyLabel'),
  exportAnnualCsvBtn: () => document.getElementById('exportAnnualCsvBtn'),
  exportAnnualPdfBtn: () => document.getElementById('exportAnnualPdfBtn'),
  openAddSnapshotBtn: () => document.getElementById('openAddSnapshotBtn'),
  openAddSnapshotEmptyBtn: () => document.getElementById('openAddSnapshotEmptyBtn'),

  statLatestValue: () => document.getElementById('statLatestValue'),
  statLatestYearLabel: () => document.getElementById('statLatestYearLabel'),
  statLatestYoYIcon: () => document.getElementById('statLatestYoYIcon'),
  statLatestYoYPct: () => document.getElementById('statLatestYoYPct'),
  statLatestYoYAmount: () => document.getElementById('statLatestYoYAmount'),
  statCagrPercent: () => document.getElementById('statCagrPercent'),
  statTotalGrowthLabel: () => document.getElementById('statTotalGrowthLabel'),
  statYearCount: () => document.getElementById('statYearCount'),
  statYearRange: () => document.getElementById('statYearRange'),

  annualGrowthChart: () => document.getElementById('annualGrowthChart'),
  annualGrowthChartEmpty: () => document.getElementById('annualGrowthChartEmpty'),

  annualTableWrap: () => document.getElementById('annualTableWrap'),
  annualTableBody: () => document.getElementById('annualTableBody'),
  annualTableEmpty: () => document.getElementById('annualTableEmpty'),

  snapshotModal: () => document.getElementById('snapshotModal'),
  snapshotModalTitle: () => document.getElementById('snapshotModalTitle'),
  closeSnapshotModalBtn: () => document.getElementById('closeSnapshotModalBtn'),
  cancelSnapshotModalBtn: () => document.getElementById('cancelSnapshotModalBtn'),
  snapshotForm: () => document.getElementById('snapshotForm'),
  snapshotId: () => document.getElementById('snapshotId'),
  snapshotFormError: () => document.getElementById('snapshotFormError'),
  liveSweepBanner: () => document.getElementById('liveSweepBanner'),
  liveSweepText: () => document.getElementById('liveSweepText'),
  sweepLiveBtn: () => document.getElementById('sweepLiveBtn'),
  sweepLiveIcon: () => document.getElementById('sweepLiveIcon'),
  sweepLiveBtnText: () => document.getElementById('sweepLiveBtnText'),

  snapshotYear: () => document.getElementById('snapshotYear'),
  snapshotFundsValue: () => document.getElementById('snapshotFundsValue'),
  snapshotUsStocksValue: () => document.getElementById('snapshotUsStocksValue'),
  snapshotOtherValue: () => document.getElementById('snapshotOtherValue'),
  snapshotTotalValue: () => document.getElementById('snapshotTotalValue'),
  snapshotNote: () => document.getElementById('snapshotNote'),
  saveSnapshotBtn: () => document.getElementById('saveSnapshotBtn'),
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

/* ---------- Render Stats ---------- */

function renderStats(growthData) {
  const { summary } = growthData;
  const hasData = (summary.yearCount || 0) > 0;

  const subtitleEl = els.annualHeaderSubtitle();
  if (subtitleEl) {
    const yearInfo = hasData
      ? `ข้อมูลล่าสุดปี ${summary.latestYear}`
      : 'ยังไม่มีข้อมูลรายปี';
    subtitleEl.textContent = `${yearInfo} • เรท USD/THB ปัจจุบัน: ฿${formatFxRate(currentFxRate)}`;
  }

  // 1) Latest portfolio value
  const latestValEl = els.statLatestValue();
  const latestYearEl = els.statLatestYearLabel();
  if (latestValEl) {
    latestValEl.textContent = hasData ? displayTHB(summary.latestValueThb) : '฿0.00';
  }
  if (latestYearEl) {
    latestYearEl.textContent = hasData ? `ปี ค.ศ. ${summary.latestYear}` : 'ยังไม่มีข้อมูล';
  }

  // 2) YoY Growth
  const yoyPctEl = els.statLatestYoYPct();
  const yoyAmtEl = els.statLatestYoYAmount();
  const yoyIconEl = els.statLatestYoYIcon();
  const yoyPct = Number(summary.latestGrowthPercent) || 0;
  const yoyAmt = Number(summary.latestGrowthAmountThb) || 0;
  const isBase = Boolean(summary.latestIsBaseYear);
  const isNegative = hasData && !isBase && yoyAmt < 0;
  const isPositive = hasData && !isBase && yoyAmt > 0;

  if (yoyPctEl) {
    yoyPctEl.classList.remove('text-primary', 'text-danger', 'text-muted', 'text-info');
    if (!hasData) {
      yoyPctEl.textContent = '—';
      yoyPctEl.classList.add('text-muted');
    } else if (isBase) {
      yoyPctEl.textContent = '100.00%';
      yoyPctEl.classList.add('text-info');
    } else {
      yoyPctEl.textContent = formatPercent(yoyPct, true);
      yoyPctEl.classList.add(
        isPositive ? 'text-primary' : isNegative ? 'text-danger' : 'text-muted',
      );
    }
  }

  if (yoyAmtEl) {
    if (!hasData) {
      yoyAmtEl.textContent = '—';
    } else if (isBase) {
      yoyAmtEl.textContent = `ปีฐาน (${summary.latestYear})`;
    } else {
      yoyAmtEl.textContent = `${displayTHB(yoyAmt, { signed: true })} จากปีก่อน`;
    }
  }

  if (yoyIconEl) {
    yoyIconEl.classList.remove(
      'bg-primary-lighter',
      'text-primary',
      'bg-danger-lighter',
      'text-danger',
      'bg-info-lighter',
      'text-info',
    );
    if (isNegative) {
      yoyIconEl.classList.add('bg-danger-lighter', 'text-danger');
    } else if (hasData && isBase) {
      yoyIconEl.classList.add('bg-info-lighter', 'text-info');
    } else {
      yoyIconEl.classList.add('bg-primary-lighter', 'text-primary');
    }
  }

  // 3) CAGR
  const cagrEl = els.statCagrPercent();
  const totalGrowthEl = els.statTotalGrowthLabel();
  const hasCagr = summary.cagrPercent !== null && summary.cagrPercent !== undefined;
  if (cagrEl) {
    cagrEl.classList.remove('text-primary', 'text-danger', 'text-muted');
    if (hasCagr) {
      const cagr = Number(summary.cagrPercent) || 0;
      cagrEl.textContent = formatPercent(cagr, true);
      cagrEl.classList.add(
        cagr > 0 ? 'text-primary' : cagr < 0 ? 'text-danger' : 'text-muted',
      );
    } else {
      cagrEl.textContent = '—';
      cagrEl.classList.add('text-muted');
    }
  }
  if (totalGrowthEl) {
    if (hasCagr) {
      totalGrowthEl.textContent = `เติบโตสะสม ${formatPercent(summary.totalGrowthPercent, true)} (${displayTHB(summary.totalGrowthAmountThb, { signed: true })})`;
    } else {
      totalGrowthEl.textContent = 'ต้องมีอย่างน้อย 2 ปี';
    }
  }

  // 4) Year count
  const yearCountEl = els.statYearCount();
  const yearRangeEl = els.statYearRange();
  if (yearCountEl) {
    yearCountEl.textContent = `${summary.yearCount || 0} ปี`;
  }
  if (yearRangeEl) {
    if (!hasData) {
      yearRangeEl.textContent = '—';
    } else if (summary.firstYear === summary.latestYear) {
      yearRangeEl.textContent = `ปี ${summary.firstYear}`;
    } else {
      yearRangeEl.textContent = `${summary.firstYear} – ${summary.latestYear}`;
    }
  }
}

/* ---------- Render Combo Chart ---------- */

function ensureResizeObserver() {
  if (resizeObserver) return;
  resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === els.annualGrowthChart() && growthChart) {
        growthChart.resize();
      }
    }
  });
  const chartEl = els.annualGrowthChart();
  if (chartEl) resizeObserver.observe(chartEl);
}

function renderChart(rows) {
  const chartEl = els.annualGrowthChart();
  const emptyEl = els.annualGrowthChartEmpty();
  if (!chartEl || !emptyEl) return;

  if (!rows || rows.length === 0) {
    chartEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    if (growthChart) growthChart.clear();
    return;
  }

  chartEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  emptyEl.classList.remove('flex');

  if (!growthChart) {
    growthChart = echarts.init(chartEl);
  }

  const font = getFontFamily();
  const theme = getChartTheme();
  const years = rows.map((r) => String(r.year));
  const values = rows.map((r) => Number((r.totalValueThb || 0).toFixed(2)));
  const growthPcts = rows.map((r) => Number((r.growthPercent || 0).toFixed(2)));

  growthChart.setOption(
    {
      textStyle: { fontFamily: font },
      grid: { top: 48, right: 56, bottom: 40, left: 64 },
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
          const row = rows[idx];
          if (!row) return '';
          const growthLine = row.isBaseYear
            ? `<div>สถานะ: <b style="color:#2d9cdb">ปีฐาน (100.00%)</b></div>`
            : `<div>เปลี่ยนแปลง: <b>${displayTHB(row.growthAmountThb, { signed: true })}</b></div>
               <div>โตขึ้นจากปีก่อน: <b style="color:${row.growthPercent >= 0 ? '#00b074' : '#ff5b5b'}">${formatPercent(row.growthPercent, true)}</b></div>`;
          return `
            <div style="line-height:1.65">
              <div style="font-weight:700;margin-bottom:4px">ปี ${escapeHtml(String(row.year))}</div>
              <div>มูลค่าพอร์ตรวม: <b>${displayTHB(row.totalValueThb)}</b></div>
              ${growthLine}
              ${
                row.note
                  ? `<div style="margin-top:4px;font-size:12px;color:${theme.textSubtle}">${escapeHtml(row.note)}</div>`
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
        data: years,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: { color: theme.textSubtle, fontSize: 12, margin: 12 },
      },
      yAxis: [
        {
          type: 'value',
          name: 'มูลค่า (THB)',
          nameTextStyle: { color: theme.textSubtle, fontSize: 11, padding: [0, 0, 4, 0] },
          axisLabel: {
            color: theme.textSubtle,
            fontSize: 12,
            formatter: (val) => (hideAmounts ? MASKED_AMOUNT : formatCompactTHB(val)),
          },
          splitLine: { lineStyle: { color: theme.splitLine } },
        },
        {
          type: 'value',
          name: 'YoY (%)',
          nameTextStyle: { color: theme.textSubtle, fontSize: 11, padding: [0, 0, 4, 0] },
          axisLabel: {
            color: theme.textSubtle,
            fontSize: 12,
            formatter: (val) => `${val}%`,
          },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: 'มูลค่าพอร์ตรวม (THB)',
          type: 'bar',
          yAxisIndex: 0,
          barMaxWidth: 42,
          itemStyle: {
            color: '#00b074',
            borderRadius: [8, 8, 0, 0],
          },
          data: values,
        },
        {
          name: 'โตขึ้นจากปีก่อน (%)',
          type: 'line',
          yAxisIndex: 1,
          smooth: 0.3,
          symbol: 'circle',
          symbolSize: 8,
          lineStyle: { width: 3, color: '#2d9cdb' },
          itemStyle: { color: '#2d9cdb', borderColor: theme.cardBg, borderWidth: 2 },
          data: growthPcts,
        },
      ],
    },
    true,
  );

  growthChart.resize();
}

/* ---------- Render Table ---------- */

function renderTable(rows) {
  const wrapEl = els.annualTableWrap();
  const tbodyEl = els.annualTableBody();
  const emptyEl = els.annualTableEmpty();
  if (!wrapEl || !tbodyEl || !emptyEl) return;

  if (!rows || rows.length === 0) {
    wrapEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    emptyEl.classList.add('flex');
    tbodyEl.innerHTML = '';
    return;
  }

  wrapEl.classList.remove('hidden');
  emptyEl.classList.add('hidden');
  emptyEl.classList.remove('flex');

  tbodyEl.innerHTML = rows
    .map((row) => {
      const hasFunds = Number(row.fundsValueThb) > 0;
      const hasUs = Number(row.usStocksValueThb) > 0;
      const hasOther = Number(row.otherValueThb) > 0;

      let changeCellHtml = '';
      let pctBadgeHtml = '';

      if (row.isBaseYear) {
        changeCellHtml = '<span class="text-subtle">—</span>';
        pctBadgeHtml =
          '<span class="inline-flex items-center rounded-full bg-info-lighter px-2.5 py-0.5 text-xs font-semibold text-info">ปีฐาน (100.00%)</span>';
      } else {
        const diff = Number(row.growthAmountThb) || 0;
        const pct = Number(row.growthPercent) || 0;
        const colorCls =
          diff > 0 ? 'text-primary' : diff < 0 ? 'text-danger' : 'text-muted';
        const badgeCls =
          pct > 0
            ? 'bg-primary-lighter text-primary'
            : pct < 0
              ? 'bg-danger-lighter text-danger'
              : 'bg-subtle text-subtle';

        changeCellHtml = `<span class="font-semibold ${colorCls}">${displayTHB(diff, { signed: true })}</span>`;
        pctBadgeHtml = `<span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${badgeCls}">${formatPercent(pct, true)}</span>`;
      }

      return `
        <tr class="transition-colors hover:bg-subtle/40">
          <td class="px-4 py-3.5 text-center align-middle font-bold text-muted tabular-nums">${escapeHtml(String(row.year))}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${hasFunds ? displayTHB(row.fundsValueThb) : '<span class="text-subtle">—</span>'}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${hasUs ? displayTHB(row.usStocksValueThb) : '<span class="text-subtle">—</span>'}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${hasOther ? displayTHB(row.otherValueThb) : '<span class="text-subtle">—</span>'}</td>
          <td class="px-4 py-3.5 text-end align-middle font-bold text-muted tabular-nums">${displayTHB(row.totalValueThb)}</td>
          <td class="px-4 py-3.5 text-end align-middle tabular-nums">${changeCellHtml}</td>
          <td class="px-4 py-3.5 text-end align-middle">${pctBadgeHtml}</td>
          <td class="px-4 py-3.5 align-middle text-xs text-subtle max-w-[200px] truncate" title="${escapeHtml(row.note || '')}">
            ${row.note ? escapeHtml(row.note) : '<span class="text-subtle/60">—</span>'}
          </td>
          <td class="px-4 py-3.5 text-end align-middle">
            <div class="inline-flex items-center justify-end gap-1.5">
              <button
                type="button"
                class="btn btn-sm btn-subtle-info rounded-lg px-2.5 py-1 text-xs font-medium"
                data-action="edit"
                data-id="${escapeHtml(row.id)}"
              >
                แก้ไข
              </button>
              <button
                type="button"
                class="btn btn-sm btn-subtle-danger rounded-lg px-2.5 py-1 text-xs font-medium"
                data-action="delete"
                data-id="${escapeHtml(row.id)}"
              >
                ลบ
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

/* ---------- Full Render ---------- */

function renderPage() {
  currentGrowthData = calculateAnnualGrowth(snapshots);
  renderStats(currentGrowthData);
  renderChart(currentGrowthData.rows);
  renderTable(currentGrowthData.rows);
  ensureResizeObserver();
}

/* ---------- Data Loading & Live Sweep ---------- */

async function loadInitialData() {
  const [loadedSnapshots, fx] = await Promise.all([
    getAllAnnualSnapshots(),
    getUsdThbRate(),
  ]);
  snapshots = Array.isArray(loadedSnapshots) ? loadedSnapshots : [];
  currentFxRate = Number(fx?.rate) > 0 ? Number(fx.rate) : 34.0;
  renderPage();
}

function setSweepLoading(loading) {
  const btn = els.sweepLiveBtn();
  const icon = els.sweepLiveIcon();
  const text = els.sweepLiveBtnText();
  if (btn) btn.disabled = loading;
  if (icon) icon.classList.toggle('animate-spin', loading);
  if (text) text.textContent = loading ? 'กำลังดึงยอด...' : 'ดึงยอดพอร์ตปัจจุบัน';
}

async function sweepLivePortfolio({ silent = false } = {}) {
  if (isSweeping) return;
  isSweeping = true;
  setSweepLoading(true);

  const sweepTextEl = els.liveSweepText();
  if (sweepTextEl) {
    sweepTextEl.textContent = 'กำลังดึงมูลค่าพอร์ตกองทุนและหุ้นสหรัฐฯ ปัจจุบัน...';
  }

  try {
    const [funds, fundTxs, usStocks, usTxs, fx] = await Promise.all([
      getAllFunds(),
      getAllTransactions(),
      getAllUsStocks(),
      getAllUsTransactions(),
      getUsdThbRate(),
    ]);

    const rate = Number(fx?.rate) > 0 ? Number(fx.rate) : currentFxRate;
    currentFxRate = rate;
    modalFxRate = rate;

    const fundsPortfolio = calculatePortfolio(funds, fundTxs);
    const usPortfolio = calculateUsPortfolio(usStocks, usTxs, rate);
    const overview = calculateOverviewPortfolio({
      fundsPortfolio,
      usPortfolio,
      currentFxRate: rate,
    });

    const mfType = overview.assetTypes.find((a) => a.key === ASSET_TYPES.MUTUAL_FUND);
    const usType = overview.assetTypes.find((a) => a.key === ASSET_TYPES.US_STOCK);

    const fundsVal = Number((mfType?.marketValueThb || 0).toFixed(2));
    const usVal = Number((usType?.marketValueThb || 0).toFixed(2));
    const otherVal = Number(els.snapshotOtherValue()?.value) || 0;
    const totalVal = Number((fundsVal + usVal + otherVal).toFixed(2));

    if (els.snapshotFundsValue()) els.snapshotFundsValue().value = fundsVal > 0 ? fundsVal.toFixed(2) : '';
    if (els.snapshotUsStocksValue()) els.snapshotUsStocksValue().value = usVal > 0 ? usVal.toFixed(2) : '';
    if (els.snapshotTotalValue()) els.snapshotTotalValue().value = totalVal > 0 ? totalVal.toFixed(2) : '';

    if (sweepTextEl) {
      sweepTextEl.textContent = `กวาดข้อมูลพอร์ตปัจจุบันมาตั้งต้นให้แล้ว (เรท USD/THB ฿${formatFxRate(rate)}) สามารถแก้ไขได้ก่อนบันทึก`;
    }
    if (!silent) {
      showToast('ดึงยอดพอร์ตปัจจุบันเรียบร้อยแล้ว', 'success');
    }
  } catch (err) {
    console.error('[annual-growth] sweep live portfolio error:', err);
    if (sweepTextEl) {
      sweepTextEl.textContent = 'ไม่สามารถดึงยอดพอร์ตปัจจุบันได้ กรุณากรอกตัวเลขด้วยตนเอง';
    }
    if (!silent) {
      showToast(err?.message || 'ไม่สามารถดึงยอดพอร์ตปัจจุบันได้', 'error');
    }
  } finally {
    isSweeping = false;
    setSweepLoading(false);
  }
}

/* ---------- Modal Helpers ---------- */

function showFormError(msg) {
  const el = els.snapshotFormError();
  if (!el) return;
  if (!msg) {
    el.textContent = '';
    el.classList.add('hidden');
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function openModal() {
  const modal = els.snapshotModal();
  if (!modal) return;
  modal.classList.remove('hidden');
  document.body.classList.add('overflow-hidden');
}

function closeModal() {
  const modal = els.snapshotModal();
  if (!modal) return;
  modal.classList.add('hidden');
  document.body.classList.remove('overflow-hidden');
  showFormError('');
}

function openAddModal() {
  showFormError('');
  modalFxRate = currentFxRate;

  if (els.snapshotModalTitle()) els.snapshotModalTitle().textContent = 'บันทึกข้อมูลรายปี';
  if (els.snapshotId()) els.snapshotId().value = '';
  if (els.snapshotYear()) els.snapshotYear().value = String(new Date().getFullYear());
  if (els.snapshotFundsValue()) els.snapshotFundsValue().value = '';
  if (els.snapshotUsStocksValue()) els.snapshotUsStocksValue().value = '';
  if (els.snapshotOtherValue()) els.snapshotOtherValue().value = '';
  if (els.snapshotTotalValue()) els.snapshotTotalValue().value = '';
  if (els.snapshotNote()) els.snapshotNote().value = '';

  openModal();
  sweepLivePortfolio({ silent: true });
}

function openEditModal(id) {
  const item = snapshots.find((s) => s.id === id);
  if (!item) return;

  showFormError('');
  modalFxRate = Number(item.fxRate) > 0 ? Number(item.fxRate) : currentFxRate;

  if (els.snapshotModalTitle()) els.snapshotModalTitle().textContent = `แก้ไขข้อมูลปี ${item.year}`;
  if (els.snapshotId()) els.snapshotId().value = item.id;
  if (els.snapshotYear()) els.snapshotYear().value = String(item.year);
  if (els.snapshotFundsValue()) {
    els.snapshotFundsValue().value =
      Number(item.fundsValueThb) > 0 ? Number(item.fundsValueThb).toFixed(2) : '';
  }
  if (els.snapshotUsStocksValue()) {
    els.snapshotUsStocksValue().value =
      Number(item.usStocksValueThb) > 0 ? Number(item.usStocksValueThb).toFixed(2) : '';
  }
  if (els.snapshotOtherValue()) {
    els.snapshotOtherValue().value =
      Number(item.otherValueThb) > 0 ? Number(item.otherValueThb).toFixed(2) : '';
  }
  if (els.snapshotTotalValue()) {
    els.snapshotTotalValue().value = Number(item.totalValueThb || 0).toFixed(2);
  }
  if (els.snapshotNote()) els.snapshotNote().value = item.note || '';
  if (els.liveSweepText()) {
    els.liveSweepText().textContent =
      'แก้ไขข้อมูลที่บันทึกไว้ หรือกดปุ่มด้านขวาเพื่อดึงยอดพอร์ตปัจจุบันมาแทนที่';
  }

  openModal();
}

function handleBreakdownInput() {
  const f = Number(els.snapshotFundsValue()?.value) || 0;
  const u = Number(els.snapshotUsStocksValue()?.value) || 0;
  const o = Number(els.snapshotOtherValue()?.value) || 0;
  const sum = f + u + o;
  if (sum > 0 && els.snapshotTotalValue()) {
    els.snapshotTotalValue().value = sum.toFixed(2);
  }
}

async function handleFormSubmit(e) {
  e.preventDefault();
  if (isSaving) return;

  showFormError('');

  const editingId = els.snapshotId()?.value?.trim() || '';
  const payload = {
    year: Number(els.snapshotYear()?.value),
    fundsValueThb: Number(els.snapshotFundsValue()?.value) || 0,
    usStocksValueThb: Number(els.snapshotUsStocksValue()?.value) || 0,
    otherValueThb: Number(els.snapshotOtherValue()?.value) || 0,
    totalValueThb: Number(els.snapshotTotalValue()?.value) || 0,
    fxRate: modalFxRate,
    note: els.snapshotNote()?.value?.trim() || '',
  };

  const validation = validateAnnualSnapshotInput(payload);
  if (!validation.valid) {
    showFormError(validation.errors.join(' • '));
    return;
  }

  // Prevent duplicate year
  const duplicate = snapshots.find(
    (s) => Number(s.year) === Number(payload.year) && s.id !== editingId,
  );
  if (duplicate) {
    const msg = `มีข้อมูลของปี ${payload.year} อยู่ในระบบแล้ว กรุณาแก้ไขรายการเดิมแทน`;
    showFormError(msg);
    showToast(msg, 'warning');
    return;
  }

  isSaving = true;
  const saveBtn = els.saveSnapshotBtn();
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'กำลังบันทึก...';
  }

  try {
    if (editingId) {
      await updateAnnualSnapshot(editingId, payload);
      showToast(`อัปเดตข้อมูลปี ${payload.year} เรียบร้อยแล้ว`, 'success');
    } else {
      await createAnnualSnapshot(payload);
      showToast(`บันทึกข้อมูลปี ${payload.year} เรียบร้อยแล้ว`, 'success');
    }

    snapshots = await getAllAnnualSnapshots();
    renderPage();
    closeModal();
  } catch (err) {
    console.error('[annual-growth] save error:', err);
    const msg = err?.message || 'ไม่สามารถบันทึกข้อมูลรายปีได้';
    showFormError(msg);
    showToast(msg, 'error');
  } finally {
    isSaving = false;
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'บันทึกข้อมูล';
    }
  }
}

async function handleDeleteSnapshot(id) {
  const item = snapshots.find((s) => s.id === id);
  if (!item) return;

  const confirmed = window.confirm(
    `ต้องการลบข้อมูลมูลค่าพอร์ตปี ${item.year} (${formatTHB(item.totalValueThb)}) ใช่หรือไม่?`,
  );
  if (!confirmed) return;

  try {
    await deleteAnnualSnapshot(id);
    snapshots = await getAllAnnualSnapshots();
    renderPage();
    showToast(`ลบข้อมูลปี ${item.year} เรียบร้อยแล้ว`, 'success');
  } catch (err) {
    console.error('[annual-growth] delete error:', err);
    showToast(err?.message || 'ไม่สามารถลบข้อมูลได้', 'error');
  }
}

function handleExport(format) {
  if (!currentGrowthData?.rows?.length) {
    showToast('ยังไม่มีข้อมูลรายปีสำหรับออกรายงาน', 'warning');
    return;
  }
  try {
    exportAnnualGrowthReport(format, { growthData: currentGrowthData });
    if (format === 'csv') {
      showToast('ดาวน์โหลดรายงาน CSV เรียบร้อยแล้ว', 'success');
    }
  } catch (err) {
    console.error('[annual-growth] export error:', err);
    showToast(err?.message || 'ไม่สามารถออกรายงานได้', 'error');
  }
}

/* ---------- Events & Boot ---------- */

function bindEvents() {
  els.togglePrivacyBtn()?.addEventListener('click', () => {
    hideAmounts = !hideAmounts;
    try {
      localStorage.setItem(PRIVACY_STORAGE_KEY, String(hideAmounts));
    } catch {
      // ignore storage errors
    }
    syncPrivacyButtonUI();
    renderPage();
  });

  els.exportAnnualCsvBtn()?.addEventListener('click', () => handleExport('csv'));
  els.exportAnnualPdfBtn()?.addEventListener('click', () => handleExport('pdf'));

  els.openAddSnapshotBtn()?.addEventListener('click', openAddModal);
  els.openAddSnapshotEmptyBtn()?.addEventListener('click', openAddModal);

  els.closeSnapshotModalBtn()?.addEventListener('click', closeModal);
  els.cancelSnapshotModalBtn()?.addEventListener('click', closeModal);
  els.snapshotModal()?.addEventListener('click', (e) => {
    if (e.target === els.snapshotModal()) closeModal();
  });

  els.sweepLiveBtn()?.addEventListener('click', () => sweepLivePortfolio({ silent: false }));

  els.snapshotFundsValue()?.addEventListener('input', handleBreakdownInput);
  els.snapshotUsStocksValue()?.addEventListener('input', handleBreakdownInput);
  els.snapshotOtherValue()?.addEventListener('input', handleBreakdownInput);

  els.snapshotForm()?.addEventListener('submit', handleFormSubmit);

  els.annualTableBody()?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (action === 'edit') {
      openEditModal(id);
    } else if (action === 'delete') {
      handleDeleteSnapshot(id);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const modal = els.snapshotModal();
      if (modal && !modal.classList.contains('hidden')) {
        closeModal();
      }
    }
  });

  window.addEventListener('fp:theme-changed', () => {
    renderPage();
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
    await loadInitialData();
  } catch (err) {
    console.error('[annual-growth] load data error:', err);
    showToast(err?.message || 'ไม่สามารถโหลดข้อมูลการเติบโตรายปีได้', 'error');
  }
});
