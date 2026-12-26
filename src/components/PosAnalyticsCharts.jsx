import { useId, useMemo, useState } from 'react';
import { OUTLET_LABELS } from '../utils/modifiers';
import { CATEGORY_LABELS, formatIDR } from '../utils/pos';
import {
  IconCash,
  IconCoffee,
  IconCreditCard,
  IconReceipt,
  IconTrendingUp,
} from './Icons';

function formatCompactIDR(val) {
  const n = Number(val) || 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}jt`;
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
  return `${sign}${abs}`;
}

export function computeDeltaPct(current, previous) {
  if (previous === null || previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Number((((current - previous) / Math.abs(previous)) * 100).toFixed(1));
}

/**
 * Monotonic-safe cubic Bezier SVG path builder so smooth curves never overshoot below/above neighboring peaks.
 */
function buildSmoothLinePath(points) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = (p1.x - p0.x) * 0.42;
    d += ` C ${(p0.x + dx).toFixed(1)} ${p0.y.toFixed(1)}, ${(p1.x - dx).toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildSmoothAreaPath(points, baselineY) {
  if (!points || points.length < 2) return '';
  const line = buildSmoothLinePath(points);
  const first = points[0];
  const last = points[points.length - 1];
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

/**
 * Deterministic client-side BI preview dataset (NEVER written to PostgreSQL).
 * Responds dynamically to ALL slicers: range, outlet, payment, source, orderType, category.
 */
export function buildDemoBiReport(range = '7d', outlet = 'all', filters = {}) {
  const outletFactor = outlet === 'blok-m' ? 0.56 : outlet === 'subud' ? 0.44 : 1;
  const payFactor =
    filters.payment === 'qris'
      ? 0.62
      : filters.payment === 'edc_bca'
        ? 0.24
        : filters.payment === 'cash'
          ? 0.14
          : filters.payment === 'split'
            ? 0.08
            : 1;
  const sourceFactor = filters.source === 'kasir' ? 0.64 : filters.source === 'table' ? 0.36 : 1;
  const typeFactor = filters.orderType === 'dine-in' ? 0.72 : filters.orderType === 'takeaway' ? 0.28 : 1;
  const catFactor =
    filters.category === 'coffee'
      ? 0.61
      : filters.category === 'non-coffee'
        ? 0.21
        : filters.category === 'pastry'
          ? 0.18
          : 1;
  const factor = outletFactor * payFactor * sourceFactor * typeFactor * catFactor;

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const nowJkt = new Date(Date.now() + 7 * 3600 * 1000);

  const timeSeries = [];
  if (range === 'today') {
    const weights =
      outlet === 'blok-m'
        ? [0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 9, 14, 18, 22, 16, 11, 5]
        : outlet === 'subud'
          ? [7, 11, 13, 10, 9, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0]
          : [4, 7, 9, 8, 7, 9, 8, 7, 7, 10, 13, 16, 19, 21, 15, 10, 4];
    weights.forEach((w, idx) => {
      const h = idx + 7;
      const orders = Math.max(0, Math.round(w * factor));
      const netSales = orders * 46000;
      const totalHpp = Math.round(netSales * 0.39);
      const grossProfit = netSales - totalHpp;
      const expenses =
        h === 12 ? Math.round(420000 * outletFactor) : h === 17 ? Math.round(280000 * outletFactor) : 0;
      timeSeries.push({
        key: String(h).padStart(2, '0'),
        label: `${String(h).padStart(2, '0')}:00`,
        netSales,
        totalHpp,
        grossProfit,
        expenses,
        netProfit: grossProfit - expenses,
        orders,
      });
    });
  } else {
    const count = range === '7d' ? 7 : range === '90d' ? 18 : 14;
    const baseDaily = [
      3250000, 2890000, 3620000, 4180000, 5240000, 5890000, 4760000,
      3120000, 2740000, 3880000, 4390000, 5410000, 6120000, 4950000,
      3540000, 4620000, 5780000, 5190000,
    ];
    const baseExp = [
      780000, 720000, 2650000, 850000, 920000, 980000, 890000,
      740000, 2400000, 810000, 870000, 950000, 1020000, 880000,
      790000, 860000, 940000, 830000,
    ];
    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(nowJkt.getTime() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const idx = (count - 1 - i) % baseDaily.length;
      const netSales = Math.round(baseDaily[idx] * factor);
      const totalHpp = Math.round(netSales * 0.385);
      const grossProfit = netSales - totalHpp;
      const expenses = Math.round(baseExp[idx] * outletFactor * (filters.category && filters.category !== 'all' ? 0.5 : 1));
      timeSeries.push({
        key,
        label: `${d.getUTCDate()} ${months[d.getUTCMonth()]}`,
        netSales,
        totalHpp,
        grossProfit,
        expenses,
        netProfit: grossProfit - expenses,
        orders: Math.max(1, Math.round(netSales / 47500)),
      });
    }
  }

  const netSales = timeSeries.reduce((a, b) => a + b.netSales, 0);
  const totalDiscount = Math.round(netSales * 0.042);
  const grossSales = netSales + totalDiscount;
  const totalHpp = timeSeries.reduce((a, b) => a + b.totalHpp, 0);
  const grossProfit = netSales - totalHpp;
  const totalExpenses = timeSeries.reduce((a, b) => a + b.expenses, 0);
  const netProfit = grossProfit - totalExpenses;
  const paidOrders = timeSeries.reduce((a, b) => a + b.orders, 0);
  const totalTax = Math.round(netSales * 0.1);
  const totalCollected = netSales + totalTax;

  const hourlyWeights =
    outlet === 'blok-m'
      ? [0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 14, 21, 28, 34, 25, 17, 9]
      : outlet === 'subud'
        ? [11, 18, 22, 17, 15, 20, 16, 13, 11, 9, 8, 6, 4, 3, 2, 0, 0]
        : [11, 18, 22, 17, 15, 20, 16, 13, 11, 16, 22, 27, 32, 37, 27, 17, 9];
  const hourScale = (range === 'today' ? 0.35 : range === '7d' ? 1 : 2.1) * (factor / (outletFactor || 1));
  const hourlySales = hourlyWeights.map((w, i) => {
    const orders = Math.round(w * hourScale);
    return {
      hour: i + 7,
      label: `${String(i + 7).padStart(2, '0')}:00`,
      orders,
      netSales: orders * 46500,
    };
  });

  const qris =
    filters.payment === 'qris'
      ? totalCollected
      : filters.payment && filters.payment !== 'all'
        ? 0
        : Math.round(totalCollected * 0.62);
  const edc =
    filters.payment === 'edc_bca'
      ? totalCollected
      : filters.payment && filters.payment !== 'all'
        ? 0
        : Math.round(totalCollected * 0.24);
  const cash =
    filters.payment === 'cash'
      ? totalCollected
      : filters.payment && filters.payment !== 'all'
        ? 0
        : Math.max(0, totalCollected - qris - edc);

  const coffeeRev = Math.round(netSales * (filters.category === 'coffee' ? 1 : filters.category && filters.category !== 'all' ? 0 : 0.61));
  const nonCoffeeRev = Math.round(netSales * (filters.category === 'non-coffee' ? 1 : filters.category && filters.category !== 'all' ? 0 : 0.21));
  const pastryRev =
    filters.category === 'pastry'
      ? netSales
      : filters.category && filters.category !== 'all'
        ? 0
        : Math.max(0, netSales - coffeeRev - nonCoffeeRev);

  const expBreak = [
    { category: 'Gaji', amount: Math.round(totalExpenses * 0.36) },
    { category: 'Sewa', amount: Math.round(totalExpenses * 0.27) },
    { category: 'Bahan & Kemasan', amount: Math.round(totalExpenses * 0.19) },
    { category: 'Listrik & Air', amount: Math.round(totalExpenses * 0.11) },
    { category: 'Marketing', amount: Math.max(0, totalExpenses - Math.round(totalExpenses * 0.93)) },
  ].filter((x) => x.amount > 0);

  const baseNet = outletFactor > 0 ? netSales / outletFactor : netSales;
  const baseExpTotal = outletFactor > 0 ? totalExpenses / outletFactor : totalExpenses;
  const bmNet = Math.round(baseNet * 0.56);
  const sbNet = Math.round(baseNet * 0.44);
  const bmExp = Math.round(baseExpTotal * 0.52);
  const sbExp = Math.round(baseExpTotal * 0.48);

  const allMenus = [
    { name: 'Kopi Susu Terjangkau', categorySlug: 'coffee', share: 0.24, margin: 0.64 },
    { name: 'Mont Blanc', categorySlug: 'coffee', share: 0.20, margin: 0.63 },
    { name: 'Matcha Ceremonial (Hakon No. 75 Kyoto)', categorySlug: 'non-coffee', share: 0.16, margin: 0.58 },
    { name: 'Earl Grey Mont Blanc', categorySlug: 'coffee', share: 0.12, margin: 0.62 },
    { name: 'Banana Cake Chocochips', categorySlug: 'pastry', share: 0.11, margin: 0.57 },
    { name: 'Butterscotch Latte', categorySlug: 'coffee', share: 0.09, margin: 0.61 },
    { name: 'Banana Cake Original', categorySlug: 'pastry', share: 0.08, margin: 0.59 },
  ];
  const filteredMenus =
    filters.category && filters.category !== 'all'
      ? allMenus.filter((m) => m.categorySlug === filters.category)
      : allMenus;
  const shareSum = filteredMenus.reduce((s, m) => s + m.share, 0) || 1;
  const topMenus = filteredMenus.map((m) => {
    const rev = Math.round(netSales * (m.share / shareSum));
    const hpp = Math.round(rev * (1 - m.margin));
    return {
      name: m.name,
      categorySlug: m.categorySlug,
      qtySold: Math.max(1, Math.round(rev / 36000)),
      revenue: rev,
      hpp,
      grossProfit: rev - hpp,
    };
  });

  const kasirShare = filters.source === 'kasir' ? 1 : filters.source === 'table' ? 0 : 0.64;
  const dineShare = filters.orderType === 'dine-in' ? 1 : filters.orderType === 'takeaway' ? 0 : 0.72;

  return {
    isDemo: true,
    range,
    outlet,
    filters,
    paidOrders,
    voidCount: range === 'today' ? 1 : 4,
    voidAmount: range === 'today' ? 38000 : 164000,
    grossSales,
    totalDiscount,
    netSales,
    totalTax,
    totalCollected,
    totalHpp,
    grossProfit,
    grossMarginPct: netSales > 0 ? Number(((grossProfit / netSales) * 100).toFixed(1)) : 0,
    totalExpenses,
    netProfit,
    netMarginPct: netSales > 0 ? Number(((netProfit / netSales) * 100).toFixed(1)) : 0,
    avgOrderValue: paidOrders > 0 ? Math.round(netSales / paidOrders) : 0,
    cogsRatioPct: netSales > 0 ? Number(((totalHpp / netSales) * 100).toFixed(1)) : 0,
    expenseRatioPct: netSales > 0 ? Number(((totalExpenses / netSales) * 100).toFixed(1)) : 0,
    breakEvenPct: totalExpenses > 0 ? Math.round((grossProfit / totalExpenses) * 100) : 100,
    channelMix: {
      kasir: { orders: Math.round(paidOrders * kasirShare), netSales: Math.round(netSales * kasirShare) },
      table: { orders: Math.round(paidOrders * (1 - kasirShare)), netSales: Math.round(netSales * (1 - kasirShare)) },
    },
    serviceMix: {
      dineIn: { orders: Math.round(paidOrders * dineShare), netSales: Math.round(netSales * dineShare) },
      takeaway: { orders: Math.round(paidOrders * (1 - dineShare)), netSales: Math.round(netSales * (1 - dineShare)) },
    },
    prevPeriod: {
      paidOrders: Math.round(paidOrders * 0.89),
      netSales: Math.round(netSales * 0.87),
      grossProfit: Math.round(grossProfit * 0.85),
      netProfit: Math.round(netProfit * 0.82),
    },
    paymentBreakdown: { qris, edc_bca: edc, cash },
    timeSeries,
    hourlySales,
    categoryMix: [
      { categorySlug: 'coffee', qtySold: Math.round(coffeeRev / 34000), revenue: coffeeRev, hpp: Math.round(coffeeRev * 0.36), grossProfit: Math.round(coffeeRev * 0.64) },
      { categorySlug: 'non-coffee', qtySold: Math.round(nonCoffeeRev / 48000), revenue: nonCoffeeRev, hpp: Math.round(nonCoffeeRev * 0.42), grossProfit: Math.round(nonCoffeeRev * 0.58) },
      { categorySlug: 'pastry', qtySold: Math.round(pastryRev / 29000), revenue: pastryRev, hpp: Math.round(pastryRev * 0.42), grossProfit: Math.round(pastryRev * 0.58) },
    ].filter((c) => c.revenue > 0),
    expenseBreakdown: expBreak,
    byOutlet: [
      {
        outletSlug: 'blok-m',
        paidOrders: Math.round((paidOrders / (outletFactor || 1)) * 0.56),
        netSales: bmNet,
        totalHpp: Math.round(bmNet * 0.38),
        grossProfit: Math.round(bmNet * 0.62),
        expenses: bmExp,
        netProfit: Math.round(bmNet * 0.62) - bmExp,
        totalCollected: Math.round(bmNet * 1.1),
      },
      {
        outletSlug: 'subud',
        paidOrders: Math.round((paidOrders / (outletFactor || 1)) * 0.44),
        netSales: sbNet,
        totalHpp: Math.round(sbNet * 0.39),
        grossProfit: Math.round(sbNet * 0.61),
        expenses: sbExp,
        netProfit: Math.round(sbNet * 0.61) - sbExp,
        totalCollected: Math.round(sbNet * 1.1),
      },
    ],
    topMenus,
  };
}

function DeltaPill({ current, previous }) {
  const pct = computeDeltaPct(current, previous);
  if (pct === null) return null;
  const isUp = pct >= 0;
  return (
    <span className={`sm-bi-delta ${isUp ? 'sm-bi-delta--up' : 'sm-bi-delta--down'}`}>
      {isUp ? '▲' : '▼'} {Math.abs(pct)}%
    </span>
  );
}

/**
 * 21st.dev Inline Smooth Sparkline inside KPI Bento tiles
 */
function MiniSparkline({ values = [], stroke = '#fe5b0c' }) {
  const gradId = useId();
  if (!values || values.length < 2) return null;
  const W = 92;
  const H = 30;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => ({
    x: 2 + (i / (values.length - 1)) * (W - 4),
    y: H - 4 - ((v - min) / span) * (H - 8),
  }));
  const line = buildSmoothLinePath(pts);
  const area = buildSmoothAreaPath(pts, H - 2);
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="sm-bi-spark" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path d={line} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
      <circle cx={last.x} cy={last.y} r="2.6" fill={stroke} />
    </svg>
  );
}

/**
 * 1. 21st.dev Executive Bento KPI Grid (6 Balanced Tiles with Inline Sparklines)
 */
export function BiExecutiveKpis({ report }) {
  const isProfit = report.netProfit >= 0;
  const totalCost = report.totalHpp + report.totalExpenses;
  const costRatio = report.netSales > 0 ? Number(((totalCost / report.netSales) * 100).toFixed(1)) : 0;
  const hppShare = totalCost > 0 ? Math.round((report.totalHpp / totalCost) * 100) : 100;
  const ts = report.timeSeries || [];

  return (
    <div className="sm-bi-kpi-grid">
      <article className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">
            <span className="sm-bi-kpi__icon"><IconTrendingUp size={14} /></span>
            Penjualan Bersih
          </span>
          <DeltaPill current={report.netSales} previous={report.prevPeriod?.netSales} />
        </div>
        <div className="sm-bi-kpi__body">
          <strong className="cw-pos-tabular">{formatIDR(report.netSales)}</strong>
          <MiniSparkline values={ts.map((d) => d.netSales)} stroke="#fe5b0c" />
        </div>
        <small>Omzet {formatIDR(report.grossSales)} · Diskon {formatIDR(report.totalDiscount)}</small>
      </article>

      <article className={`sm-bi-kpi ${isProfit ? 'sm-bi-kpi--profit' : 'sm-bi-kpi--loss'}`}>
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">
            <span className="sm-bi-kpi__icon"><IconCash size={14} /></span>
            {isProfit ? 'Laba Bersih (Untung)' : 'Rugi Bersih (Defisit)'}
          </span>
          <DeltaPill current={report.netProfit} previous={report.prevPeriod?.netProfit} />
        </div>
        <div className="sm-bi-kpi__body">
          <strong className="cw-pos-tabular">{formatIDR(report.netProfit)}</strong>
          <MiniSparkline values={ts.map((d) => d.netProfit)} stroke={isProfit ? '#4ade80' : '#f87171'} />
        </div>
        <small>Net Margin {report.netMarginPct}% · BEP {report.breakEvenPct}%</small>
      </article>

      <article className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">
            <span className="sm-bi-kpi__icon"><IconCoffee size={14} /></span>
            Laba Kotor (Gross)
          </span>
          <DeltaPill current={report.grossProfit} previous={report.prevPeriod?.grossProfit} />
        </div>
        <div className="sm-bi-kpi__body">
          <strong className="cw-pos-tabular">{formatIDR(report.grossProfit)}</strong>
          <MiniSparkline values={ts.map((d) => d.grossProfit)} stroke="#16a34a" />
        </div>
        <small>Margin Kotor {report.grossMarginPct}% · Rasio HPP {report.cogsRatioPct}%</small>
      </article>

      <article className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">
            <span className="sm-bi-kpi__icon"><IconCreditCard size={14} /></span>
            Total Beban (HPP + Ops)
          </span>
          <span className="sm-bi-pill-muted">{costRatio}% omzet</span>
        </div>
        <strong className="cw-pos-tabular">{formatIDR(totalCost)}</strong>
        <div className="sm-bi-split-bar" aria-hidden="true">
          <span style={{ width: `${hppShare}%`, background: '#18181b' }} />
          <span style={{ width: `${100 - hppShare}%`, background: '#fe5b0c' }} />
        </div>
        <small>HPP {formatIDR(report.totalHpp)} · Ops {formatIDR(report.totalExpenses)}</small>
      </article>

      <article className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">
            <span className="sm-bi-kpi__icon"><IconReceipt size={14} /></span>
            Rata-rata Struk (AOV)
          </span>
          <DeltaPill current={report.paidOrders} previous={report.prevPeriod?.paidOrders} />
        </div>
        <div className="sm-bi-kpi__body">
          <strong className="cw-pos-tabular">{formatIDR(report.avgOrderValue || 0)}</strong>
          <MiniSparkline values={ts.map((d) => d.orders)} stroke="#18181b" />
        </div>
        <small>
          {report.paidOrders} transaksi lunas
          {report.voidCount > 0 ? ` · ${report.voidCount} void` : ''}
        </small>
      </article>

      <article className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span className="sm-bi-kpi__title">Cakupan Break-Even</span>
          <span className={`sm-bi-delta ${report.breakEvenPct >= 100 ? 'sm-bi-delta--up' : 'sm-bi-delta--down'}`}>
            {report.breakEvenPct >= 100 ? 'Tercapai' : 'Belum BEP'}
          </span>
        </div>
        <strong className="cw-pos-tabular">{report.breakEvenPct}%</strong>
        <div className="sm-bi-progress" aria-hidden="true">
          <div
            className={`sm-bi-progress__fill ${report.breakEvenPct >= 100 ? 'sm-bi-progress__fill--ok' : 'sm-bi-progress__fill--warn'}`}
            style={{ width: `${Math.min(100, Math.max(0, report.breakEvenPct))}%` }}
          />
        </div>
        <small>
          {report.totalExpenses > 0
            ? `Laba kotor menutupi ${report.breakEvenPct}% biaya operasional`
            : 'Belum ada beban operasional pada periode ini'}
        </small>
      </article>
    </div>
  );
}

/**
 * 2. 21st.dev Smooth Bezier Area + Gradient Bar Hero Chart with Floating Crosshair Tooltip
 */
export function TrendProfitLossChart({ timeSeries = [], range }) {
  const [mode, setMode] = useState('combo'); // 'combo' | 'net' | 'cost' | 'orders'
  const [hoverIdx, setHoverIdx] = useState(null);
  const uid = useId();

  const W = 820;
  const H = 290;
  const pad = { top: 22, right: 20, bottom: 34, left: 62 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { zeroY, scaleY, yTicks } = useMemo(() => {
    if (!timeSeries.length) {
      return { zeroY: pad.top + plotH, scaleY: () => pad.top + plotH, yTicks: [0] };
    }
    const vals = timeSeries.flatMap((d) =>
      mode === 'orders'
        ? [d.orders, 0]
        : mode === 'net'
          ? [d.netProfit, 0]
          : mode === 'cost'
            ? [d.totalHpp + d.expenses, d.totalHpp, d.expenses, 0]
            : [d.netSales, d.grossProfit, d.netProfit, 0]
    );
    const rawMin = Math.min(...vals, 0);
    const rawMax = Math.max(...vals, 10);
    const padSpan = (rawMax - rawMin) * 0.14 || 10;
    const lo = rawMin < 0 ? rawMin - padSpan : 0;
    const hi = rawMax + padSpan;
    const fn = (v) => pad.top + plotH - ((v - lo) / (hi - lo)) * plotH;
    const ticks = [lo, lo + (hi - lo) * 0.33, lo + (hi - lo) * 0.66, hi];
    if (lo < 0 && hi > 0) ticks.push(0);
    return { zeroY: fn(0), scaleY: fn, yTicks: ticks };
  }, [timeSeries, mode, plotH, pad.top]);

  const stepX = timeSeries.length > 0 ? plotW / timeSeries.length : plotW;
  const barW = Math.max(10, Math.min(36, stepX * 0.5));
  const hovered = hoverIdx !== null ? timeSeries[hoverIdx] : null;
  const hoverPctX =
    hoverIdx !== null && timeSeries.length > 0
      ? ((pad.left + hoverIdx * stepX + stepX / 2) / W) * 100
      : 50;

  const curvePoints = useMemo(
    () =>
      timeSeries.map((d, i) => ({
        x: pad.left + i * stepX + stepX / 2,
        y: scaleY(
          mode === 'orders'
            ? d.orders
            : mode === 'cost'
              ? d.totalHpp + d.expenses
              : d.netProfit
        ),
      })),
    [timeSeries, stepX, scaleY, mode, pad.left]
  );

  const smoothLine = useMemo(() => buildSmoothLinePath(curvePoints), [curvePoints]);
  const smoothArea = useMemo(() => buildSmoothAreaPath(curvePoints, zeroY), [curvePoints, zeroY]);

  return (
    <div className="sm-bi-card sm-bi-card--hero">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">Analisis Tren {range === 'today' ? 'Per Jam' : 'Harian'}</span>
          <h2>Grafik Penjualan, Keuntungan &amp; Kerugian</h2>
        </div>
        <div className="sm-bi-tabs" role="group" aria-label="Mode grafik tren">
          {[
            { id: 'combo', label: 'Omzet & Laba' },
            { id: 'net', label: 'Untung vs Rugi' },
            { id: 'cost', label: 'Beban & HPP' },
            { id: 'orders', label: 'Volume Order' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className="sm-bi-tab"
              aria-pressed={mode === t.id}
              onClick={() => setMode(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {timeSeries.length === 0 ? (
        <p className="sm-bi-empty">Belum ada data pada filter &amp; rentang waktu ini.</p>
      ) : (
        <div className="sm-bi-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
          <div className="sm-bi-stage">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="sm-bi-svg"
              role="img"
              aria-label="Grafik tren penjualan dan laba rugi Semampire"
            >
              <defs>
                <linearGradient id={`${uid}-bar`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#18181b" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#18181b" stopOpacity="0.05" />
                </linearGradient>
                <linearGradient id={`${uid}-bar-active`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#18181b" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="#18181b" stopOpacity="0.58" />
                </linearGradient>
                <linearGradient id={`${uid}-area`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fe5b0c" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#fe5b0c" stopOpacity="0.01" />
                </linearGradient>
                <linearGradient id={`${uid}-cost-area`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#dc2626" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#dc2626" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Horizontal grid lines */}
              {yTicks.map((tv, i) => {
                const y = scaleY(tv);
                const isZero = Math.abs(tv) < 1;
                return (
                  <g key={i}>
                    <line
                      x1={pad.left}
                      x2={W - pad.right}
                      y1={y}
                      y2={y}
                      stroke={isZero ? 'rgba(17,17,20,0.26)' : 'rgba(17,17,20,0.065)'}
                      strokeDasharray={isZero ? undefined : '4 4'}
                    />
                    <text x={pad.left - 10} y={y + 4} textAnchor="end" className="sm-bi-axis-text">
                      {mode === 'orders' ? Math.round(tv) : formatCompactIDR(tv)}
                    </text>
                  </g>
                );
              })}

              {/* Crosshair guide */}
              {hoverIdx !== null && (
                <line
                  x1={pad.left + hoverIdx * stepX + stepX / 2}
                  x2={pad.left + hoverIdx * stepX + stepX / 2}
                  y1={pad.top}
                  y2={pad.top + plotH}
                  stroke="rgba(254,91,12,0.42)"
                  strokeWidth="1.2"
                  strokeDasharray="3 3"
                />
              )}

              {/* Smooth Area Fill for Combo, Cost & Orders */}
              {mode === 'combo' && smoothArea && <path d={smoothArea} fill={`url(#${uid}-area)`} />}
              {mode === 'cost' && smoothArea && <path d={smoothArea} fill={`url(#${uid}-cost-area)`} />}
              {mode === 'orders' && smoothArea && <path d={smoothArea} fill={`url(#${uid}-area)`} />}

              {/* Bars + Hover Hit Columns */}
              {timeSeries.map((d, i) => {
                const cx = pad.left + i * stepX + stepX / 2;
                const isHovered = hoverIdx === i;
                const primaryVal =
                  mode === 'orders'
                    ? d.orders
                    : mode === 'net'
                      ? d.netProfit
                      : mode === 'cost'
                        ? d.totalHpp
                        : d.netSales;
                const yVal = scaleY(primaryVal);
                const rectY = primaryVal >= 0 ? yVal : zeroY;
                const rectH = Math.max(2, Math.abs(zeroY - yVal));
                const showBar = mode === 'combo' || mode === 'net' || mode === 'cost';
                const barFill =
                  mode === 'net'
                    ? d.netProfit >= 0
                      ? isHovered
                        ? '#15803d'
                        : '#22c55e'
                      : isHovered
                        ? '#b91c1c'
                        : '#ef4444'
                    : mode === 'cost'
                      ? isHovered
                        ? '#18181b'
                        : 'rgba(17,17,20,0.16)'
                      : isHovered
                        ? `url(#${uid}-bar-active)`
                        : `url(#${uid}-bar)`;

                const showLabel =
                  timeSeries.length <= 10 || i === 0 || i === timeSeries.length - 1 || i % 2 === 0;

                return (
                  <g key={d.key} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
                    {showBar && (
                      <rect
                        x={cx - barW / 2}
                        y={rectY}
                        width={barW}
                        height={rectH}
                        rx="6"
                        fill={barFill}
                      />
                    )}
                    <rect
                      x={pad.left + i * stepX}
                      y={pad.top}
                      width={stepX}
                      height={plotH}
                      fill="transparent"
                    />
                    {showLabel && (
                      <text
                        x={cx}
                        y={H - 10}
                        textAnchor="middle"
                        className={`sm-bi-axis-text${isHovered ? ' sm-bi-axis-text--active' : ''}`}
                      >
                        {d.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Smooth Trend Curve overlay */}
              {(mode === 'combo' || mode === 'cost' || mode === 'orders') && smoothLine && (
                <>
                  <path
                    d={smoothLine}
                    fill="none"
                    stroke={mode === 'cost' ? '#dc2626' : '#fe5b0c'}
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                  {curvePoints.map((pt, i) => {
                    const d = timeSeries[i];
                    const isHovered = hoverIdx === i;
                    const dotFill =
                      mode === 'combo'
                        ? d.netProfit < 0
                          ? '#dc2626'
                          : '#16a34a'
                        : mode === 'cost'
                          ? '#dc2626'
                          : '#fe5b0c';
                    return (
                      <g key={`pt-${d.key}`} pointerEvents="none">
                        {isHovered && (
                          <circle cx={pt.x} cy={pt.y} r="9" fill={dotFill} opacity="0.18" />
                        )}
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered ? 5 : 3.2}
                          fill={dotFill}
                          stroke="#ffffff"
                          strokeWidth="1.8"
                        />
                      </g>
                    );
                  })}
                </>
              )}
            </svg>

            {/* 21st.dev Floating Dark Glass Tooltip */}
            {hovered && (
              <div
                className="sm-bi-float-tip"
                style={{ left: `${Math.min(78, Math.max(22, hoverPctX))}%` }}
                role="status"
              >
                <div className="sm-bi-float-tip__head">
                  <strong>{hovered.label}</strong>
                  <span>{hovered.orders} order</span>
                </div>
                <div className="sm-bi-float-tip__grid cw-pos-tabular">
                  <span>Omzet</span><b>{formatIDR(hovered.netSales)}</b>
                  <span>HPP</span><b>{formatIDR(hovered.totalHpp)}</b>
                  <span>Biaya Ops</span><b>{formatIDR(hovered.expenses)}</b>
                  <span className={hovered.netProfit >= 0 ? 'sm-bi-tip-pos' : 'sm-bi-tip-neg'}>
                    {hovered.netProfit >= 0 ? 'Untung' : 'Rugi'}
                  </span>
                  <b className={hovered.netProfit >= 0 ? 'sm-bi-tip-pos' : 'sm-bi-tip-neg'}>
                    {formatIDR(hovered.netProfit)}
                  </b>
                </div>
              </div>
            )}
          </div>

          <div className="sm-bi-inspector">
            <span className="sm-bi-legend"><i style={{ background: 'rgba(24,24,27,0.25)' }} /> Omzet Bersih</span>
            <span className="sm-bi-legend"><i style={{ background: '#16a34a' }} /> Hari Untung (+)</span>
            <span className="sm-bi-legend"><i style={{ background: '#dc2626' }} /> Hari Rugi / Beban</span>
            <span className="sm-bi-legend"><i style={{ background: '#fe5b0c' }} /> Kurva Tren</span>
            <span className="cw-pos-muted">Arahkan kursor pada grafik untuk rincian floating tooltip</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 3. P&L Waterfall Bridge (7-col Bento card)
 */
export function ProfitWaterfallChart({ report }) {
  const [hoverStep, setHoverStep] = useState(null);

  const steps = useMemo(() => {
    const gross = report.grossSales || 0;
    const disc = report.totalDiscount || 0;
    const netS = report.netSales || 0;
    const hpp = report.totalHpp || 0;
    const grossP = report.grossProfit || 0;
    const exp = report.totalExpenses || 0;
    const netP = report.netProfit || 0;

    return [
      { id: 'gross', label: 'Omzet Kotor', start: 0, end: gross, value: gross, kind: 'total' },
      { id: 'disc', label: 'Diskon', start: gross, end: netS, value: -disc, kind: 'minus' },
      { id: 'netSales', label: 'Net Sales', start: 0, end: netS, value: netS, kind: 'subtotal' },
      { id: 'hpp', label: 'HPP Modal', start: netS, end: grossP, value: -hpp, kind: 'minus' },
      { id: 'grossP', label: 'Laba Kotor', start: 0, end: grossP, value: grossP, kind: 'subtotal' },
      { id: 'exp', label: 'Biaya Ops', start: grossP, end: netP, value: -exp, kind: 'minus' },
      { id: 'netP', label: netP >= 0 ? 'Laba Bersih' : 'Rugi Bersih', start: 0, end: netP, value: netP, kind: netP >= 0 ? 'profit' : 'loss' },
    ];
  }, [report]);

  const W = 680;
  const H = 248;
  const pad = { top: 28, right: 16, bottom: 38, left: 54 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const allVals = steps.flatMap((s) => [s.start, s.end, 0]);
  const lo = Math.min(...allVals, 0) * 1.15;
  const hi = Math.max(...allVals, 1000) * 1.18;
  const scaleY = (v) => pad.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const zeroY = scaleY(0);
  const stepW = plotW / steps.length;
  const barW = Math.min(52, stepW * 0.58);

  const colorMap = {
    total: '#111114',
    subtotal: '#52525b',
    minus: '#fe5b0c',
    profit: '#16a34a',
    loss: '#dc2626',
  };

  return (
    <div className="sm-bi-card">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">P&amp;L Bridge · Aliran Laba &amp; Rugi</span>
          <h2>Waterfall Keuntungan vs Pengurangan Biaya</h2>
        </div>
        <span className={`sm-bi-delta ${report.netProfit >= 0 ? 'sm-bi-delta--up' : 'sm-bi-delta--down'}`}>
          {report.netProfit >= 0 ? `Untung ${report.netMarginPct}%` : `Rugi ${report.netMarginPct}%`}
        </span>
      </div>

      <div className="sm-bi-chart-wrap" onMouseLeave={() => setHoverStep(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="sm-bi-svg" role="img" aria-label="Diagram waterfall laba rugi">
          <line x1={pad.left} x2={W - pad.right} y1={zeroY} y2={zeroY} stroke="rgba(17,17,20,0.28)" />
          <line x1={pad.left} x2={W - pad.right} y1={scaleY(hi * 0.82)} y2={scaleY(hi * 0.82)} stroke="rgba(17,17,20,0.06)" strokeDasharray="4 4" />
          <text x={pad.left - 8} y={zeroY + 4} textAnchor="end" className="sm-bi-axis-text">0</text>
          <text x={pad.left - 8} y={scaleY(hi * 0.82) + 4} textAnchor="end" className="sm-bi-axis-text">
            {formatCompactIDR(hi * 0.82)}
          </text>

          {steps.map((s, idx) => {
            const cx = pad.left + idx * stepW + stepW / 2;
            const y1 = scaleY(s.start);
            const y2 = scaleY(s.end);
            const rectY = Math.min(y1, y2);
            const rectH = Math.max(4, Math.abs(y1 - y2));
            const next = steps[idx + 1];
            const isHovered = hoverStep?.id === s.id;
            return (
              <g key={s.id} onMouseEnter={() => setHoverStep(s)} style={{ cursor: 'pointer' }}>
                {next && (
                  <line
                    x1={cx + barW / 2}
                    x2={pad.left + (idx + 1) * stepW + stepW / 2 - barW / 2}
                    y1={y2}
                    y2={y2}
                    stroke="rgba(17,17,20,0.18)"
                    strokeDasharray="3 3"
                  />
                )}
                <rect
                  x={cx - barW / 2}
                  y={rectY}
                  width={barW}
                  height={rectH}
                  rx="6"
                  fill={colorMap[s.kind]}
                  opacity={hoverStep && !isHovered ? 0.45 : 1}
                />
                <text
                  x={cx}
                  y={rectY - 8}
                  textAnchor="middle"
                  className="sm-bi-val-label"
                  fill={s.kind === 'loss' ? '#dc2626' : s.kind === 'profit' ? '#16a34a' : '#18181b'}
                >
                  {formatCompactIDR(s.value)}
                </text>
                <text x={cx} y={H - 12} textAnchor="middle" className="sm-bi-axis-text">
                  {s.label}
                </text>
              </g>
            );
          })}
        </svg>

        <div className="sm-bi-inspector">
          {hoverStep ? (
            <>
              <strong>{hoverStep.label}</strong>
              <span>Nominal: <b>{formatIDR(hoverStep.value)}</b></span>
              {report.grossSales > 0 && (
                <span>
                  Porsi Omzet Kotor: <b>{((Math.abs(hoverStep.value) / report.grossSales) * 100).toFixed(1)}%</b>
                </span>
              )}
            </>
          ) : (
            <span className="cw-pos-muted">
              Alur dari Omzet Kotor dikurangi Diskon, HPP Modal, dan Biaya Operasional hingga Laba/Rugi Bersih.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 4. Peak Hours Thermal Intensity Bar Chart (5-col Bento card)
 */
export function PeakHoursChart({ hourlySales = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const maxSales = Math.max(...hourlySales.map((h) => h.netSales), 1);
  const peak = hourlySales.reduce(
    (best, cur) => (cur.netSales > (best?.netSales || 0) ? cur : best),
    null
  );
  const hovered = hoverIdx !== null ? hourlySales[hoverIdx] : null;

  const W = 460;
  const H = 220;
  const pad = { top: 18, right: 8, bottom: 28, left: 8 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const step = hourlySales.length > 0 ? plotW / hourlySales.length : plotW;
  const barW = Math.max(9, step * 0.64);

  return (
    <div className="sm-bi-card">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">Traffic &amp; Staffing (07–23 WIB)</span>
          <h2>Jam Paling Ramai</h2>
        </div>
        {peak && peak.netSales > 0 && (
          <span className="sm-bi-delta sm-bi-delta--hot">Puncak {peak.label}</span>
        )}
      </div>

      <div className="sm-bi-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="sm-bi-svg" role="img" aria-label="Grafik jam ramai penjualan">
          <line x1={pad.left} x2={W - pad.right} y1={pad.top + plotH} y2={pad.top + plotH} stroke="rgba(17,17,20,0.12)" />
          {hourlySales.map((h, i) => {
            const cx = pad.left + i * step + step / 2;
            const ratio = h.netSales / maxSales;
            const bh = h.netSales > 0 ? Math.max(6, ratio * plotH) : 3;
            const isPeak = ratio >= 0.78 && h.netSales > 0;
            const isWarm = ratio >= 0.4 && h.netSales > 0;
            const isHovered = hoverIdx === i;
            const fill = isHovered
              ? '#111114'
              : isPeak
                ? '#fe5b0c'
                : isWarm
                  ? '#fb923c'
                  : h.netSales > 0
                    ? 'rgba(17,17,20,0.22)'
                    : 'rgba(17,17,20,0.08)';
            return (
              <g key={h.hour} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
                <rect
                  x={cx - barW / 2}
                  y={pad.top + plotH - bh}
                  width={barW}
                  height={bh}
                  rx="5"
                  fill={fill}
                />
                <rect x={pad.left + i * step} y={pad.top} width={step} height={plotH} fill="transparent" />
                {i % 3 === 0 && (
                  <text x={cx} y={H - 8} textAnchor="middle" className="sm-bi-axis-text">
                    {String(h.hour).padStart(2, '0')}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        <div className="sm-bi-inspector">
          {hovered ? (
            <>
              <strong>Pukul {hovered.label} WIB</strong>
              <span>Order: <b>{hovered.orders}</b></span>
              <span>Omzet: <b>{formatIDR(hovered.netSales)}</b></span>
            </>
          ) : (
            <span className="cw-pos-muted">
              Batang oranye menandai rush hour — acuan jadwal shift barista Blok M &amp; Subud.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 5. Modern Thin-Ring SVG Donut Chart (used in 3-col Bento row)
 */
export function InteractiveDonutChart({ eyebrow, title, slices = [], centerLabel, headerRight }) {
  const [hoverId, setHoverId] = useState(null);
  const total = slices.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const R = 52;
  const C = 2 * Math.PI * R;

  let accOffset = 0;
  const computed = slices.map((s) => {
    const val = Math.max(0, s.value);
    const pct = total > 0 ? (val / total) * 100 : 0;
    const len = total > 0 ? (val / total) * C : 0;
    const dashOffset = -accOffset;
    accOffset += len;
    return { ...s, val, pct, len, dashOffset };
  });

  const activeSlice = computed.find((s) => s.id === hoverId);

  return (
    <div className="sm-bi-card">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        {headerRight || null}
      </div>

      {total <= 0 ? (
        <p className="sm-bi-empty">Belum ada transaksi pada filter ini.</p>
      ) : (
        <div className="sm-bi-donut-stack" onMouseLeave={() => setHoverId(null)}>
          <div className="sm-bi-donut-ring sm-bi-donut-ring--compact">
            <svg viewBox="0 0 140 140" width="136" height="136" role="img" aria-label={title}>
              <circle cx="70" cy="70" r={R} fill="none" stroke="rgba(17,17,20,0.07)" strokeWidth="15" />
              {computed.map((s) =>
                s.len > 0 ? (
                  <circle
                    key={s.id}
                    cx="70"
                    cy="70"
                    r={R}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={hoverId === s.id ? 19 : 15}
                    strokeDasharray={`${Math.max(0, s.len - 1.5)} ${C}`}
                    strokeDashoffset={s.dashOffset}
                    transform="rotate(-90 70 70)"
                    style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease' }}
                    onMouseEnter={() => setHoverId(s.id)}
                  />
                ) : null
              )}
            </svg>
            <div className="sm-bi-donut-center">
              <span>{activeSlice ? activeSlice.label : centerLabel}</span>
              <strong className="cw-pos-tabular">
                {activeSlice ? `${activeSlice.pct.toFixed(0)}%` : formatCompactIDR(total)}
              </strong>
            </div>
          </div>

          <ul className="sm-bi-donut-legend" role="list">
            {computed.map((s) => (
              <li
                key={s.id}
                className={hoverId === s.id ? 'is-active' : undefined}
                onMouseEnter={() => setHoverId(s.id)}
              >
                <span className="sm-bi-dot" style={{ background: s.color }} />
                <div className="sm-bi-donut-legend__info">
                  <strong>{s.label}</strong>
                  {s.sub && <small>{s.sub}</small>}
                </div>
                <div className="sm-bi-donut-legend__val cw-pos-tabular">
                  <strong>{formatIDR(s.val)}</strong>
                  <small>{s.pct.toFixed(1)}%</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * 6. Expense Composition + Quick Action Card (3rd card in Row C)
 */
function ExpenseMixCard({ report, onJumpAddExpense }) {
  const totalExp = report.totalExpenses || 0;
  const catColors = ['#fe5b0c', '#18181b', '#16a34a', '#2563eb', '#eab308', '#71717a'];
  const items = report.expenseBreakdown || [];

  return (
    <div className="sm-bi-card">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">Kontrol Beban Usaha</span>
          <h2>Biaya Operasional</h2>
        </div>
        <strong className="cw-pos-tabular sm-bi-card__total">{formatIDR(totalExp)}</strong>
      </div>

      {items.length === 0 ? (
        <div className="sm-bi-empty-box">
          <p>Belum ada biaya operasional tercatat pada periode ini.</p>
          {onJumpAddExpense && (
            <button type="button" className="cw-pos-table-btn" onClick={onJumpAddExpense}>
              + Catat Biaya Operasional
            </button>
          )}
        </div>
      ) : (
        <div className="sm-bi-bars-stack">
          <div className="sm-bi-split-bar sm-bi-split-bar--lg" aria-hidden="true">
            {items.map((ex, i) => (
              <span
                key={ex.category}
                style={{
                  width: `${totalExp > 0 ? Math.max(4, (ex.amount / totalExp) * 100) : 0}%`,
                  background: catColors[i % catColors.length],
                }}
              />
            ))}
          </div>
          {items.map((ex, i) => {
            const pct = totalExp > 0 ? (ex.amount / totalExp) * 100 : 0;
            return (
              <div key={ex.category} className="sm-bi-exp-row">
                <div className="sm-bi-exp-row__top">
                  <span className="sm-bi-exp-row__name">
                    <i className="sm-bi-dot" style={{ background: catColors[i % catColors.length] }} />
                    {ex.category}
                  </span>
                  <strong className="cw-pos-tabular">
                    {formatIDR(ex.amount)} <small>({pct.toFixed(1)}%)</small>
                  </strong>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * 7. Outlet Comparison + Channel/Service Mix Bento Row
 */
export function OutletAndChannelVisuals({ report }) {
  const maxOutletSales = Math.max(...(report.byOutlet || []).map((o) => o.netSales), 1);
  const ch = report.channelMix || { kasir: { orders: 0, netSales: 0 }, table: { orders: 0, netSales: 0 } };
  const sv = report.serviceMix || { dineIn: { orders: 0, netSales: 0 }, takeaway: { orders: 0, netSales: 0 } };
  const totalCh = Math.max(1, ch.kasir.orders + ch.table.orders);
  const totalSv = Math.max(1, sv.dineIn.orders + sv.takeaway.orders);
  const kasirPct = Math.round((ch.kasir.orders / totalCh) * 100);
  const dinePct = Math.round((sv.dineIn.orders / totalSv) * 100);

  return (
    <div className="sm-bi-bento-7-5">
      <div className="sm-bi-card">
        <div className="sm-bi-card__head">
          <div>
            <span className="sm-bi-eyebrow">Komparasi Cabang</span>
            <h2>Blok M vs Wisma Subud (P&amp;L)</h2>
          </div>
        </div>
        <div className="sm-bi-bars-stack">
          {(report.byOutlet || []).map((o) => {
            const margin = o.netSales > 0 ? ((o.netProfit / o.netSales) * 100).toFixed(1) : '0.0';
            const pctWidth = o.netSales > 0 ? Math.max(6, Math.round((o.netSales / maxOutletSales) * 100)) : 0;
            return (
              <div key={o.outletSlug} className="sm-bi-outlet-bar">
                <div className="sm-bi-outlet-bar__top">
                  <strong>{OUTLET_LABELS[o.outletSlug] || o.outletSlug}</strong>
                  <span className={`sm-bi-delta ${o.netProfit >= 0 ? 'sm-bi-delta--up' : 'sm-bi-delta--down'}`}>
                    {o.netProfit >= 0 ? 'Untung' : 'Rugi'} {formatIDR(o.netProfit)} ({margin}%)
                  </span>
                </div>
                <div className="sm-bi-progress" aria-hidden="true">
                  <div className="sm-bi-progress__fill sm-bi-progress__fill--dark" style={{ width: `${pctWidth}%` }} />
                </div>
                <div className="sm-bi-outlet-bar__sub cw-pos-tabular">
                  <span>Omzet {formatIDR(o.netSales)}</span>
                  <span>Laba Kotor {formatIDR(o.grossProfit)}</span>
                  <span>Biaya Ops {formatIDR(o.expenses || 0)}</span>
                  <span>{o.paidOrders} order</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="sm-bi-card">
        <div className="sm-bi-card__head">
          <div>
            <span className="sm-bi-eyebrow">Distribusi Operasional</span>
            <h2>Channel Order &amp; Layanan</h2>
          </div>
        </div>
        <div className="sm-bi-bars-stack">
          <div className="sm-bi-ratio-block">
            <div className="sm-bi-ratio-block__head">
              <span>Kasir POS ({ch.kasir.orders})</span>
              <span>QR Meja / App ({ch.table.orders})</span>
            </div>
            <div className="sm-bi-split-bar sm-bi-split-bar--lg" aria-hidden="true">
              <span style={{ width: `${kasirPct}%`, background: '#18181b' }} />
              <span style={{ width: `${100 - kasirPct}%`, background: '#fe5b0c' }} />
            </div>
            <div className="sm-bi-ratio-block__foot cw-pos-tabular">
              <strong>{formatIDR(ch.kasir.netSales)}</strong>
              <strong>{formatIDR(ch.table.netSales)}</strong>
            </div>
          </div>

          <div className="sm-bi-ratio-block">
            <div className="sm-bi-ratio-block__head">
              <span>Dine In ({sv.dineIn.orders})</span>
              <span>Takeaway / Pick-Up ({sv.takeaway.orders})</span>
            </div>
            <div className="sm-bi-split-bar sm-bi-split-bar--lg" aria-hidden="true">
              <span style={{ width: `${dinePct}%`, background: '#16a34a' }} />
              <span style={{ width: `${100 - dinePct}%`, background: '#71717a' }} />
            </div>
            <div className="sm-bi-ratio-block__foot cw-pos-tabular">
              <strong>{formatIDR(sv.dineIn.netSales)}</strong>
              <strong>{formatIDR(sv.takeaway.netSales)}</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Complete 21st.dev Analytics Bento Bundle rendered inside PosProfitView
 */
export function PowerBiDashboardSection({ report, onJumpAddExpense }) {
  const [catMetric, setCatMetric] = useState('revenue');

  const paymentSlices = useMemo(
    () => [
      { id: 'qris', label: 'QRIS Dinamis', value: report.paymentBreakdown?.qris || 0, color: '#fe5b0c' },
      { id: 'edc', label: 'EDC BCA', value: report.paymentBreakdown?.edc_bca || 0, color: '#18181b' },
      { id: 'cash', label: 'Tunai', value: report.paymentBreakdown?.cash || 0, color: '#16a34a' },
    ],
    [report.paymentBreakdown]
  );

  const catColors = { coffee: '#18181b', 'non-coffee': '#16a34a', pastry: '#fe5b0c' };
  const categorySlices = useMemo(
    () =>
      (report.categoryMix || []).map((c) => {
        const margin = c.revenue > 0 ? Math.round((c.grossProfit / c.revenue) * 100) : 0;
        return {
          id: c.categorySlug,
          label: CATEGORY_LABELS[c.categorySlug] || c.categorySlug,
          sub: `${c.qtySold} pcs · Margin ${margin}%`,
          value: catMetric === 'profit' ? c.grossProfit : c.revenue,
          color: catColors[c.categorySlug] || '#52525b',
        };
      }),
    [report.categoryMix, catMetric]
  );

  return (
    <div className="sm-bi-board">
      <BiExecutiveKpis report={report} />

      <TrendProfitLossChart timeSeries={report.timeSeries || []} range={report.range} />

      <div className="sm-bi-bento-7-5">
        <ProfitWaterfallChart report={report} />
        <PeakHoursChart hourlySales={report.hourlySales || []} />
      </div>

      <div className="sm-bi-bento-3">
        <InteractiveDonutChart
          eyebrow="Channel Pembayaran"
          title="QRIS, EDC BCA & Tunai"
          slices={paymentSlices}
          centerLabel="Total Masuk"
        />

        <InteractiveDonutChart
          eyebrow="Kontribusi Kategori"
          title="Coffee, Non Coffee & Pastry"
          slices={categorySlices}
          centerLabel={catMetric === 'profit' ? 'Laba Kotor' : 'Omzet'}
          headerRight={
            <div className="sm-bi-tabs" role="group" aria-label="Metrik kategori">
              <button
                type="button"
                className="sm-bi-tab"
                aria-pressed={catMetric === 'revenue'}
                onClick={() => setCatMetric('revenue')}
              >
                Omzet
              </button>
              <button
                type="button"
                className="sm-bi-tab"
                aria-pressed={catMetric === 'profit'}
                onClick={() => setCatMetric('profit')}
              >
                Laba
              </button>
            </div>
          }
        />

        <ExpenseMixCard report={report} onJumpAddExpense={onJumpAddExpense} />
      </div>

      <OutletAndChannelVisuals report={report} />
    </div>
  );
}
