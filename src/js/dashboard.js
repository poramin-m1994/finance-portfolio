import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart } from 'echarts/charts';
import { GridComponent, MarkLineComponent, MarkPointComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  MarkLineComponent,
  MarkPointComponent,
  TooltipComponent,
  CanvasRenderer,
]);

/* ---------- Theme colors ---------- */

// resolve a Sedap token (hex, color-mix, …) to rgba() so ECharts can use and blend it
const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
const color = (name, alpha = 1) => {
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return `rgba(${r}, ${g}, ${b}, ${((a / 255) * alpha).toFixed(3)})`;
};

const font = getComputedStyle(document.body).fontFamily;
const t = {
  font,
  muted: color('text-color-muted'),
  subtle: color('text-color-subtle'),
  text: color('text-color-default'),
  grid: color('border-color-subtle'),
  info: color('color-info'),
  danger: color('color-danger'),
  warning: color('color-warning'),
};

// tooltip card styled like the design: white, rounded, soft shadow
const tooltip = {
  backgroundColor: '#fff',
  borderWidth: 0,
  padding: [12, 22],
  extraCssText: 'box-shadow: 0 10px 30px rgb(0 0 0 / 0.08); border-radius: 14px;',
  textStyle: { fontFamily: font, color: t.muted, fontSize: 16 },
};

/* ---------- Pie charts (donuts) ---------- */

const pies = [...document.querySelectorAll('[data-pie]')];
const pieOptions = (el, { asPie = false } = {}) => {
  const value = Number(el.dataset.value);
  const c = el.dataset.color;
  return {
    series: [
      {
        type: 'pie',
        radius: [asPie ? '0%' : '50%', '100%'],
        startAngle: 90,
        silent: true,
        label: { show: false },
        animationDuration: 900,
        data: [
          { value, itemStyle: { color: color(`color-${c}`) } },
          { value: 100 - value, itemStyle: { color: color(`color-${c}`, 0.15) } },
        ],
      },
    ],
  };
};

/* ---------- Chart order (area line) ---------- */

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEK_START = new Date(2020, 9, 18); // Sunday, Oct 18th 2020
// [position on the week axis, orders]: two readings a day, shaped like the design
const orders = [
  [0, 158],
  [0.85, 383],
  [1.35, 290],
  [2.0, 456],
  [2.25, 396],
  [2.75, 231],
  [3.05, 257],
  [3.45, 218],
  [3.95, 337],
  [4.45, 158],
  [4.85, 277],
  [5.2, 244],
  [5.95, 455],
  [6.3, 429],
];

const ordinal = (n) =>
  n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10] ?? 'th');
const orderDate = (x) => {
  const d = new Date(WEEK_START);
  d.setDate(d.getDate() + Math.floor(x));
  return `${d.toLocaleString('en', { month: 'short' })} ${ordinal(d.getDate())}, ${d.getFullYear()}`;
};

const orderOptions = () => ({
  textStyle: { fontFamily: font },
  grid: { top: 30, right: 14, bottom: 34, left: 14 },
  tooltip: {
    ...tooltip,
    trigger: 'axis',
    confine: true, // keep the card inside the chart
    axisPointer: { type: 'none' },
    // sit up-right of the hovered point, like the design
    position: (point, _params, _dom, _rect, size) => [point[0] + 26, point[1] - size.contentSize[1] - 6],
    formatter: ([p]) =>
      `<div style="line-height:1.5"><b style="color:${t.muted}">${p.value[1]}</b> Order<br/>` +
      `<span style="color:${t.subtle};font-size:14px">${orderDate(p.value[0])}</span></div>`,
  },
  xAxis: {
    type: 'value',
    min: 0,
    max: 6.3,
    interval: 1,
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { show: false },
    axisLabel: {
      color: t.text,
      fontSize: 15,
      margin: 18,
      formatter: (v) => days[v] ?? '',
      showMaxLabel: false,
      hideOverlap: true,
    },
  },
  yAxis: { type: 'value', min: 0, max: 500, show: false },
  series: [
    {
      type: 'line',
      data: orders,
      smooth: 0.45,
      // the dot only appears on hover
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 20,
      itemStyle: {
        color: t.info,
        borderColor: '#fff',
        borderWidth: 5,
        shadowBlur: 10,
        shadowColor: 'rgba(0,0,0,0.15)',
      },
      emphasis: { scale: false, lineStyle: { width: 4 } },
      lineStyle: { width: 4, color: t.info },
      areaStyle: {
        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: color('color-info', 0.45) },
          { offset: 1, color: color('color-info', 0) },
        ]),
      },
    },
  ],
});

/* ---------- Total revenue (two smooth lines) ---------- */

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Des'];
const rev2020 = [10, 17, 17.5, 20, 30, 38.753, 30, 20, 19, 22.5, 24.2, 23.4];
const rev2021 = [22, 21, 11.5, 27, 36, 21, 30.5, 36, 26, 12.657, 31, 36.4];
const MARK_2020 = 5; // Jun
const MARK_2021 = 9; // Oct
const money = (k) => `$ ${(k * 1000).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// narrow: the October tag sits left of its point so it isn't clipped at the chart's right edge
const revenueOptions = (narrow = false) => {
  const line = (name, data, c, mark, tagColor) => ({
    name,
    type: 'line',
    data,
    smooth: 0.5,
    symbol: 'circle',
    symbolSize: (_, p) => (p.dataIndex === mark ? 14 : 0),
    showAllSymbol: true,
    lineStyle: { width: 3, color: c },
    itemStyle: { color: c },
    markLine: {
      silent: true,
      symbol: 'none',
      lineStyle: { color: c, type: [6, 6], width: 1.5 },
      label: { show: false },
      data: [{ xAxis: mark }],
    },
    markPoint: {
      symbol: 'rect',
      symbolSize: 1,
      data: [{ coord: [mark, data[mark]], value: money(data[mark]) }],
      label: {
        show: true,
        position: name === '2020' ? [-42, -52] : narrow ? [-96, -10] : [14, -10],
        formatter: ({ value }) => value,
        color: c,
        fontSize: 12,
        fontFamily: font,
        backgroundColor: tagColor,
        padding: [6, 10],
      },
    },
  });

  return {
    textStyle: { fontFamily: font },
    grid: { top: 56, right: 10, bottom: 70, left: 64 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: t.grid } },
      valueFormatter: (v) => money(v),
    },
    xAxis: {
      type: 'category',
      data: months,
      boundaryGap: false,
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: true, lineStyle: { color: t.grid } },
      axisLabel: {
        interval: 0,
        hideOverlap: true, // narrow screens drop colliding months
        margin: 22,
        // a small marker above each month; the marked months are filled with their series color
        formatter: (m, i) => `${i === MARK_2020 ? '{info|}' : i === MARK_2021 ? '{danger|}' : '{dot|}'}\n${m}`,
        color: t.subtle,
        fontSize: 15,
        lineHeight: 34,
        rich: {
          dot: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: t.subtle },
          info: { width: 9, height: 9, borderRadius: 5, backgroundColor: t.info },
          danger: { width: 9, height: 9, borderRadius: 5, backgroundColor: t.danger },
        },
      },
    },
    yAxis: {
      type: 'value',
      min: 10,
      max: 40,
      interval: 10,
      axisLabel: { color: t.subtle, fontSize: 15, margin: 30, formatter: (v) => `$${v}k` },
      splitLine: { show: false },
    },
    series: [
      line('2020', rev2020, t.info, MARK_2020, color('color-info', 0.15)),
      line('2021', rev2021, t.danger, MARK_2021, color('color-danger', 0.15)),
    ],
  };
};

/* ---------- Customer map (bars) ---------- */

const mapData = {
  weekly: { labels: ['Sun', 'Sun', 'Sun', 'Sun', 'Sun', 'Sun', 'Sun'], values: [60, 80, 40, 68, 60, 25, 60] },
  monthly: { labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'], values: [45, 62, 70, 38, 74, 56, 66] },
};

const mapOptions = (range = 'weekly') => ({
  textStyle: { fontFamily: font },
  grid: { top: 10, right: 0, bottom: 32, left: 34 },
  tooltip: { ...tooltip, trigger: 'axis', axisPointer: { type: 'none' } },
  xAxis: {
    type: 'category',
    data: mapData[range].labels,
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: t.subtle, fontSize: 15, margin: 22 },
  },
  yAxis: {
    type: 'value',
    min: 0,
    max: 80,
    interval: 20,
    axisLabel: { color: t.subtle, fontSize: 15, margin: 24 },
    splitLine: { lineStyle: { color: t.grid } },
  },
  series: [
    {
      type: 'bar',
      name: 'Customers',
      barWidth: 13,
      data: mapData[range].values.map((value, i) => ({ value, itemStyle: { color: i % 2 ? t.warning : t.danger } })),
    },
  ],
});

/* ---------- Render ---------- */

const charts = [];
const mount = (el, options) => {
  if (!el) return null;
  const chart = echarts.init(el);
  chart.setOption(options);
  charts.push({ el, chart });
  return chart;
};

pies.forEach((el) => mount(el, pieOptions(el)));
mount(document.getElementById('orderChart'), orderOptions());
const revenueEl = document.getElementById('revenueChart');
const isNarrow = () => revenueEl.clientWidth < 560;
let revenueNarrow = revenueEl ? isNarrow() : false;
const revenue = mount(revenueEl, revenueOptions(revenueNarrow));
const map = mount(document.getElementById('mapChart'), mapOptions());

const resize = new ResizeObserver((entries) =>
  entries.forEach(({ target }) => {
    charts.find(({ el }) => el === target)?.chart.resize();
    if (target === revenueEl && isNarrow() !== revenueNarrow) {
      revenueNarrow = isNarrow();
      revenue.setOption(revenueOptions(revenueNarrow));
    }
  }),
);
charts.forEach(({ el }) => resize.observe(el));

/* ---------- Card controls ---------- */

// Pie card: "Show Value" toggles the % discs, "Chart" switches donuts to full pies
document.addEventListener('change', (event) => {
  const toggle = event.target.closest('[data-pie-toggle]');
  if (!toggle) return;
  if (toggle.dataset.pieToggle === 'value') {
    document
      .querySelectorAll('[data-pie-label]')
      .forEach((label) => label.classList.toggle('invisible', !toggle.checked));
  } else {
    pies.forEach((el) => echarts.getInstanceByDom(el)?.setOption(pieOptions(el, { asPie: toggle.checked })));
  }
});

// Customer map: Weekly / Monthly
document.addEventListener('click', (event) => {
  const option = event.target.closest('[data-map-option]');
  if (!option) return;
  map?.setOption(mapOptions(option.dataset.mapOption));
  document.querySelectorAll('[data-map-option]').forEach((o) => o.classList.toggle('active', o === option));
  document.querySelector('[data-map-label]').firstChild.textContent = `${option.textContent} `;
});

// Filter periode: show the picked range
document.addEventListener('click', (event) => {
  const option = event.target.closest('[data-period-option]');
  if (!option) return;
  document.querySelector('[data-period]').textContent = option.textContent;
  document.querySelectorAll('[data-period-option]').forEach((o) => o.classList.toggle('active', o === option));
});
