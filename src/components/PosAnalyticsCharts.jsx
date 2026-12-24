import { useMemo, useState } from 'react';
import { OUTLET_LABELS } from '../utils/modifiers';
import { CATEGORY_LABELS, formatIDR } from '../utils/pos';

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
 * Deterministic client-side Power BI preview dataset (NEVER written to PostgreSQL).
 * Responds dynamically to both `range` and `outlet` slicers so Owner can test every visual immediately.
 */
export function buildDemoBiReport(range = '7d', outlet = 'all') {
  const factor = outlet === 'blok-m' ? 0.56 : outlet === 'subud' ? 0.44 : 1;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const nowJkt = new Date(Date.now() + 7 * 3600 * 1000);

  const timeSeries = [];
  if (range === 'today') {
    const weights =
      outlet === 'blok-m'
        ? [0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 9, 14, 18, 22, 16, 11, 5] // 16:00-23:00 rush
        : outlet === 'subud'
          ? [7, 11, 13, 10, 9, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0] // 07:00-21:00
          : [4, 7, 9, 8, 7, 9, 8, 7, 7, 10, 13, 16, 19, 21, 15, 10, 4];
    weights.forEach((w, idx) => {
      const h = idx + 7;
      const orders = Math.max(0, Math.round(w * factor));
      const netSales = orders * 46000;
      const totalHpp = Math.round(netSales * 0.39);
      const grossProfit = netSales - totalHpp;
      const expenses = h === 12 ? Math.round(420000 * factor) : h === 17 ? Math.round(280000 * factor) : 0;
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
    const count = range === '7d' ? 7 : 14;
    const baseDaily = [3250000, 2890000, 3620000, 4180000, 5240000, 5890000, 4760000, 3120000, 2740000, 3880000, 4390000, 5410000, 6120000, 4950000];
    // Day index 2 includes a realistic rent/restock spike showing a red Net Loss day so Owner sees Untung vs Rugi clearly
    const baseExp = [780000, 720000, 2650000, 850000, 920000, 980000, 890000, 740000, 2400000, 810000, 870000, 950000, 1020000, 880000];
    for (let i = count - 1; i >= 0; i -= 1) {
      const d = new Date(nowJkt.getTime() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      const idx = (count - 1 - i) % baseDaily.length;
      const netSales = Math.round(baseDaily[idx] * factor);
      const totalHpp = Math.round(netSales * 0.385);
      const grossProfit = netSales - totalHpp;
      const expenses = Math.round(baseExp[idx] * factor);
      timeSeries.push({
        key,
        label: `${d.getUTCDate()} ${months[d.getUTCMonth()]}`,
        netSales,
        totalHpp,
        grossProfit,
        expenses,
        netProfit: grossProfit - expenses,
        orders: Math.max(12, Math.round(netSales / 47500)),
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
  const hourScale = range === 'today' ? 0.35 : range === '7d' ? 1 : 2.1;
  const hourlySales = hourlyWeights.map((w, i) => {
    const orders = Math.round(w * hourScale);
    return {
      hour: i + 7,
      label: `${String(i + 7).padStart(2, '0')}:00`,
      orders,
      netSales: orders * 46500,
    };
  });

  const qris = Math.round(totalCollected * 0.62);
  const edc = Math.round(totalCollected * 0.24);
  const cash = totalCollected - qris - edc;

  const coffeeRev = Math.round(netSales * 0.61);
  const nonCoffeeRev = Math.round(netSales * 0.21);
  const pastryRev = netSales - coffeeRev - nonCoffeeRev;

  const expBreak = [
    { category: 'Gaji', amount: Math.round(totalExpenses * 0.36) },
    { category: 'Sewa', amount: Math.round(totalExpenses * 0.27) },
    { category: 'Bahan & Kemasan', amount: Math.round(totalExpenses * 0.19) },
    { category: 'Listrik & Air', amount: Math.round(totalExpenses * 0.11) },
    { category: 'Marketing', amount: Math.max(0, totalExpenses - Math.round(totalExpenses * 0.93)) },
  ].filter((x) => x.amount > 0);

  const bmNet = Math.round((netSales / factor) * 0.56);
  const sbNet = Math.round((netSales / factor) * 0.44);
  const bmExp = Math.round((totalExpenses / factor) * 0.52);
  const sbExp = Math.round((totalExpenses / factor) * 0.48);

  return {
    isDemo: true,
    range,
    outlet,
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
      { categorySlug: 'coffee', qtySold: Math.round(paidOrders * 0.95), revenue: coffeeRev, hpp: Math.round(coffeeRev * 0.36), grossProfit: Math.round(coffeeRev * 0.64) },
      { categorySlug: 'non-coffee', qtySold: Math.round(paidOrders * 0.32), revenue: nonCoffeeRev, hpp: Math.round(nonCoffeeRev * 0.43), grossProfit: Math.round(nonCoffeeRev * 0.57) },
      { categorySlug: 'pastry', qtySold: Math.round(paidOrders * 0.28), revenue: pastryRev, hpp: Math.round(pastryRev * 0.42), grossProfit: Math.round(pastryRev * 0.58) },
    ],
    expenseBreakdown: expBreak,
    byOutlet: [
      {
        outletSlug: 'blok-m',
        paidOrders: Math.round((paidOrders / factor) * 0.56),
        netSales: bmNet,
        totalHpp: Math.round(bmNet * 0.38),
        grossProfit: Math.round(bmNet * 0.62),
        expenses: bmExp,
        netProfit: Math.round(bmNet * 0.62) - bmExp,
        totalCollected: Math.round(bmNet * 1.1),
      },
      {
        outletSlug: 'subud',
        paidOrders: Math.round((paidOrders / factor) * 0.44),
        netSales: sbNet,
        totalHpp: Math.round(sbNet * 0.39),
        grossProfit: Math.round(sbNet * 0.61),
        expenses: sbExp,
        netProfit: Math.round(sbNet * 0.61) - sbExp,
        totalCollected: Math.round(sbNet * 1.1),
      },
    ],
    topMenus: [
      { name: 'Kopi Susu Terjangkau', qtySold: Math.round(paidOrders * 0.34), revenue: Math.round(netSales * 0.22), hpp: Math.round(netSales * 0.08), grossProfit: Math.round(netSales * 0.14) },
      { name: 'Mont Blanc', qtySold: Math.round(paidOrders * 0.22), revenue: Math.round(netSales * 0.19), hpp: Math.round(netSales * 0.07), grossProfit: Math.round(netSales * 0.12) },
      { name: 'Matcha Latte Ceremonial Kyoto', qtySold: Math.round(paidOrders * 0.14), revenue: Math.round(netSales * 0.15), hpp: Math.round(netSales * 0.06), grossProfit: Math.round(netSales * 0.09) },
      { name: 'Earl Grey Mont Blanc', qtySold: Math.round(paidOrders * 0.12), revenue: Math.round(netSales * 0.11), hpp: Math.round(netSales * 0.04), grossProfit: Math.round(netSales * 0.07) },
      { name: 'Banana Cake Chocochips', qtySold: Math.round(paidOrders * 0.15), revenue: Math.round(netSales * 0.10), hpp: Math.round(netSales * 0.04), grossProfit: Math.round(netSales * 0.06) },
    ],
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
 * 1. Executive Power BI KPI Strip (6 Cards with Delta Badges & Profit/Loss State)
 */
export function BiExecutiveKpis({ report }) {
  const isProfit = report.netProfit >= 0;
  const totalCost = report.totalHpp + report.totalExpenses;
  const costRatio = report.netSales > 0 ? Number(((totalCost / report.netSales) * 100).toFixed(1)) : 0;

  return (
    <div className="sm-bi-kpi-grid">
      <div className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span>Penjualan Bersih</span>
          <DeltaPill current={report.netSales} previous={report.prevPeriod?.netSales} />
        </div>
        <strong className="cw-pos-tabular">{formatIDR(report.netSales)}</strong>
        <small>Omzet {formatIDR(report.grossSales)} · Diskon {formatIDR(report.totalDiscount)}</small>
      </div>

      <div className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span>Laba Kotor (Gross)</span>
          <DeltaPill current={report.grossProfit} previous={report.prevPeriod?.grossProfit} />
        </div>
        <strong className="cw-pos-tabular">{formatIDR(report.grossProfit)}</strong>
        <small>Margin Kotor {report.grossMarginPct}% · HPP {report.cogsRatioPct}%</small>
      </div>

      <div className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span>Total Beban (HPP + Ops)</span>
          <span className="sm-bi-pill-muted">{costRatio}% omzet</span>
        </div>
        <strong className="cw-pos-tabular">{formatIDR(totalCost)}</strong>
        <small>HPP {formatIDR(report.totalHpp)} · Ops {formatIDR(report.totalExpenses)}</small>
      </div>

      <div className={`sm-bi-kpi ${isProfit ? 'sm-bi-kpi--profit' : 'sm-bi-kpi--loss'}`}>
        <div className="sm-bi-kpi__head">
          <span>{isProfit ? 'Laba Bersih (Untung)' : 'Rugi Bersih (Defisit)'}</span>
          <DeltaPill current={report.netProfit} previous={report.prevPeriod?.netProfit} />
        </div>
        <strong className="cw-pos-tabular">{formatIDR(report.netProfit)}</strong>
        <small>Net Margin {report.netMarginPct}% · BEP {report.breakEvenPct}%</small>
      </div>

      <div className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span>Rata-rata Struk (AOV)</span>
          <DeltaPill current={report.paidOrders} previous={report.prevPeriod?.paidOrders} />
        </div>
        <strong className="cw-pos-tabular">{formatIDR(report.avgOrderValue || 0)}</strong>
        <small>
          {report.paidOrders} order lunas
          {report.voidCount > 0 ? ` · ${report.voidCount} void` : ''}
        </small>
      </div>

      <div className="sm-bi-kpi">
        <div className="sm-bi-kpi__head">
          <span>Cakupan Break-Even</span>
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
      </div>
    </div>
  );
}

/**
 * 2. Interactive Combo Chart: Omzet vs Laba/Rugi Bersih over Time
 */
export function TrendProfitLossChart({ timeSeries = [], range }) {
  const [mode, setMode] = useState('combo'); // 'combo' | 'net' | 'orders'
  const [hoverIdx, setHoverIdx] = useState(null);

  const W = 720;
  const H = 270;
  const pad = { top: 20, right: 18, bottom: 34, left: 60 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { minVal, maxVal, zeroY, scaleY, yTicks } = useMemo(() => {
    if (!timeSeries.length) {
      return { minVal: 0, maxVal: 100, zeroY: pad.top + plotH, scaleY: () => pad.top + plotH, yTicks: [0] };
    }
    const vals = timeSeries.flatMap((d) =>
      mode === 'orders'
        ? [d.orders, 0]
        : mode === 'net'
          ? [d.netProfit, 0]
          : [d.netSales, d.grossProfit, d.netProfit, 0]
    );
    const rawMin = Math.min(...vals, 0);
    const rawMax = Math.max(...vals, 10);
    const padSpan = (rawMax - rawMin) * 0.12 || 10;
    const lo = rawMin < 0 ? rawMin - padSpan : 0;
    const hi = rawMax + padSpan;
    const fn = (v) => pad.top + plotH - ((v - lo) / (hi - lo)) * plotH;
    const ticks = [lo, lo + (hi - lo) * 0.33, lo + (hi - lo) * 0.66, hi];
    if (lo < 0 && hi > 0) ticks.push(0);
    return { minVal: lo, maxVal: hi, zeroY: fn(0), scaleY: fn, yTicks: ticks };
  }, [timeSeries, mode, plotH, pad.top]);

  void minVal;
  void maxVal;

  const stepX = timeSeries.length > 0 ? plotW / timeSeries.length : plotW;
  const barW = Math.max(8, Math.min(34, stepX * 0.56));
  const hovered = hoverIdx !== null ? timeSeries[hoverIdx] : null;

  const netLinePath = useMemo(() => {
    if (timeSeries.length < 2) return '';
    return timeSeries
      .map((d, i) => {
        const cx = pad.left + i * stepX + stepX / 2;
        const cy = scaleY(mode === 'orders' ? d.orders : d.netProfit);
        return `${i === 0 ? 'M' : 'L'} ${cx.toFixed(1)} ${cy.toFixed(1)}`;
      })
      .join(' ');
  }, [timeSeries, stepX, scaleY, mode, pad.left]);

  return (
    <div className="sm-bi-card sm-bi-card--wide">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">Analisis Tren {range === 'today' ? 'Per Jam' : 'Harian'}</span>
          <h2>Grafik Penjualan, Keuntungan &amp; Kerugian</h2>
        </div>
        <div className="sm-bi-tabs" role="group" aria-label="Mode grafik tren">
          {[
            { id: 'combo', label: 'Omzet & Laba' },
            { id: 'net', label: 'Untung vs Rugi' },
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
        <p className="sm-bi-empty">Belum ada data pada rentang waktu ini.</p>
      ) : (
        <div className="sm-bi-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="sm-bi-svg"
            role="img"
            aria-label="Grafik tren penjualan dan laba rugi Semampire"
          >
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
                    stroke={isZero ? 'rgba(17,17,20,0.32)' : 'rgba(17,17,20,0.08)'}
                    strokeDasharray={isZero ? undefined : '4 4'}
                  />
                  <text
                    x={pad.left - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="sm-bi-axis-text"
                  >
                    {mode === 'orders' ? Math.round(tv) : formatCompactIDR(tv)}
                  </text>
                </g>
              );
            })}

            {/* Bars + Hover Hit Bands */}
            {timeSeries.map((d, i) => {
              const cx = pad.left + i * stepX + stepX / 2;
              const isHovered = hoverIdx === i;
              const primaryVal = mode === 'orders' ? d.orders : mode === 'net' ? d.netProfit : d.netSales;
              const yVal = scaleY(primaryVal);
              const rectY = primaryVal >= 0 ? yVal : zeroY;
              const rectH = Math.max(2, Math.abs(zeroY - yVal));
              const barColor =
                mode === 'net'
                  ? d.netProfit >= 0
                    ? '#16a34a'
                    : '#dc2626'
                  : mode === 'orders'
                    ? '#fe5b0c'
                    : isHovered
                      ? '#111114'
                      : 'rgba(17,17,20,0.16)';

              const showLabel =
                timeSeries.length <= 10 || i === 0 || i === timeSeries.length - 1 || i % 2 === 0;

              return (
                <g key={d.key} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
                  {isHovered && (
                    <rect
                      x={pad.left + i * stepX}
                      y={pad.top}
                      width={stepX}
                      height={plotH}
                      fill="rgba(254,91,12,0.07)"
                      rx="4"
                    />
                  )}
                  <rect
                    x={cx - barW / 2}
                    y={rectY}
                    width={barW}
                    height={rectH}
                    rx="4"
                    fill={barColor}
                  />
                  {/* Invisible full-column hover target */}
                  <rect
                    x={pad.left + i * stepX}
                    y={pad.top}
                    width={stepX}
                    height={plotH}
                    fill="transparent"
                  />
                  {showLabel && (
                    <text x={cx} y={H - 10} textAnchor="middle" className="sm-bi-axis-text">
                      {d.label}
                    </text>
                  )}
                </g>
              );
            })}

            {/* Net Profit / Loss Trend Line overlay in Combo mode */}
            {mode === 'combo' && netLinePath && (
              <>
                <path
                  d={netLinePath}
                  fill="none"
                  stroke="#fe5b0c"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {timeSeries.map((d, i) => {
                  const cx = pad.left + i * stepX + stepX / 2;
                  const cy = scaleY(d.netProfit);
                  const isNeg = d.netProfit < 0;
                  return (
                    <circle
                      key={`pt-${d.key}`}
                      cx={cx}
                      cy={cy}
                      r={hoverIdx === i ? 5.5 : 3.5}
                      fill={isNeg ? '#dc2626' : '#16a34a'}
                      stroke="#ffffff"
                      strokeWidth="1.8"
                      pointerEvents="none"
                    />
                  );
                })}
              </>
            )}
          </svg>

          {/* Power BI Floating Hover Inspector Bar */}
          <div className="sm-bi-inspector" aria-live="polite">
            {hovered ? (
              <>
                <strong>{hovered.label}</strong>
                <span>Omzet: <b>{formatIDR(hovered.netSales)}</b></span>
                <span>HPP: <b>{formatIDR(hovered.totalHpp)}</b></span>
                <span>Biaya Ops: <b>{formatIDR(hovered.expenses)}</b></span>
                <span className={hovered.netProfit >= 0 ? 'sm-bi-pos' : 'sm-bi-neg'}>
                  {hovered.netProfit >= 0 ? 'Untung' : 'Rugi'}: <b>{formatIDR(hovered.netProfit)}</b>
                </span>
                <span>{hovered.orders} order</span>
              </>
            ) : (
              <>
                <span className="sm-bi-legend"><i style={{ background: 'rgba(17,17,20,0.22)' }} /> Omzet Bersih</span>
                <span className="sm-bi-legend"><i style={{ background: '#16a34a' }} /> Hari Untung (+)</span>
                <span className="sm-bi-legend"><i style={{ background: '#dc2626' }} /> Hari Rugi (-)</span>
                <span className="sm-bi-legend"><i style={{ background: '#fe5b0c' }} /> Garis Tren Laba/Rugi</span>
                <span className="cw-pos-muted">Arahkan kursor ke grafik untuk rincian angka</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 3. Signature Power BI P&L Waterfall Bridge (Omzet -> Diskon -> HPP -> Biaya Ops -> Untung/Rugi)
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
  const H = 250;
  const pad = { top: 26, right: 16, bottom: 38, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const allVals = steps.flatMap((s) => [s.start, s.end, 0]);
  const lo = Math.min(...allVals, 0) * 1.15;
  const hi = Math.max(...allVals, 1000) * 1.15;
  const scaleY = (v) => pad.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const zeroY = scaleY(0);
  const stepW = plotW / steps.length;
  const barW = Math.min(54, stepW * 0.6);

  const colorMap = {
    total: '#111114',
    subtotal: '#3f3f46',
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
          <line x1={pad.left} x2={W - pad.right} y1={zeroY} y2={zeroY} stroke="rgba(17,17,20,0.35)" />
          <text x={pad.left - 8} y={zeroY + 4} textAnchor="end" className="sm-bi-axis-text">
            0
          </text>
          <text x={pad.left - 8} y={scaleY(hi * 0.85) + 4} textAnchor="end" className="sm-bi-axis-text">
            {formatCompactIDR(hi * 0.85)}
          </text>

          {steps.map((s, idx) => {
            const cx = pad.left + idx * stepW + stepW / 2;
            const y1 = scaleY(s.start);
            const y2 = scaleY(s.end);
            const rectY = Math.min(y1, y2);
            const rectH = Math.max(3, Math.abs(y1 - y2));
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
                    stroke="rgba(17,17,20,0.2)"
                    strokeDasharray="3 3"
                  />
                )}
                <rect
                  x={cx - barW / 2}
                  y={rectY}
                  width={barW}
                  height={rectH}
                  rx="5"
                  fill={colorMap[s.kind]}
                  opacity={hoverStep && !isHovered ? 0.55 : 1}
                />
                <text
                  x={cx}
                  y={rectY - 6}
                  textAnchor="middle"
                  className="sm-bi-val-label"
                  fill={s.kind === 'loss' ? '#dc2626' : s.kind === 'profit' ? '#16a34a' : '#111114'}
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
                  Porsi dari Omzet Kotor:{' '}
                  <b>{((Math.abs(hoverStep.value) / report.grossSales) * 100).toFixed(1)}%</b>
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
 * 4. Interactive SVG Donut Chart (used for Payment Mix & Category Revenue/Profit Mix)
 */
export function InteractiveDonutChart({ eyebrow, title, slices = [], centerLabel, headerRight }) {
  const [hoverId, setHoverId] = useState(null);
  const total = slices.reduce((acc, s) => acc + Math.max(0, s.value), 0);
  const R = 56;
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
        <p className="sm-bi-empty">Belum ada transaksi tercatat.</p>
      ) : (
        <div className="sm-bi-donut-layout" onMouseLeave={() => setHoverId(null)}>
          <div className="sm-bi-donut-ring">
            <svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label={title}>
              <circle cx="75" cy="75" r={R} fill="none" stroke="rgba(17,17,20,0.08)" strokeWidth="20" />
              {computed.map((s) => (
                <circle
                  key={s.id}
                  cx="75"
                  cy="75"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={hoverId === s.id ? 24 : 20}
                  strokeDasharray={`${s.len} ${C}`}
                  strokeDashoffset={s.dashOffset}
                  transform="rotate(-90 75 75)"
                  style={{ cursor: 'pointer', transition: 'stroke-width 0.15s ease' }}
                  onMouseEnter={() => setHoverId(s.id)}
                />
              ))}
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
 * 5. Peak Hours (Jam Ramai) Bar Chart (07:00 - 23:00 WIB)
 */
export function PeakHoursChart({ hourlySales = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);
  const maxSales = Math.max(...hourlySales.map((h) => h.netSales), 1);
  const peak = hourlySales.reduce(
    (best, cur) => (cur.netSales > (best?.netSales || 0) ? cur : best),
    null
  );
  const hovered = hoverIdx !== null ? hourlySales[hoverIdx] : null;

  const W = 560;
  const H = 190;
  const pad = { top: 16, right: 10, bottom: 28, left: 10 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const step = hourlySales.length > 0 ? plotW / hourlySales.length : plotW;
  const barW = Math.max(10, step * 0.62);

  return (
    <div className="sm-bi-card">
      <div className="sm-bi-card__head">
        <div>
          <span className="sm-bi-eyebrow">Traffic &amp; Staffing (07:00 – 23:00 WIB)</span>
          <h2>Jam Paling Ramai (Peak Hours)</h2>
        </div>
        {peak && peak.netSales > 0 && (
          <span className="sm-bi-delta sm-bi-delta--hot">Puncak {peak.label}</span>
        )}
      </div>

      <div className="sm-bi-chart-wrap" onMouseLeave={() => setHoverIdx(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} className="sm-bi-svg" role="img" aria-label="Grafik jam ramai penjualan">
          {hourlySales.map((h, i) => {
            const cx = pad.left + i * step + step / 2;
            const ratio = h.netSales / maxSales;
            const bh = Math.max(3, ratio * plotH);
            const isPeak = ratio >= 0.78 && h.netSales > 0;
            const isHovered = hoverIdx === i;
            return (
              <g key={h.hour} onMouseEnter={() => setHoverIdx(i)} style={{ cursor: 'crosshair' }}>
                <rect
                  x={cx - barW / 2}
                  y={pad.top + plotH - bh}
                  width={barW}
                  height={bh}
                  rx="4"
                  fill={isHovered ? '#111114' : isPeak ? '#fe5b0c' : 'rgba(17,17,20,0.2)'}
                />
                <rect x={pad.left + i * step} y={pad.top} width={step} height={plotH} fill="transparent" />
                {i % 2 === 0 && (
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
              <span>Order: <b>{hovered.orders} transaksi</b></span>
              <span>Omzet: <b>{formatIDR(hovered.netSales)}</b></span>
            </>
          ) : (
            <span className="cw-pos-muted">
              Batang oranye menandai jam puncak (rush hour) — ideal untuk atur jadwal barista Blok M &amp; Subud.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 6. Expense Breakdown + Outlet Net Profit Visual Bars
 */
export function OutletAndExpenseVisuals({ report }) {
  const maxOutletSales = Math.max(...(report.byOutlet || []).map((o) => o.netSales), 1);
  const totalExp = report.totalExpenses || 0;
  const catColors = ['#fe5b0c', '#111114', '#16a34a', '#2563eb', '#eab308', '#71717a'];

  return (
    <div className="sm-bi-grid-2">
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
            const pctWidth = Math.max(4, Math.round((o.netSales / maxOutletSales) * 100));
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
            <span className="sm-bi-eyebrow">Kontrol Beban Usaha</span>
            <h2>Komposisi Biaya Operasional</h2>
          </div>
          <strong className="cw-pos-tabular">{formatIDR(totalExp)}</strong>
        </div>

        {!report.expenseBreakdown || report.expenseBreakdown.length === 0 ? (
          <p className="sm-bi-empty">Belum ada biaya operasional tercatat pada periode ini.</p>
        ) : (
          <div className="sm-bi-bars-stack">
            {report.expenseBreakdown.map((ex, i) => {
              const pct = totalExp > 0 ? (ex.amount / totalExp) * 100 : 0;
              return (
                <div key={ex.category} className="sm-bi-exp-row">
                  <div className="sm-bi-exp-row__top">
                    <span>{ex.category}</span>
                    <strong className="cw-pos-tabular">
                      {formatIDR(ex.amount)} <small>({pct.toFixed(1)}%)</small>
                    </strong>
                  </div>
                  <div className="sm-bi-progress" aria-hidden="true">
                    <div
                      className="sm-bi-progress__fill"
                      style={{
                        width: `${Math.max(4, pct)}%`,
                        background: catColors[i % catColors.length],
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Complete Power BI Analytics Bundle rendered inside PosProfitView
 */
export function PowerBiDashboardSection({ report }) {
  const [catMetric, setCatMetric] = useState('revenue');

  const paymentSlices = useMemo(
    () => [
      { id: 'qris', label: 'QRIS Dinamis', value: report.paymentBreakdown?.qris || 0, color: '#fe5b0c' },
      { id: 'edc', label: 'EDC BCA', value: report.paymentBreakdown?.edc_bca || 0, color: '#111114' },
      { id: 'cash', label: 'Tunai', value: report.paymentBreakdown?.cash || 0, color: '#16a34a' },
    ],
    [report.paymentBreakdown]
  );

  const catColors = { coffee: '#111114', 'non-coffee': '#16a34a', pastry: '#fe5b0c' };
  const categorySlices = useMemo(
    () =>
      (report.categoryMix || []).map((c) => {
        const margin = c.revenue > 0 ? Math.round((c.grossProfit / c.revenue) * 100) : 0;
        return {
          id: c.categorySlug,
          label: CATEGORY_LABELS[c.categorySlug] || c.categorySlug,
          sub: `${c.qtySold} cup/pcs · Margin ${margin}%`,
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

      <div className="sm-bi-grid-2">
        <ProfitWaterfallChart report={report} />
        <PeakHoursChart hourlySales={report.hourlySales || []} />
      </div>

      <div className="sm-bi-grid-2">
        <InteractiveDonutChart
          eyebrow="Channel Pembayaran"
          title="Komposisi QRIS, EDC BCA & Tunai"
          slices={paymentSlices}
          centerLabel="Total Masuk"
        />

        <InteractiveDonutChart
          eyebrow="Kontribusi Kategori Menu"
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
                Laba Kotor
              </button>
            </div>
          }
        />
      </div>

      <OutletAndExpenseVisuals report={report} />
    </div>
  );
}
