import { useEffect, useRef, useState } from "react";
import {
  Area,
  Bar,
  Line,
  ResponsiveContainer,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceDot,
} from "recharts";
import {
  Zap,
  Wind,
  Activity,
  ArrowRight,
  Droplets,
  Gauge,
  AlertTriangle,
  MapPin,
  Cpu,
  ShieldCheck,
  Satellite,
  CalendarClock,
  TrendingUp,
  SlidersHorizontal,
  FileText,
} from "lucide-react";
import { day, fmt, money, project } from "./economics";
import { KineticChartFrame, KineticSparkline } from "./Kinetic";
import { useInViewOnce } from "./useInViewOnce";
import solarHeroImg from "./assets/solar-hero.jpg";

const energyFmt = (kwh) =>
  kwh >= 1000 ? `${fmt(kwh / 1000, 2)} MWh` : `${fmt(kwh, 1)} kWh`;

export function FloatingTiltCard({ className = "", children }) {
  const cardRef = useRef(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, ty: 0, gx: 50, gy: 50, active: false });

  function canTilt() {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return (
      window.matchMedia("(hover: hover)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function handleMouseMove(e) {
    if (!canTilt() || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const py = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const ry = Number(((px - 0.5) * 10).toFixed(2));
    const rx = Number(((0.5 - py) * 10).toFixed(2));
    setTilt({
      rx: Math.max(-5, Math.min(5, rx)),
      ry: Math.max(-5, Math.min(5, ry)),
      ty: -4,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
      active: true,
    });
  }

  function handleMouseLeave() {
    setTilt({ rx: 0, ry: 0, ty: 0, gx: 50, gy: 50, active: false });
  }

  return (
    <div style={{ perspective: "1000px" }} className="h-full">
      <div
        ref={cardRef}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className={`relative overflow-hidden h-full ${className}`}
        style={{
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(${tilt.ty}px)`,
          transition: tilt.active
            ? "transform 110ms ease-out"
            : "transform 350ms cubic-bezier(0.22, 1, 0.36, 1)",
          transformStyle: "preserve-3d",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-300"
          style={{
            opacity: tilt.active ? 1 : 0,
            background: `radial-gradient(240px circle at ${tilt.gx}% ${tilt.gy}%, rgba(242, 116, 87, 0.14), rgba(255, 255, 255, 0.08) 45%, transparent 72%)`,
          }}
        />
        {children}
      </div>
    </div>
  );
}

function useCountUp(target, duration = 1150) {
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [value, setValue] = useState(() => (reduced ? target : 0));

  useEffect(() => {
    if (reduced) return undefined;
    let raf = 0;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, duration]);

  return reduced ? target : value;
}

function AnimatedNumber({ value, format = (v) => fmt(v, 2) }) {
  const animated = useCountUp(Number(value) || 0);
  return <>{format(animated)}</>;
}

function RadialSoilingGauge({ pct, actionNeeded }) {
  const clamped = Math.min(35, Math.max(0, Number(pct) || 0));
  const ratio = Math.min(1, clamped / 25); // 25% soiling = full sweep
  const pctAnimated = useCountUp(Number(pct) || 0, 1300);
  const cx = 110;
  const cy = 102;
  const r = 80;
  const startDeg = 150;
  const sweepDeg = 240;
  const endDeg = startDeg + sweepDeg * ratio;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const pt = (deg, rad = r) => ({
    x: cx + rad * Math.cos(toRad(deg)),
    y: cy + rad * Math.sin(toRad(deg)),
  });

  const describeArc = (sDeg, eDeg) => {
    const start = pt(sDeg);
    const end = pt(eDeg);
    const large = eDeg - sDeg > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };

  const trackPath = describeArc(startDeg, startDeg + sweepDeg);
  const tip = pt(endDeg);
  const gradId = actionNeeded ? "ov2GaugeHot" : "ov2GaugeCalm";
  const tickDegs = Array.from({ length: 25 }, (_, i) => startDeg + (sweepDeg * i) / 24);

  return (
    <div className="ov2-gauge" role="img" aria-label={`Array soiling ${fmt(pct, 2)}%`}>
      <svg viewBox="0 0 220 198" className="ov2-gauge-svg" aria-hidden="true">
        <defs>
          <linearGradient id="ov2GaugeHot" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#F5B942" />
            <stop offset="55%" stopColor="#FB923C" />
            <stop offset="100%" stopColor="#F27457" />
          </linearGradient>
          <linearGradient id="ov2GaugeCalm" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#2DD4BF" />
            <stop offset="60%" stopColor="#F5B942" />
            <stop offset="100%" stopColor="#FB923C" />
          </linearGradient>
          <radialGradient id="ov2GaugeCore" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5b942" stopOpacity="0.22" />
            <stop offset="58%" stopColor="#fb923c" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#fb923c" stopOpacity="0" />
          </radialGradient>
          <filter id="ov2GaugeGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="0" stdDeviation="5" floodColor="#FB923C" floodOpacity="0.45" />
          </filter>
        </defs>

        {/* Orbital ring + twin satellites */}
        <circle
          cx={cx}
          cy={cy}
          r="94"
          fill="none"
          stroke="rgba(255,255,255,0.14)"
          strokeWidth="1"
          strokeDasharray="2 8"
          className="ov2-gauge-orbit-ring"
        />
        <g className="ov2-gauge-orbiter">
          <circle cx={cx} cy={cy - 94} r="6.5" fill="rgba(245,185,66,0.22)" />
          <circle cx={cx} cy={cy - 94} r="2.6" fill="#fcd34d" />
          <circle cx={cx} cy={cy + 94} r="1.9" fill="#2dd4bf" opacity="0.9" />
        </g>

        {/* Calibrated tick marks inside the arc */}
        <g>
          {tickDegs.map((deg, i) => {
            const major = i % 6 === 0;
            const a = pt(deg, major ? 65 : 68);
            const b = pt(deg, 73);
            return (
              <line
                key={deg}
                x1={a.x.toFixed(2)}
                y1={a.y.toFixed(2)}
                x2={b.x.toFixed(2)}
                y2={b.y.toFixed(2)}
                stroke={major ? "rgba(255,255,255,0.52)" : "rgba(255,255,255,0.16)"}
                strokeWidth={major ? 1.8 : 1}
                strokeLinecap="round"
              />
            );
          })}
        </g>

        <circle cx={cx} cy={cy} r="52" fill="url(#ov2GaugeCore)" className="ov2-gauge-core" />

        <path
          d={trackPath}
          fill="none"
          stroke="rgba(255,255,255,0.09)"
          strokeWidth="13"
          strokeLinecap="round"
        />
        {ratio > 0.004 && (
          <path
            d={trackPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="13"
            strokeLinecap="round"
            pathLength="100"
            strokeDasharray="100"
            className="ov2-gauge-active"
            style={{ "--ov2-off": 100 - ratio * 100 }}
            filter="url(#ov2GaugeGlow)"
          />
        )}
        {ratio > 0.004 && (
          <g className={actionNeeded ? "ov2-gauge-tip ov2-gauge-tip-pulse" : "ov2-gauge-tip"}>
            <circle cx={tip.x} cy={tip.y} r="15" fill="rgba(245,185,66,0.17)" className="ov2-gauge-tip-halo" />
            <circle cx={tip.x} cy={tip.y} r="6.5" fill="#fff" stroke="rgba(10,12,16,0.9)" strokeWidth="2" />
          </g>
        )}
      </svg>
      <div className="ov2-gauge-center">
        <span className="ov2-gauge-pct">
          {fmt(pctAnimated, 2)}
          <span className="ov2-gauge-unit">%</span>
        </span>
        <span className="ov2-gauge-label">soiling loss</span>
      </div>
      <span className="ov2-gauge-scale ov2-gauge-scale-l">0%</span>
      <span className="ov2-gauge-scale ov2-gauge-scale-r">25%+</span>
    </div>
  );
}

export function OverviewBento({
  site,
  profile,
  status: s,
  forecast,
  plan,
  cost,
  tariff: _tariff,
  kwhInput,
  setKwhInput,
  onSubmitKwh,
  kwhNote,
  actionBusy,
  busy,
  onOpenWashModal,
  onOpenForecast,
  onOpenInverters,
  onOpenReport,
  animateEntrance: _animateEntrance = false,
}) {
  const [hoveredBar, setHoveredBar] = useState(null);
  const [barsRef, barsInView] = useInViewOnce({ threshold: 0.3 });
  const [splitRef, splitInView] = useInViewOnce({ threshold: 0.4 });
  const [pm10Ref, pm10InView] = useInViewOnce({ threshold: 0.4 });
  const [readRef, readInView] = useInViewOnce({ threshold: 0.25 });
  const soilingPct = Number(s?.current_soiling_pct || 0);
  const deliveredNum = 100 - Math.min(100, Math.max(0, soilingPct));
  const deliveredAnimated = useCountUp(deliveredNum);

  const daysSinceWash = Math.max(0, Number(s?.days_since_last_wash ?? 0));
  const dailyRevLoss = Number(s?.daily_revenue_loss_inr || 0);
  const totalRevLoss =
    s?.cumulative_loss_inr != null
      ? Number(s.cumulative_loss_inr)
      : Math.max(
          dailyRevLoss,
          Math.round(dailyRevLoss * Math.max(1, daysSinceWash * 0.55)),
        );
  const washCostInr = Number(plan?.washCostInr ?? cost ?? s?.wash_cost_inr ?? 0);
  const actionNeeded = washCostInr > 0 ? totalRevLoss >= washCostInr : false;
  const overCostInr = Math.max(0, totalRevLoss - washCostInr);

  const pm10Now = Number(s?.latest_pm10_ugm3 || 0);
  const dustNow = Number(s?.latest_dust_ugm3 || 0);
  const pm10MarkerPct = Math.min(96, Math.max(4, (pm10Now / 200) * 100));
  const pm10Word = pm10Now < 50 ? "Clean air" : pm10Now < 100 ? "Moderate" : pm10Now < 150 ? "Heavy dust" : "Severe dust";

  const rows14 = (plan?.rows || []).slice(0, 14);
  const highestProjectedSoiling = Math.max(
    0,
    soilingPct,
    ...rows14.map((r) => Number(r.predicted_soiling_pct || 0)),
  );
  const maxScalePct = Math.max(highestProjectedSoiling * 1.2, 15);
  const washIdx = plan?.date
    ? rows14.findIndex((x) => x.date === plan.date)
    : -1;
  const rangeLabel =
    rows14.length >= 2
      ? `${day(rows14[0].date)} – ${day(rows14[rows14.length - 1].date)}`
      : "Next 14 days";

  let washBigDate = "Hold";
  let washYearDay = "Monitor dust";
  let washSubhead = "No wash needed in 14d";
  if (plan?.date) {
    const dtObj = new Date(plan.date + "T00:00:00");
    washBigDate = day(plan.date);
    washYearDay = `${dtObj.toLocaleDateString("en-GB", { weekday: "long" })} · ${dtObj.getFullYear()}`;
    washSubhead = `Wash on ${plan.date}`;
  }

  const anomalyCount = Number(s?.filtered_anomalies_count || 0);
  const outlierCount = Number(s?.outlier_count || 0);
  const qualityFlag = s?.quality_flag || "VALID";
  const qualityLabel =
    qualityFlag === "NIGHT_IDLE"
      ? "Night idle"
      : qualityFlag === "VALID"
        ? "Valid"
        : qualityFlag === "CLOUD_TRANSIENT"
          ? "Cloud transient"
          : "Grid trip";
  const baselinePrPct = ((s?.clean_baseline_pr || 0.86) * 100).toFixed(1);
  const commYear = s?.commissioning_year || 2026;
  const lastUpdatedLabel = s?.last_updated ? s.last_updated.replace("T", " ") : "Live";
  const modelLabel = forecast?.model_source || s?.model_source || "XGBoost Forecaster";

  const focusRow =
    hoveredBar != null && rows14[hoveredBar]
      ? rows14[hoveredBar]
      : rows14[washIdx >= 0 ? washIdx : 0];
  const focusIsWash = Boolean(
    focusRow && washIdx >= 0 && rows14.indexOf(focusRow) === washIdx,
  );

  const seriesFromRows = (pick, fallback) => {
    const vals = rows14
      .map(pick)
      .map(Number)
      .filter((v) => Number.isFinite(v));
    return vals.length > 1 ? vals : fallback;
  };
  const ramp = (value, factors = [0.55, 0.75, 0.9, 1]) =>
    factors.map((f) => Number(value || 0) * f);
  const lost24Spark = seriesFromRows(
    (r) => r.predicted_lost_kwh,
    ramp(s?.last_24h_lost_kwh),
  );
  const bleedSpark = seriesFromRows((r) => r.daily_loss_inr, ramp(dailyRevLoss));
  const totalLossSpark = seriesFromRows(
    (r) => r.cumulative_loss_inr,
    ramp(totalRevLoss),
  );
  const netSpark = seriesFromRows(
    (r) => Number(r.cumulative_loss_inr || 0) - washCostInr,
    [0, 0.35, 0.7, 1].map((f) => (totalRevLoss - washCostInr) * f),
  );

  return (
    <div className="ov2">
      {/* ── HERO ─────────────────────────────────────────── */}
      <section className="ov2-hero ov2-rise">
        <img className="ov2-hero-img" src={solarHeroImg} alt="" aria-hidden="true" />
        <div className="ov2-hero-shade" aria-hidden="true" />
        <div className="ov2-hero-inner">
          <div className="ov2-hero-copy">
            <div className="ov2-eyebrow">
              <span className="ov2-live">
                <i aria-hidden="true" /> Live
              </span>
              <span className="ov2-eyebrow-text">
                {site} &bull; {profile.label} &bull; {modelLabel}
              </span>
            </div>

            <div className="ov2-num-row">
              <span className="ov2-num" aria-label={`${fmt(deliveredNum, 2)} percent delivered`}>
                {fmt(deliveredAnimated, 2)}
                <span className="ov2-num-unit">%</span>
              </span>
              {actionNeeded && (
                <span className="ov2-alert-chip" role="status">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {overCostInr > 0
                    ? `Wash due · ${money(overCostInr)} over ${money(washCostInr)} wash cost`
                    : `Wash due · Break-even reached (${money(washCostInr)})`}
                </span>
              )}
            </div>

            <h1 className="ov2-title">
              of clean-sky <em>sunlight</em> is reaching the grid.
            </h1>

            <p className="ov2-copy">
              It has been <strong>{daysSinceWash} days</strong> since the last wash.{" "}
              {actionNeeded
                ? `Cumulative lost revenue (${money(totalRevLoss)}) has exceeded the ${money(washCostInr)} wash cost — every dry day erodes yield further.`
                : `Cumulative lost revenue (${money(totalRevLoss)}) is below the ${money(washCostInr)} wash cost.`}{" "}
              The optimizer&apos;s next window is{" "}
              <strong>{plan?.date ? day(plan.date, true) : "the next optimal window"}</strong>.
            </p>

            <div className="ov2-actions">
              <button
                type="button"
                className="ov2-btn-primary"
                disabled={busy || actionBusy}
                onClick={onOpenWashModal}
              >
                <Droplets className="w-4 h-4" />
                <span>Log wash completed</span>
              </button>
              {onOpenForecast && (
                <button type="button" className="ov2-btn-ghost" onClick={onOpenForecast}>
                  <span>14-day forecast</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
              {onOpenReport && (
                <button type="button" className="ov2-btn-ghost" onClick={onOpenReport}>
                  <FileText className="w-4 h-4" />
                  <span>Export Report</span>
                </button>
              )}
            </div>

            {outlierCount > 0 && (
              <button
                type="button"
                className="ov2-outlier-note"
                onClick={onOpenInverters}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>
                  {outlierCount} {outlierCount === 1 ? "inverter" : "inverters"} flagged &middot; excluded from wash calc
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="ov2-gauge-card">
            <div className="ov2-gauge-head">
              <span>Array soiling</span>
              <span className={actionNeeded ? "ov2-pill ov2-pill-hot" : "ov2-pill ov2-pill-calm"}>
                <i aria-hidden="true" />
                {actionNeeded ? "Action needed" : "Optimal"}
              </span>
            </div>
            <RadialSoilingGauge pct={soilingPct} actionNeeded={actionNeeded} />
            <div className="ov2-gauge-foot">
              <div>
                <span className="ov2-gauge-foot-label">Clean-sky baseline PR</span>
                <span className="ov2-gauge-foot-val">{baselinePrPct}%</span>
              </div>
              <div className="ov2-gauge-foot-r">
                <span className="ov2-gauge-foot-label">Commissioned</span>
                <span className="ov2-gauge-foot-val">{commYear}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="ov2-kpis">
          <div className="ov2-kpi">
            <span className="ov2-kpi-label">Lost in 24 h</span>
            <span className="ov2-kpi-val ov2-kpi-val-hot">
              <AnimatedNumber value={s?.last_24h_lost_kwh} format={(v) => fmt(v, 0)} />
              <small>kWh</small>
            </span>
            <KineticSparkline data={lost24Spark} tone="hot" className="ov2-kpi-spark" />
          </div>
          <div className="ov2-kpi">
            <span className="ov2-kpi-label">Revenue bleed</span>
            <span className="ov2-kpi-val">
              <AnimatedNumber value={dailyRevLoss} format={(v) => money(v)} />
              <small>per day</small>
            </span>
            <KineticSparkline data={bleedSpark} tone="coral" className="ov2-kpi-spark" />
          </div>
          <div className="ov2-kpi">
            <span className="ov2-kpi-label">Lost since last wash</span>
            <span className="ov2-kpi-val">
              <AnimatedNumber value={totalRevLoss} format={(v) => money(v)} />
              <small>{daysSinceWash}d</small>
            </span>
            <KineticSparkline data={totalLossSpark} tone="amber" className="ov2-kpi-spark" />
          </div>
          <div className="ov2-kpi">
            <span className="ov2-kpi-label">
              {plan?.date ? `Net saving · wash ${day(plan.date)}` : "Net saving after wash"}
            </span>
            <span className="ov2-kpi-val ov2-kpi-val-gain">
              <AnimatedNumber value={plan?.savings || 0} format={(v) => money(v)} />
            </span>
            <KineticSparkline data={netSpark} tone="gain" className="ov2-kpi-spark" />
          </div>
        </div>
      </section>

      {/* ── WASH WINDOW TICKET ───────────────────────────── */}
      <section className="ov2-ticket ov2-rise" style={{ animationDelay: "120ms" }}>
        <div className="ov2-stub">
          <div className="ov2-stub-top">
            <span className="ov2-stub-eyebrow">
              <CalendarClock className="w-4 h-4" /> Next wash window
            </span>
            <span className="ov2-stub-badge">{plan?.date ? "Recommended" : "Monitor"}</span>
          </div>
          <div className="ov2-stub-date">
            <span className="ov2-stub-day">{washBigDate}</span>
            <span className="ov2-stub-when">
              <em>{washYearDay}</em>
              <small>{washSubhead}</small>
            </span>
          </div>
          <p className="ov2-stub-reason">
            {plan?.reason ||
              `Cumulative energy loss exceeds ₹${cost} wash cost with no heavy rain forecast.`}
          </p>
          <div className="ov2-stub-stats">
            <div>
              <span className="ov2-stub-stat-label">Net saving after wash</span>
              <span className="ov2-stub-stat-val ov2-stub-stat-gain">{money(plan?.savings || 0)}</span>
            </div>
            <div>
              <span className="ov2-stub-stat-label">Wash cost</span>
              <span className="ov2-stub-stat-val">{money(cost)}</span>
            </div>
          </div>
          <span className="ov2-stub-pivot" aria-hidden="true">
            <Droplets className="w-4 h-4" />
          </span>
        </div>

        <div className="ov2-chart">
          <div className="ov2-chart-head">
            <span className="ov2-chart-title">14-day dust build · Cumulative Loss vs Wash Cost</span>
            <span className="ov2-chart-range">{rangeLabel} · Break-even {money(washCostInr)}</span>
          </div>

          <div className="ov2-chart-stage">
            <div ref={barsRef} className={`ov2-bars-box ${barsInView ? "is-in" : ""}`}>

            {washIdx >= 0 && rows14.length > 0 && (
              <span
                className="ov2-wash-flag"
                style={{ left: `${((washIdx + 0.5) / rows14.length) * 100}%` }}
                aria-hidden="true"
              >
                {washIdx === 0 ? "Wash today" : "Wash"}
              </span>
            )}
            {washIdx !== 0 && (
              <span className="ov2-now-pill" aria-hidden="true">
                Now {fmt(soilingPct, 2)}%
              </span>
            )}

            <div
              className="ov2-bars"
              style={{ gridTemplateColumns: `repeat(${Math.max(rows14.length, 1)}, minmax(0, 1fr))` }}
              role="list"
              aria-label="14-day dust build bars"
            >
              {rows14.map((r, idx) => {
                const isWash = idx === washIdx;
                const isRain = Number(r.forecast_rain_mm || 0) >= 5.0;
                const daySoiling = Number(r.predicted_soiling_pct || 0);
                const heightPct = Math.min(100, Math.max(7, (daySoiling / maxScalePct) * 100));
                const isFocus = hoveredBar === idx;
                return (
                  <button
                    key={r.date}
                    type="button"
                    role="listitem"
                    className={"ov2-bar-btn" + (isFocus ? " is-focus" : "")}
                    style={{ animationDelay: `${idx * 40}ms`, "--kt-i": idx }}
                    onMouseEnter={() => setHoveredBar(idx)}
                    onFocus={() => setHoveredBar(idx)}
                    onMouseLeave={() => setHoveredBar(null)}
                    onBlur={() => setHoveredBar(null)}
                    aria-label={`${day(r.date, true)}: ${fmt(r.predicted_soiling_pct, 2)}% soiling, ${r.forecast_rain_mm}mm rain${isWash ? ", recommended wash day" : ""}`}
                  >
                    <span
                      className={
                        "ov2-bar" +
                        (isWash ? " ov2-bar-wash" : isRain ? " ov2-bar-rain" : " ov2-bar-dust")
                      }
                      style={{ height: `${heightPct}%` }}
                    />
                  </button>
                );
              })}
            </div>
            </div>
          </div>

          <div
            className="ov2-chart-days"
            style={{ gridTemplateColumns: `repeat(${Math.max(rows14.length, 1)}, minmax(0, 1fr))` }}
            aria-hidden="true"
          >
            {rows14.map((r) => (
              <span key={`day-${r.date}`}>{Number(String(r.date).slice(8, 10)) || ""}</span>
            ))}
          </div>

          <div className="ov2-readout" aria-live="polite">
            {focusRow ? (
              <>
                <span className="ov2-readout-date">
                  {day(focusRow.date, true)}
                  {focusIsWash && <b className="ov2-readout-wash">Wash day</b>}
                </span>
                <span className="ov2-readout-meta">
                  {fmt(focusRow.predicted_soiling_pct, 2)}% soiling
                  {" · "}
                  {Number(focusRow.forecast_rain_mm || 0) >= 5
                    ? `Rain ${fmt(focusRow.forecast_rain_mm, 1)} mm`
                    : "Dry"}
                  {" · cum. loss "}
                  {money(focusRow.cumulative_loss_inr || plan?.savings || 0)}
                  {" / "}
                  {money(washCostInr)} wash cost
                </span>
              </>
            ) : (
              <span className="ov2-readout-meta">Hover a day to inspect the forecast</span>
            )}
            <span className="ov2-legend">
              <span><i className="ov2-dot ov2-dot-dust" /> Dust build</span>
              <span><i className="ov2-dot ov2-dot-rain" /> Rain ≥ 5 mm</span>
              <span><i className="ov2-dot ov2-dot-wash" /> Wash day</span>
            </span>
          </div>
        </div>
      </section>

      {/* ── INSTRUMENT ROW ───────────────────────────────── */}
      <div className="ov2-row3">
        <section className="ov2-card ov2-rise" style={{ animationDelay: "200ms" }}>
          <header className="ov2-card-head">
            <span className="ov2-card-icon"><Zap className="w-4 h-4" /></span>
            <h2>Clean-sky energy</h2>
          </header>

          <div ref={splitRef} className={`ov2-split ${splitInView ? "is-in" : ""}`} aria-hidden="true">
            <span className="ov2-split-done" style={{ width: `${deliveredNum}%` }} />
            <span className="ov2-split-lost" />
          </div>
          <div className="ov2-split-legend">
            <span><i className="ov2-dot ov2-dot-done" /> Delivered <b>{fmt(deliveredNum, 2)}%</b></span>
            <span><i className="ov2-dot ov2-dot-lost" /> Lost to dust <b>{fmt(soilingPct, 2)}%</b></span>
          </div>

          <div className="ov2-mini-stats">
            <div>
              <span className="ov2-mini-label">Delivered in 24 h</span>
              <span className="ov2-mini-val ov2-mini-done">{energyFmt(s?.last_24h_actual_kwh)}</span>
            </div>
            <div>
              <span className="ov2-mini-label">Lost in 24 h</span>
              <span className="ov2-mini-val ov2-mini-lost">{fmt(s?.last_24h_lost_kwh, 0)} kWh</span>
            </div>
          </div>

          <form onSubmit={onSubmitKwh} className="ov2-quicklog">
            <div className="ov2-quicklog-head">
              <span>Quick log today&apos;s kWh</span>
            </div>
            <div className="ov2-quicklog-row">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                placeholder="e.g. 11500"
                autoComplete="off"
                aria-label="Quick log today's kWh"
                className="ov2-kwh-input"
                value={kwhInput}
                onChange={(e) => setKwhInput(e.target.value)}
              />
              <button
                type="submit"
                className="ov2-btn-save"
                disabled={busy || actionBusy || kwhInput === "" || Number(kwhInput) < 0}
              >
                Save
              </button>
            </div>
            {kwhNote && (
              <p className={"ov2-quicklog-note" + (kwhNote.ok ? " is-ok" : " is-err")} aria-live="polite">
                {kwhNote.text}
              </p>
            )}
          </form>
        </section>

        <section className="ov2-card ov2-rise" style={{ animationDelay: "280ms" }}>
          <header className="ov2-card-head">
            <span className="ov2-card-icon"><Wind className="w-4 h-4" /></span>
            <h2>Airborne dust</h2>
            <span className="ov2-card-word">{pm10Word}</span>
          </header>

          <div className="ov2-pm10">
            <span className="ov2-pm10-val">
              <AnimatedNumber value={pm10Now} format={(v) => fmt(v, 1)} />
            </span>
            <span className="ov2-pm10-unit">
              µg/m³
              <small>PM10 right now</small>
            </span>
          </div>

          <div ref={pm10Ref} className={`ov2-pm10-scale ${pm10InView ? "is-in" : ""}`}>
            <div className="ov2-pm10-track" aria-hidden="true">
              <span
                className="ov2-pm10-marker"
                style={{ left: `${pm10MarkerPct}%` }}
              />
            </div>
            <div className="ov2-pm10-ticks" aria-hidden="true">
              <span>0</span><span>100</span><span>200+ dust</span>
            </div>
          </div>

          <div className="ov2-card-foot">
            <span>Coarse dust settle</span>
            <b>{fmt(dustNow, 0)} µg/m³</b>
          </div>
        </section>

        <section className="ov2-card ov2-rise" style={{ animationDelay: "360ms" }}>
          <header className="ov2-card-head">
            <span className="ov2-card-icon"><Gauge className="w-4 h-4" /></span>
            <h2>Plant readout</h2>
          </header>

          <ul ref={readRef} className={`ov2-readlist ${readInView ? "is-in" : ""}`}>
            <li>
              <span className="ov2-readlist-ic"><MapPin className="w-4 h-4" /></span>
              <span className="ov2-readlist-txt">
                <b>Location</b>
                <small>Jodhpur · 25° tilt</small>
              </span>
              <span className="ov2-readlist-val">26.24°N, 73.02°E</span>
            </li>
            <li>
              <span className="ov2-readlist-ic"><Cpu className="w-4 h-4" /></span>
              <span className="ov2-readlist-txt">
                <b>Rated capacity</b>
                <small>
                  {fmt(s?.ac_capacity_kw || 2520, 0)} kW AC
                  {s?.specific_energy_kwh_per_kw != null ? ` · ${fmt(s.specific_energy_kwh_per_kw, 2)} kWh/kW` : ""}
                </small>
              </span>
              <span className="ov2-readlist-val">9 × ASW350K-HT</span>
            </li>
            <li>
              <span className="ov2-readlist-ic"><ShieldCheck className="w-4 h-4" /></span>
              <span className="ov2-readlist-txt">
                <b>Telemetry quality</b>
                <small>{anomalyCount} intervals scrubbed</small>
              </span>
              <span className="ov2-pill ov2-pill-amber">
                <i aria-hidden="true" />
                {qualityLabel}
              </span>
            </li>
            <li>
              <span className="ov2-readlist-ic"><Satellite className="w-4 h-4" /></span>
              <span className="ov2-readlist-txt">
                <b>Gateway sync</b>
                <small>Uno Q bridge · Open-Meteo</small>
              </span>
              <span className="ov2-readlist-val">{lastUpdatedLabel}</span>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}

function ForecastChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const isForecast = r.pred_soiling_pct != null && r.hist_soiling_pct == null;
  const pct = r.pred_soiling_pct ?? r.hist_soiling_pct;
  return (
    <div className="tip da-tip">
      <b>
        {day(r.date, true)} · {isForecast ? "XGBoost Forecast" : "Historical"}
      </b>
      <div className="flex justify-between gap-4">
        <span>Soiling loss</span>
        <strong>{fmt(pct, 2)}%</strong>
      </div>
      {r.weather_tag && (
        <div className="flex justify-between gap-4">
          <span>Sky condition</span>
          <strong className="text-[#80CBC4]">{r.weather_tag}</strong>
        </div>
      )}
      {r.p10_soiling_pct != null && r.p90_soiling_pct != null && (
        <div className="flex justify-between gap-4">
          <span>P10–P90 band</span>
          <strong className="text-amber-300 tabular-nums">
            {fmt(r.p10_soiling_pct, 2)}% – {fmt(r.p90_soiling_pct, 2)}%
          </strong>
        </div>
      )}
      {r.pm10 != null && (
        <div className="flex justify-between gap-4">
          <span>PM10</span>
          <strong>{fmt(r.pm10, 1)} µg/m³</strong>
        </div>
      )}
      {r.rain_mm != null && (
        <div className="flex justify-between gap-4">
          <span>Rain</span>
          <strong>{fmt(r.rain_mm, 1)} mm</strong>
        </div>
      )}
      {r.roi_shaded != null && (
        <div className="flex justify-between gap-4 text-emerald-400">
          <span>Post-wash target</span>
          <strong>0.20%</strong>
        </div>
      )}
    </div>
  );
}

function DiurnalTooltip({ active, payload, clearRefDate }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const actual = Number(r.actual_kw || 0);
  const twin = Number(r.clean_kw || 0);
  const gap = Math.max(0, twin - actual);
  const gapPct = twin > 1 ? (gap / twin) * 100 : 0;
  return (
    <div className="tip da-tip">
      <b>
        {day(r.date, true)} {r.time} IST
      </b>
      <div className="flex justify-between gap-4">
        <span>Actual ABT Meter</span>
        <strong className="text-[#4DB6AC] tabular-nums">{fmt(actual, 1)} kW</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Weather-Matched Twin</span>
        <strong className="text-[#F5B942] tabular-nums">{fmt(twin, 1)} kW</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Gap (Twin &minus; Actual)</span>
        <strong className="text-rose-300 tabular-nums">
          {fmt(gap, 1)} kW ({fmt(gapPct, 2)}%)
        </strong>
      </div>
      {r.clear_ref_kw != null && (
        <div className="flex justify-between gap-4">
          <span>Clear Ref ({clearRefDate ? day(clearRefDate) : "14 Dec"})</span>
          <strong className="text-slate-300 tabular-nums">{fmt(r.clear_ref_kw, 1)} kW</strong>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <span>Irradiance</span>
        <strong className="tabular-nums">{fmt(r.ghi, 0)} W/m²</strong>
      </div>
    </div>
  );
}

const axisProps = {
  axisLine: false,
  tickLine: false,
  tick: { fill: "#8b98a8", fontSize: 12.5 },
};

const chartAnim = {
  isAnimationActive: true,
  animationDuration: 1100,
  animationEasing: "ease-out",
};

export function ForecastChartCard({
  daily,
  plan,
  forecast,
  status,
  hours,
  clearRefDate,
  clearRefPeakKw,
}) {
  const [showPower, setShowPower] = useState(true);
  const [showFull24h, setShowFull24h] = useState(false);
  const [showClearRef, setShowClearRef] = useState(true);
  const histTail = (daily || []).slice(-10);
  const fcRows = plan?.rows || [];
  const fcDayMap = Object.fromEntries((forecast?.days || []).map((x) => [x.date, x]));
  const backtest = forecast?.backtest || plan?.backtest;
  const washIdx = plan?.date ? fcRows.findIndex((r) => r.date === plan.date) : -1;

  const combined = [];
  histTail.forEach((d, idx) => {
    const isBridge = idx === histTail.length - 1 && fcRows.length > 0;
    const pct = Number(d.soiling_pct);
    combined.push({
      date: d.date,
      hist_soiling_pct: pct,
      pred_soiling_pct: isBridge ? pct : null,
      p10_soiling_pct: isBridge ? pct : null,
      p90_soiling_pct: isBridge ? pct : null,
      band_base: isBridge ? pct : null,
      band_span: isBridge ? 0 : null,
      roi_shaded: null,
      weather_tag: d.weather_tag || "Clear",
      pm10: d.avg_pm10,
      rain_mm: d.rain_mm,
    });
  });

  fcRows.forEach((r, idx) => {
    const afterWash = washIdx >= 0 && idx >= washIdx;
    const rawFc = fcDayMap[r.date] || r;
    const pred = Number(r.predicted_soiling_pct);
    const p10 = rawFc.p10_soiling_pct != null ? Number(rawFc.p10_soiling_pct) : null;
    const p90 = rawFc.p90_soiling_pct != null ? Number(rawFc.p90_soiling_pct) : null;
    combined.push({
      date: r.date,
      hist_soiling_pct: null,
      pred_soiling_pct: pred,
      p10_soiling_pct: p10,
      p90_soiling_pct: p90,
      band_base: p10,
      band_span: p10 != null && p90 != null ? Math.max(0, Number((p90 - p10).toFixed(2))) : null,
      roi_shaded: afterWash ? pred : null,
      weather_tag: rawFc.natural_rain_wash ? "Rain Wash" : "Forecast Clear",
      pm10: r.forecast_pm10,
      rain_mm: r.forecast_rain_mm,
    });
  });

  return (
    <section className="da-card da-panel ov2-rise">
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <Activity className="w-5 h-5" />
            </span>
            14-day soiling trajectory
          </h2>
          <p className="da-card-sub">
            {forecast?.model_source || status?.model_source || "XGBoost Soiling Forecaster"} · Historical
            accumulation &amp; predicted dust curve
            {backtest && (
              <>
                {" "}
                &middot;{" "}
                <span className="inline-flex items-center gap-1 rounded-full bg-[#4DB6AC]/15 border border-[#4DB6AC]/35 px-2 py-0.5 text-[11px] font-semibold text-[#80CBC4] tabular-nums">
                  MAE &plusmn;{fmt(backtest.mae_pct, 2)}% ({backtest.days_evaluated} clear days)
                </span>
              </>
            )}
          </p>
        </div>
        {plan?.date && (
          <span className="ov2-pill ov2-pill-calm">
            <i aria-hidden="true" />
            Optimal wash {day(plan.date)} · Net +{money(plan.savings)}
          </span>
        )}
      </div>

      <KineticChartFrame className="h-[320px] w-full">
        <ResponsiveContainer>
          <ComposedChart
            data={combined}
            margin={{ top: 12, left: 0, right: 16, bottom: 4 }}
          >
            <defs>
              <linearGradient id="tabHistGold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.32} />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="tabRoiGreen" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10b981" stopOpacity={0.34} />
                <stop offset="100%" stopColor="#10b981" stopOpacity={0.05} />
              </linearGradient>
              <linearGradient id="p10p90BandGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fbbf24" stopOpacity={0.22} />
                <stop offset="100%" stopColor="#fbbf24" stopOpacity={0.08} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
            <XAxis
              {...axisProps}
              dataKey="date"
              tickFormatter={(d) => day(d)}
              minTickGap={26}
              tickMargin={10}
            />
            <YAxis
              {...axisProps}
              width={52}
              tickFormatter={(v) => `${v}%`}
              domain={[0, "auto"]}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: "#f5b942", strokeWidth: 1.4, strokeDasharray: "4 3" }}
              content={<ForecastChartTooltip />}
            />
            {plan?.date && (
              <Area
                type="monotone"
                dataKey="roi_shaded"
                stroke="#10b981"
                strokeWidth={1.5}
                strokeDasharray="3 3"
                fill="url(#tabRoiGreen)"
                connectNulls={false}
                {...chartAnim}
              />
            )}
            <Area
              type="monotone"
              dataKey="band_base"
              stackId="p10p90"
              stroke="none"
              fill="transparent"
              connectNulls={false}
              isAnimationActive={false}
              tooltipType="none"
            />
            <Area
              type="monotone"
              dataKey="band_span"
              stackId="p10p90"
              stroke="#fbbf24"
              strokeOpacity={0.28}
              strokeWidth={1}
              fill="url(#p10p90BandGrad)"
              connectNulls={false}
              isAnimationActive={false}
              tooltipType="none"
            />
            <Area
              type="monotone"
              dataKey="hist_soiling_pct"
              stroke="#f59e0b"
              strokeWidth={3}
              fill="url(#tabHistGold)"
              connectNulls={false}
              activeDot={{ r: 5, stroke: "#0b0d10", strokeWidth: 2 }}
              {...chartAnim}
            />
            <Line
              type="monotone"
              dataKey="pred_soiling_pct"
              stroke="#fbbf24"
              strokeWidth={3}
              strokeDasharray="7 5"
              dot={false}
              connectNulls={false}
              activeDot={{ r: 5, fill: "#fbbf24", stroke: "#0b0d10", strokeWidth: 2 }}
              {...chartAnim}
            />
            {plan?.date && (
              <ReferenceLine
                x={plan.date}
                stroke="#10b981"
                strokeWidth={2.5}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </KineticChartFrame>

      {/* Digital Twin Power Curve Toggle */}
      <div className="da-divider">
        {(() => {
          const allHours = Array.isArray(hours) ? hours : [];
          const daylightHours = allHours
            .filter((r) => r.time >= "06:30" && r.time <= "18:00")
            .sort((a, b) => String(a.time).localeCompare(String(b.time)));
          const plotHours = showFull24h ? allHours : daylightHours.length > 0 ? daylightHours : allHours;
          const peakRow = plotHours.reduce(
            (best, r) => (Number(r.clean_kw || 0) > Number(best?.clean_kw || -1) ? r : best),
            null,
          );
          const peakActual = Number(peakRow?.actual_kw || 0);
          const peakTwin = Number(peakRow?.clean_kw || 0);
          const peakGap = Math.max(0, peakTwin - peakActual);
          const peakGapPct = peakTwin > 1 ? (peakGap / peakTwin) * 100 : 0;
          const hasClearRefCurve = plotHours.some((r) => r.clear_ref_kw != null);
          const resolvedRefPeak =
            clearRefPeakKw != null
              ? Number(clearRefPeakKw)
              : plotHours.reduce((m, r) => Math.max(m, Number(r.clear_ref_kw || 0)), 0);
          const clearLabel = clearRefDate ? day(clearRefDate) : "14 Dec";

          return (
            <>
              <div className="da-subheadrow flex-wrap gap-2">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="da-subhead">24h digital twin vs. actual meter output (kW)</span>
                  {peakTwin > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/12 px-2.5 py-0.5 text-[11px] font-medium text-slate-200 tabular-nums">
                      Peak: <strong className="text-[#4DB6AC]">{fmt(peakActual, 0)} kW</strong> &bull; Twin:{" "}
                      <strong className="text-[#F5B942]">{fmt(peakTwin, 0)} kW</strong> &bull; Soiling gap:{" "}
                      <strong className="text-rose-300">
                        {fmt(peakGap, 1)} kW (~{fmt(peakGapPct, 2)}%)
                      </strong>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={showFull24h ? "ov2-btn-ghost da-btn-sm" : "ov2-btn-primary da-btn-sm"}
                    onClick={() => setShowFull24h((v) => !v)}
                  >
                    {showFull24h ? "Daylight 06:30–18:00" : "Full 24h"}
                  </button>
                  {(hasClearRefCurve || resolvedRefPeak > 0) && (
                    <button
                      type="button"
                      className={showClearRef ? "ov2-btn-primary da-btn-sm" : "ov2-btn-ghost da-btn-sm"}
                      onClick={() => setShowClearRef((v) => !v)}
                    >
                      Clear Ref ({clearLabel})
                    </button>
                  )}
                  <button
                    type="button"
                    className="ov2-btn-ghost da-btn-sm"
                    onClick={() => setShowPower((v) => !v)}
                  >
                    {showPower ? "Hide power curve" : "Show power curve"}
                  </button>
                </div>
              </div>

              {showPower && plotHours.length > 0 && (
                <>
                  <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300 mb-2 mt-1">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 h-0.5 bg-[#4DB6AC] inline-block rounded" />
                      Actual ABT Meter (kW)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-4 border-t-2 border-dashed border-[#F5B942] inline-block" />
                      Weather-Matched Twin (kW)
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-2.5 bg-sky-400/35 border border-sky-400/50 inline-block rounded-sm" />
                      Irradiance (W/m²)
                    </span>
                    {showClearRef && (hasClearRefCurve || resolvedRefPeak > 0) && (
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-4 border-t border-dotted border-slate-400 inline-block" />
                        Clear-Sky Ref ({clearLabel}
                        {resolvedRefPeak > 0 ? ` · ${fmt(resolvedRefPeak, 0)} kW` : ""})
                      </span>
                    )}
                  </div>

                  <KineticChartFrame className="h-[250px] w-full">
                    <ResponsiveContainer>
                      <ComposedChart data={plotHours} margin={{ top: 12, left: 10, right: 16, bottom: 4 }}>
                        <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
                        <XAxis {...axisProps} dataKey="time" minTickGap={22} tickMargin={8} />
                        <YAxis
                          {...axisProps}
                          width={74}
                          tickFormatter={(v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)} MW` : `${v}`)}
                          domain={[0, (dataMax) => Math.max(Number(dataMax || 0) * 1.12, 2200)]}
                          label={{
                            value: "Power (kW)",
                            angle: -90,
                            position: "insideLeft",
                            fill: "#94a3b8",
                            fontSize: 11,
                            dx: 2,
                          }}
                        />
                        <YAxis
                          {...axisProps}
                          yAxisId="ghi"
                          orientation="right"
                          width={64}
                          domain={[0, 3200]}
                          ticks={[0, 400, 800]}
                          label={{
                            value: "Irradiance (W/m²)",
                            angle: 90,
                            position: "insideRight",
                            fill: "#94a3b8",
                            fontSize: 11,
                            dx: -4,
                          }}
                        />
                        <Tooltip
                          isAnimationActive={false}
                          cursor={{ stroke: "#f5b942", strokeWidth: 1.4, strokeDasharray: "4 3" }}
                          content={<DiurnalTooltip clearRefDate={clearRefDate} />}
                        />
                        <Bar
                          yAxisId="ghi"
                          dataKey="ghi"
                          fill="#38bdf8"
                          opacity={0.2}
                          maxBarSize={18}
                          radius={[3, 3, 0, 0]}
                          {...chartAnim}
                        />
                        {showClearRef && resolvedRefPeak > 0 && (
                          <ReferenceLine
                            y={resolvedRefPeak}
                            stroke="#94a3b8"
                            strokeDasharray="3 4"
                            strokeOpacity={0.5}
                            label={{
                              value: `Clear Peak (${clearLabel}): ${fmt(resolvedRefPeak, 0)} kW`,
                              position: "insideTopRight",
                              fill: "#94a3b8",
                              fontSize: 10.5,
                            }}
                          />
                        )}
                        {showClearRef && hasClearRefCurve && (
                          <Line
                            type="monotone"
                            dataKey="clear_ref_kw"
                            stroke="#94a3b8"
                            strokeWidth={1.5}
                            strokeDasharray="3 4"
                            dot={false}
                            connectNulls
                            {...chartAnim}
                          />
                        )}
                        <Line
                          type="monotone"
                          dataKey="clean_kw"
                          stroke="#F5B942"
                          strokeWidth={2.4}
                          strokeDasharray="6 4"
                          dot={false}
                          activeDot={{ r: 4, fill: "#F5B942", stroke: "#0b0d10", strokeWidth: 2 }}
                          {...chartAnim}
                        />
                        <Line
                          type="monotone"
                          dataKey="actual_kw"
                          stroke="#4DB6AC"
                          strokeWidth={2.75}
                          dot={false}
                          activeDot={{ r: 4.5, fill: "#4DB6AC", stroke: "#0b0d10", strokeWidth: 2 }}
                          {...chartAnim}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </KineticChartFrame>
                </>
              )}
            </>
          );
        })()}
      </div>
    </section>
  );
}

function BreakevenTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const isGain = r.net_delta_inr >= 0;
  return (
    <div className="tip da-tip">
      <b>{day(r.date, true)}</b>
      <div className="flex justify-between gap-4">
        <span>Daily Loss</span>
        <strong>{money(r.daily_loss_inr)}</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Cumulative Loss</span>
        <strong className="text-amber-300">{money(r.cumulative_loss_inr)}</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Wash Cost</span>
        <strong>{money(r.wash_cost_inr)}</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>{isGain ? "Net Gain" : "Deficit"}</span>
        <strong className={isGain ? "text-emerald-400" : "text-rose-300"}>
          {isGain ? "+" : ""}
          {money(r.net_delta_inr)}
        </strong>
      </div>
    </div>
  );
}

export function BreakevenCrossingCard({
  plan,
  cost,
  tariff = 6.5,
  rec,
  site,
  demo,
  setDraft,
  request,
  refresh,
}) {
  const baseWashCost = Number(plan?.washCostInr ?? cost ?? 15000);
  const baseTariff = Number(tariff || 6.5);
  const [simTariff, setSimTariff] = useState(null);
  const [simCost, setSimCost] = useState(null);
  const [dustMult, setDustMult] = useState(1.0);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveNote, setSaveNote] = useState("");

  const activeTariff = simTariff ?? baseTariff;
  const activeCost = simCost ?? baseWashCost;
  const isSimulated =
    simTariff !== null || simCost !== null || Math.abs(dustMult - 1.0) > 1e-6;

  const sourceRows = rec?.daily_economics?.length ? rec.daily_economics : plan?.rows || [];
  const startLossPct =
    sourceRows.length > 0
      ? Math.max(
          0,
          Number(sourceRows[0].predicted_soiling_pct || 0) -
            Number(sourceRows[0].predicted_daily_delta_pct || 0),
        )
      : 0;

  const scaledRows =
    Math.abs(dustMult - 1.0) < 1e-6
      ? sourceRows
      : sourceRows.map((r) => {
          const cleanKwh = Number(r.expected_clean_kwh || 0);
          const origPct = Number(r.predicted_soiling_pct || 0);
          const scaledPct = r.natural_rain_wash
            ? origPct
            : Math.min(60, Math.max(0, startLossPct + (origPct - startLossPct) * dustMult));
          const lostKwh =
            cleanKwh > 0
              ? cleanKwh * Math.max(0, scaledPct / 100 - 0.002)
              : Number(r.predicted_lost_kwh || 0) * dustMult;
          return {
            ...r,
            predicted_soiling_pct: Number(scaledPct.toFixed(2)),
            predicted_lost_kwh: Number(Math.max(0, lostKwh).toFixed(2)),
          };
        });

  const activePlan = isSimulated
    ? project(scaledRows, activeCost, activeTariff, null)
    : plan;

  const washCostInr = Number(activePlan?.washCostInr ?? activeCost ?? 0);
  const fcRows = activePlan?.rows || [];
  const breakevenDate =
    activePlan?.breakevenDate ??
    fcRows.find((r) => Number(r.cumulative_loss_inr || 0) >= washCostInr)?.date ??
    null;
  const breakevenRow = breakevenDate
    ? fcRows.find((r) => r.date === breakevenDate) ?? null
    : null;

  const chartRows = fcRows.map((r) => {
    const cumLoss = Number(r.cumulative_loss_inr || 0);
    return {
      date: r.date,
      daily_loss_inr: Number(r.daily_loss_inr || 0),
      cumulative_loss_inr: cumLoss,
      wash_cost_inr: washCostInr,
      net_delta_inr: cumLoss - washCostInr,
    };
  });

  async function handleSaveSettings() {
    if (demo || saveBusy) return;
    setSaveBusy(true);
    setSaveNote("");
    try {
      await request(
        `/api/plants/${encodeURIComponent(site)}/wash-cost`,
        { wash_cost_inr: activeCost },
        "PATCH",
      );
      setDraft?.((d) => ({
        ...d,
        cost: String(activeCost),
        tariff: String(activeTariff.toFixed(2)),
      }));
      setSimCost(null);
      setSimTariff(null);
      setSaveNote(`Saved ${money(activeCost)} wash cost & ₹${fmt(activeTariff, 2)}/kWh tariff.`);
      await refresh?.();
    } catch (err) {
      setSaveNote(err?.message || "Failed to save simulated settings.");
    } finally {
      setSaveBusy(false);
    }
  }

  return (
    <section className="da-card da-panel ov2-rise" style={{ animationDelay: "90ms" }}>
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <TrendingUp className="w-5 h-5" />
            </span>
            Cumulative Loss (₹) vs. Wash Cost
          </h2>
          <p className="da-card-sub">
            14-day revenue bleed crossover against {isSimulated ? "simulated" : "saved"} wash cost (
            {money(washCostInr)}) · Tariff ₹{fmt(activeTariff, 2)}/kWh · Dust {fmt(dustMult, 1)}x
          </p>
        </div>
        {breakevenRow ? (
          <span className="ov2-pill ov2-pill-calm">
            <i aria-hidden="true" />
            Break-even &middot; {day(breakevenRow.date)}
          </span>
        ) : (
          <span className="ov2-pill ov2-pill-muted">
            <i aria-hidden="true" />
            No break-even in 14d
          </span>
        )}
      </div>

      {/* Live What-If Simulator */}
      <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5B942]" />
            Interactive What-If Economics Simulator
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {isSimulated && (
              <button
                type="button"
                className="ov2-btn-ghost da-btn-sm"
                onClick={() => {
                  setSimTariff(null);
                  setSimCost(null);
                  setDustMult(1.0);
                  setSaveNote("");
                }}
              >
                Reset to Saved
              </button>
            )}
            {!demo && (
              <button
                type="button"
                className="ov2-btn-primary da-btn-sm"
                disabled={saveBusy}
                onClick={handleSaveSettings}
              >
                {saveBusy ? "Saving…" : "Save to Plant Settings"}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>PPA Tariff</span>
              <strong className="text-white tabular-nums">₹{fmt(activeTariff, 2)}/kWh</strong>
            </div>
            <input
              type="range"
              min="2.5"
              max="10.0"
              step="0.1"
              value={Math.min(10, Math.max(2.5, activeTariff))}
              onChange={(e) => setSimTariff(Number(e.target.value))}
              className="w-full accent-[#F5B942]"
              aria-label="What-If PPA Tariff"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>Wash Cost</span>
              <strong className="text-white tabular-nums">{money(activeCost)}</strong>
            </div>
            <input
              type="range"
              min="5000"
              max="40000"
              step="500"
              value={Math.min(40000, Math.max(5000, activeCost))}
              onChange={(e) => setSimCost(Number(e.target.value))}
              className="w-full accent-[#F5B942]"
              aria-label="What-If Wash Cost"
            />
          </label>

          <label className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>Dust Multiplier</span>
              <strong className="text-[#F5B942] tabular-nums">{fmt(dustMult, 1)}x</strong>
            </div>
            <input
              type="range"
              min="0.5"
              max="2.0"
              step="0.1"
              value={dustMult}
              onChange={(e) => setDustMult(Number(e.target.value))}
              className="w-full accent-[#F5B942]"
              aria-label="What-If Dust Multiplier"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-300 tabular-nums border-t border-white/10">
          <span>
            14d Unwashed Loss:{" "}
            <strong className="text-white">{money(activePlan?.uncleanedLoss || 0)}</strong>
          </span>
          <span>
            Recommended Wash:{" "}
            <strong className="text-white">{activePlan?.date ? day(activePlan.date, true) : "Hold / Wait"}</strong>
          </span>
          <span>
            Projected Net Gain:{" "}
            <strong className="text-[#80CBC4]">{money(activePlan?.savings || 0)}</strong>
          </span>
        </div>

        {saveNote && (
          <p className="text-xs text-[#80CBC4]" role="status">
            {saveNote}
          </p>
        )}
      </div>

      <KineticChartFrame className="h-[280px] w-full">
        <ResponsiveContainer>
          <ComposedChart
            data={chartRows}
            margin={{ top: 18, left: 10, right: 18, bottom: 4 }}
          >
            <defs>
              <linearGradient id="breakevenGoldGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#F5B942" stopOpacity={0.34} />
                <stop offset="100%" stopColor="#F5B942" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
            <XAxis
              {...axisProps}
              dataKey="date"
              tickFormatter={(d) => day(d)}
              minTickGap={22}
              tickMargin={10}
            />
            <YAxis
              {...axisProps}
              width={86}
              tickFormatter={(v) => money(v)}
              domain={[0, (dataMax) => Math.max(Number(dataMax || 0) * 1.1, washCostInr * 1.15, 1000)]}
            />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: "#f5b942", strokeWidth: 1.4, strokeDasharray: "4 3" }}
              content={<BreakevenTooltip />}
            />
            <ReferenceLine
              y={washCostInr}
              stroke="#94a3b8"
              strokeDasharray="6 4"
              strokeWidth={1.75}
              label={{
                value: `Wash Cost · ${money(washCostInr)}`,
                position: "insideTopRight",
                fill: "#e2e8f0",
                fontSize: 11,
                fontWeight: 700,
              }}
            />
            {breakevenRow && (
              <ReferenceLine
                x={breakevenRow.date}
                stroke="#4DB6AC"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}
            <Area
              type="monotone"
              dataKey="cumulative_loss_inr"
              stroke="#F5B942"
              strokeWidth={3}
              fill="url(#breakevenGoldGrad)"
              activeDot={{ r: 5, fill: "#F5B942", stroke: "#0b0d10", strokeWidth: 2 }}
              {...chartAnim}
            />
            {breakevenRow && (
              <ReferenceDot
                x={breakevenRow.date}
                y={breakevenRow.cumulative_loss_inr}
                r={6}
                fill="#4DB6AC"
                stroke="#0b0d10"
                strokeWidth={2}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </KineticChartFrame>
    </section>
  );
}
