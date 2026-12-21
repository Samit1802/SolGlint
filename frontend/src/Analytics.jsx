import { useMemo } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, CloudRainWind, Gauge } from "lucide-react";
import { day, fmt, money } from "./economics";
import { KineticChartFrame } from "./Kinetic";
import { pearson } from "./stats";

const axisProps = {
  axisLine: false,
  tickLine: false,
  tick: { fill: "#8b98a8", fontSize: 12 },
};
const chartAnim = {
  isAnimationActive: true,
  animationDuration: 1000,
  animationEasing: "ease-out",
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));

function buildRateLabel(built, days) {
  if (!Number.isFinite(built) || days < 2) return "—";
  const rate = built / days;
  return `${rate >= 0 ? "+" : ""}${rate.toFixed(2)}%/d`;
}

/* ────────────────────────────────────────────────────────────────
   1 · Weather correlation — why did soiling build?
   Uses history.daily: avg_pm10 (µg/m³), rain_mm, soiling_pct.
   ──────────────────────────────────────────────────────────────── */
function WeatherTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  const hasDelta = r.delta_soiling != null && Number.isFinite(r.delta_soiling);
  return (
    <div className="tip da-tip">
      <b>{day(r.date, true)}</b>
      <div className="flex justify-between gap-4">
        <span>Soiling</span>
        <strong>{fmt(r.soiling_pct, 2)}%</strong>
      </div>
      {hasDelta && (
        <div className="flex justify-between gap-4">
          <span>&Delta;Soiling</span>
          <strong>
            {r.delta_soiling >= 0 ? "+" : ""}
            {fmt(r.delta_soiling, 2)}%/d
          </strong>
        </div>
      )}
      <div className="flex justify-between gap-4">
        <span>PM10</span>
        <strong>{fmt(r.avg_pm10, 1)} &mu;g/m&sup3;</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Rain</span>
        <strong>{fmt(r.rain_mm, 1)} mm</strong>
      </div>
    </div>
  );
}

export function WeatherCorrelationCard({ history }) {
  const rows = useMemo(() => {
    const daily = Array.isArray(history?.daily) ? history.daily : [];
    const base = daily
      .map((d) => ({
        date: d.date,
        soiling_pct: Number(d.soiling_pct),
        avg_pm10: Number(d.avg_pm10),
        rain_mm: Number(d.rain_mm || 0),
      }))
      .filter((d) => Number.isFinite(d.soiling_pct));
    return base.map((d, i) => ({
      ...d,
      delta_soiling: i === 0 ? null : d.soiling_pct - base[i - 1].soiling_pct,
    }));
  }, [history]);

  const stats = useMemo(() => {
    const rain = rows.map((r) => r.rain_mm);
    const soil = rows.map((r) => r.soiling_pct);
    const deltaPairs = rows.slice(1);
    const deltaSoil = deltaPairs.map((r) => r.delta_soiling);
    const deltaPm = deltaPairs.map((r) => r.avg_pm10);
    const deltaRain = deltaPairs.map((r) => r.rain_mm);

    const pmCorr = pearson(deltaPm, deltaSoil);
    const rainCorr = pearson(deltaRain, deltaSoil);
    const totalRain = rain.reduce((s, v) => s + v, 0);
    const maxRain = rain.length ? Math.max(...rain) : 0;
    const spanDays = Math.max(1, soil.length - 1);
    const built = soil.length > 1 ? soil[soil.length - 1] - soil[0] : NaN;
    const netRate = Number.isFinite(built) && soil.length > 1 ? built / spanDays : null;
    const rate = buildRateLabel(built, spanDays);
    return { pmCorr, rainCorr, totalRain, maxRain, rate, netRate };
  }, [rows]);

  const hasData = rows.length > 2;
  const pmText =
    stats.pmCorr == null
      ? "—"
      : `${stats.pmCorr >= 0 ? "+" : ""}${stats.pmCorr.toFixed(2)}`;
  const isNegativeTrend = stats.netRate != null && stats.netRate < 0;
  const trendLabel = isNegativeTrend ? `Net trend ${stats.rate}` : `Build rate ${stats.rate}`;
  const trendPillCls = isNegativeTrend ? "ov2-pill ov2-pill-calm" : "ov2-pill ov2-pill-amber";

  const verdict =
    stats.rainCorr != null && stats.rainCorr < -0.25 && stats.totalRain > 0
      ? "Rain days visibly knocked soiling down — natural wash-off is doing part of the cleaning."
      : isNegativeTrend
        ? "Apparent soiling dropped across this window despite minimal rain — reflecting an array wash recovery or improved atmospheric clarity / lower haze rather than wind-blown deposition."
        : stats.pmCorr != null && stats.pmCorr > 0.45
          ? "Daily ΔSoiling deposition tracks airborne PM10 closely — rising loss reflects wind-blown particle settling."
          : "Dust accumulation is steady across the window; neither PM10 spikes nor rain wash dominate daily ΔSoiling.";

  return (
    <section className="da-card da-panel ov2-rise" style={{ animationDelay: "240ms" }}>
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <CloudRainWind className="w-5 h-5" />
            </span>
            Why is soiling building?
          </h2>
          <p className="da-card-sub">
            PM10 &harr; &Delta;Soiling rate vs cumulative soiling and rain over the last {rows.length || 0} days
          </p>
        </div>
        <span className={trendPillCls}>
          <i aria-hidden="true" />
          {trendLabel}
        </span>
      </div>

      <div className="an-stats" aria-label="Weather correlation statistics">
        <div className="an-stat">
          <span className="an-stat-label">PM10 &harr; &Delta;Soiling</span>
          <span className="an-stat-val">{pmText}</span>
          <span className="an-stat-note">corr. w/ daily deposition rate</span>
        </div>
        <div className="an-stat">
          <span className="an-stat-label">Rain &harr; &Delta;Soiling</span>
          <span className="an-stat-val">
            {stats.rainCorr == null ? "—" : `${stats.rainCorr >= 0 ? "+" : ""}${stats.rainCorr.toFixed(2)}`}
          </span>
          <span className="an-stat-note">negative = rain wash-off</span>
        </div>
        <div className="an-stat">
          <span className="an-stat-label">Rain in window</span>
          <span className="an-stat-val">{fmt(stats.totalRain, 1)} mm</span>
          <span className="an-stat-note">heaviest day {fmt(stats.maxRain, 1)} mm</span>
        </div>
      </div>

      {hasData ? (
        <>
          <KineticChartFrame className="h-[250px] w-full">
            <ResponsiveContainer>
              <ComposedChart data={rows} margin={{ top: 12, left: 6, right: 12, bottom: 4 }}>
                <defs>
                  <linearGradient id="anSoilGold" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
                <XAxis {...axisProps} dataKey="date" tickFormatter={(d) => day(d)} minTickGap={26} tickMargin={8} />
                <YAxis
                  {...axisProps}
                  yAxisId="soil"
                  width={56}
                  tickFormatter={(v) => `${v}%`}
                  domain={[0, "auto"]}
                  label={{
                    value: "Soiling (%)",
                    angle: -90,
                    position: "insideLeft",
                    fill: "#f59e0b",
                    fontSize: 11,
                    fontWeight: 700,
                    offset: 6,
                  }}
                />
                <YAxis
                  {...axisProps}
                  yAxisId="pm"
                  orientation="right"
                  width={58}
                  tickFormatter={(v) => `${v}`}
                  domain={[0, "auto"]}
                  label={{
                    value: "PM10 (µg/m³)",
                    angle: 90,
                    position: "insideRight",
                    fill: "#2dd4bf",
                    fontSize: 11,
                    fontWeight: 700,
                    offset: 6,
                  }}
                />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ stroke: "#f5b942", strokeWidth: 1.4, strokeDasharray: "4 3" }}
                  content={<WeatherTooltip />}
                />
                <Bar yAxisId="soil" dataKey="rain_mm" fill="#38bdf8" opacity={0.55} maxBarSize={18} {...chartAnim} />
                <Area
                  yAxisId="soil"
                  type="monotone"
                  dataKey="soiling_pct"
                  stroke="#f59e0b"
                  strokeWidth={2.6}
                  fill="url(#anSoilGold)"
                  dot={false}
                  activeDot={{ r: 5, fill: "#f59e0b", stroke: "#0b0d10", strokeWidth: 2 }}
                  {...chartAnim}
                />
                <Area
                  yAxisId="pm"
                  type="monotone"
                  dataKey="avg_pm10"
                  stroke="#2dd4bf"
                  strokeWidth={1.8}
                  strokeDasharray="5 4"
                  fill="none"
                  dot={false}
                  activeDot={{ r: 4.5, fill: "#2dd4bf", stroke: "#0b0d10", strokeWidth: 2 }}
                  {...chartAnim}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </KineticChartFrame>
          <div className="an-legend" aria-label="Chart legend">
            <span>
              <svg width="20" height="8" aria-hidden="true">
                <line x1="0" y1="4" x2="20" y2="4" stroke="#f59e0b" strokeWidth="2.6" />
              </svg>
              Soiling (%)
            </span>
            <span>
              <svg width="20" height="8" aria-hidden="true">
                <line x1="0" y1="4" x2="20" y2="4" stroke="#2dd4bf" strokeWidth="2" strokeDasharray="4 3" />
              </svg>
              PM10 (&mu;g/m&sup3;)
            </span>
          </div>
        </>
      ) : (
        <p className="da-empty">Not enough daily history yet — sync telemetry to build the correlation view.</p>
      )}

      <p className="an-verdict">{verdict}</p>
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────
   2 · Fleet loss ranking — which site bleeds fastest?
   Uses fleet.sites: current_soiling_pct, daily_revenue_loss_inr,
   estimated_net_savings_inr, status_badge.
   ──────────────────────────────────────────────────────────────── */
const RANK_COLORS = ["#f27457", "#fb923c", "#f5b942", "#38bdf8", "#2dd4bf", "#34d399", "#a78bfa"];

function RankTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div className="tip da-tip">
      <b>{r.site_id}</b>
      <div className="flex justify-between gap-4">
        <span>Soiling loss</span>
        <strong>{fmt(r.current_soiling_pct, 2)}%</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Daily loss</span>
        <strong className="text-rose-300">{money(r.daily_revenue_loss_inr)}</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>14-day net gain</span>
        <strong className="text-emerald-300">{money(r.estimated_net_savings_inr)}</strong>
      </div>
      <div className="flex justify-between gap-4">
        <span>Condition</span>
        <strong>{r.status_badge || "—"}</strong>
      </div>
    </div>
  );
}

export function FleetRankingCard({ fleet, site, onSelectSite }) {
  const rows = useMemo(() => {
    const sites = Array.isArray(fleet?.sites) ? fleet.sites : [];
    return sites
      .map((s) => ({
        site_id: s.site_id,
        city: s.city || "",
        current_soiling_pct: Number(s.current_soiling_pct || 0),
        daily_revenue_loss_inr: Number(s.daily_revenue_loss_inr || 0),
        estimated_net_savings_inr: Number(s.estimated_net_savings_inr || 0),
        status_badge: s.status_badge || "",
      }))
      .sort((a, b) => b.current_soiling_pct - a.current_soiling_pct);
  }, [fleet]);

  const totalLoss = rows.reduce((s, r) => s + r.daily_revenue_loss_inr, 0);
  const worst = rows[0] || null;

  const handleSelect = (entry) => {
    const id = entry?.payload?.site_id || entry?.site_id;
    if (id && onSelectSite) onSelectSite(id);
  };

  return (
    <section className="da-card da-panel ov2-rise" style={{ animationDelay: "320ms" }}>
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <Activity className="w-5 h-5" />
            </span>
            Fleet loss ranking
          </h2>
          <p className="da-card-sub">
            Every connected site ranked by current soiling loss — click a bar to switch plants
          </p>
        </div>
        <span className="ov2-pill ov2-pill-hot">
          <i aria-hidden="true" />
          {rows.length} site{rows.length === 1 ? "" : "s"} · {money(totalLoss)}/day bleeding
        </span>
      </div>

      {rows.length ? (
        <>
          <KineticChartFrame className="h-[240px] w-full">
            <ResponsiveContainer>
              <ComposedChart data={rows} margin={{ top: 12, left: 0, right: 10, bottom: 4 }} onClick={handleSelect}>
                <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
                <XAxis
                  {...axisProps}
                  dataKey="site_id"
                  tickFormatter={(v) => (v.length > 14 ? `${v.slice(0, 13)}…` : v)}
                  interval={0}
                  tickMargin={8}
                  angle={-18}
                  textAnchor="end"
                  height={52}
                />
                <YAxis {...axisProps} width={46} tickFormatter={(v) => `${v}%`} domain={[0, "auto"]} />
                <Tooltip
                  isAnimationActive={false}
                  cursor={{ fill: "rgba(245, 185, 66, 0.06)" }}
                  content={<RankTooltip />}
                />
                <ReferenceLine y={10} stroke="#f27457" strokeDasharray="5 4" strokeWidth={1.2} />
                <Bar dataKey="current_soiling_pct" radius={[8, 8, 0, 0]} maxBarSize={44} cursor="pointer" {...chartAnim}>
                  {rows.map((r, i) => (
                    <Cell
                      key={r.site_id}
                      fill={RANK_COLORS[i % RANK_COLORS.length]}
                      fillOpacity={r.site_id === site ? 1 : 0.72}
                      stroke={r.site_id === site ? "#ffffff" : "transparent"}
                      strokeWidth={r.site_id === site ? 1.5 : 0}
                    />
                  ))}
                </Bar>
              </ComposedChart>
            </ResponsiveContainer>
          </KineticChartFrame>
          <p className="an-verdict">
            {worst
              ? `Worst bleeder: ${worst.site_id} at ${fmt(worst.current_soiling_pct, 2)}% soiling (${money(worst.daily_revenue_loss_inr)}/day). Dashed line marks the 10% action threshold.`
              : "No fleet sites connected yet."}
          </p>
        </>
      ) : (
        <p className="da-empty">No fleet sites to rank yet — connect a plant to see the fleet-wide loss order.</p>
      )}
    </section>
  );
}

/* ────────────────────────────────────────────────────────────────
   3 · Inverter drill-down — one unit, under the microscope.
   Uses status.inverters: measured_kw, expected_clean_kw,
   normalized_pr, deviation_from_median_pct, status.
   ──────────────────────────────────────────────────────────────── */
export function InverterDrilldown({ inverters, selectedId, onSelect }) {
  const list = Array.isArray(inverters) ? inverters : [];
  const sel = list.find((i) => i.inverter_id === selectedId) || list[0] || null;

  if (!sel) {
    return (
      <section className="da-card da-panel ov2-rise" style={{ animationDelay: "160ms" }}>
        <p className="da-empty">No inverter telemetry in this payload yet.</p>
      </section>
    );
  }

  const measured = Number(sel.measured_kw || 0);
  const expected = Number(sel.expected_clean_kw || 0);
  const pr = sel.normalized_pr != null ? Number(sel.normalized_pr) : expected > 0 ? measured / expected : null;
  const prPct = pr != null && Number.isFinite(pr) ? pr * 100 : null;
  const dev = Number(sel.deviation_from_median_pct || 0);
  const isOffline = sel.status === "OFFLINE";
  const isFlagged = sel.excluded_from_soiling || sel.status === "LIKELY_FAULT_OR_SHADING";
  const health = isOffline ? "Offline" : isFlagged ? "Likely fault / shading" : "Healthy";
  const healthCls = isOffline ? "ov2-pill-muted" : isFlagged ? "ov2-pill-hot" : "ov2-pill-calm";
  const prColor = prPct == null ? "#8b98a8" : prPct >= 85 ? "#2dd4bf" : prPct >= 65 ? "#f5b942" : "#f27457";
  const lostKw = Math.max(0, expected - measured);

  const rows = [
    { label: "Measured", value: measured, fill: "#2dd4bf" },
    { label: "Expected clean", value: expected, fill: "#f5b942" },
  ];
  const maxVal = Math.max(1, ...rows.map((r) => r.value));

  return (
    <section className="da-card da-panel ov2-rise" style={{ animationDelay: "160ms" }}>
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <Gauge className="w-5 h-5" />
            </span>
            Inverter drill-down
          </h2>
          <p className="da-card-sub">Pick a unit below — measured output vs clean-sky expectation</p>
        </div>
        <span className={`ov2-pill ${healthCls}`}>
          <i aria-hidden="true" />
          {health}
        </span>
      </div>

      <div className="an-inv-switch" role="group" aria-label="Select inverter">
        {list.map((inv) => (
          <button
            key={inv.inverter_id}
            type="button"
            className={`an-inv-chip ${inv.inverter_id === sel.inverter_id ? "is-active" : ""}${
              inv.status === "OFFLINE" ? " is-offline" : inv.excluded_from_soiling ? " is-hot" : ""
            }`}
            aria-pressed={inv.inverter_id === sel.inverter_id}
            onClick={() => onSelect?.(inv.inverter_id)}
          >
            {inv.inverter_id}
          </button>
        ))}
      </div>

      <div className="an-drill">
        <div className="an-drill-main">
          <div className="an-drill-id">
            {sel.inverter_id}
            <span className="an-drill-rated">{fmt(sel.rated_kw || 500, 0)} kW rated</span>
          </div>

          <div className="an-bars">
            {rows.map((r) => (
              <div key={r.label} className="an-bar-row">
                <span className="an-bar-label">{r.label}</span>
                <span className="an-bar-track" aria-hidden="true">
                  <span
                    className="an-bar-fill"
                    style={{ width: `${clamp01(r.value / maxVal) * 100}%`, background: r.fill }}
                  />
                </span>
                <span className="an-bar-val">
                  {fmt(r.value, 1)} <small>kW</small>
                </span>
              </div>
            ))}
          </div>

          <div className="an-drill-stats">
            <span>
              Lost to dust/fault <b>{fmt(lostKw, 1)} kW</b>
            </span>
            <span>
              vs fleet median <b>{dev >= 0 ? "+" : ""}{fmt(dev, 1)}%</b>
            </span>
          </div>
        </div>

        <div className="an-pr" style={{ "--an-pr-color": prColor }}>
          <svg viewBox="0 0 120 120" className="an-pr-svg" aria-hidden="true">
            <circle cx="60" cy="60" r="50" className="an-pr-track" />
            <circle
              cx="60"
              cy="60"
              r="50"
              className="an-pr-arc"
              pathLength="100"
              strokeDasharray="100"
              style={{ "--an-off": prPct == null || isOffline ? 100 : 100 - clamp01(prPct / 100) * 100 }}
            />
          </svg>
          <div className="an-pr-center">
            <span className="an-pr-val">{prPct == null || isOffline ? "—" : `${fmt(prPct, 1)}%`}</span>
            <span className="an-pr-label">normalized PR</span>
          </div>
        </div>
      </div>

      <p className="an-verdict">
        {isOffline
          ? `${sel.inverter_id} is producing nothing against ${fmt(expected, 1)} kW expected — check the breaker before blaming dust.`
          : isFlagged
            ? `${sel.inverter_id} trails the fleet by ${fmt(Math.abs(dev), 1)}% — more likely shading or a fault than soiling, and it's already excluded from the plant estimate.`
            : `${sel.inverter_id} tracks the fleet within ${fmt(Math.abs(dev), 1)}% — its deficit is dust, plain and simple.`}
      </p>
    </section>
  );
}
