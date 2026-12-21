import { useEffect, useState } from "react";
import { ArrowLeft, Printer, FileText, CheckCircle2, AlertTriangle } from "lucide-react";
import { day, fmt, money } from "./economics";

const MONTH_LABELS = {
  "2026-11": "November 2026",
  "2026-12": "December 2026",
  all: "All Ingested Data",
};

function formatPeriodLabel(m) {
  if (!m) return "Report";
  if (MONTH_LABELS[m]) return MONTH_LABELS[m];
  const parts = String(m).split("-");
  if (parts.length === 2) {
    const dt = new Date(`${m}-01T00:00:00`);
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    }
  }
  return String(m);
}

export function ReportView({
  site = "utility_3mw_plant_01",
  tariff = 6.5,
  cost = 15000,
  demo = false,
  status,
  history,
  plan,
  request,
  onBack,
}) {
  const [month, setMonth] = useState("2026-12");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (demo || !site || typeof request !== "function") return;
    let cancelled = false;
    Promise.resolve()
      .then(() => {
        if (!cancelled) {
          setLoading(true);
          setError("");
        }
        return request(
          `/api/plants/${encodeURIComponent(site)}/report?month=${encodeURIComponent(month)}&tariff_inr_per_kwh=${encodeURIComponent(Number(tariff || 6.5))}`,
        );
      })
      .then((res) => {
        if (!cancelled) setReport(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || "Unable to generate monthly report.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [demo, site, month, tariff, request]);

  const demoFallback = (() => {
    if (!demo) return null;
    const daily = history?.daily || [];
    const totalKwh = daily.length * 10500;
    return {
      site_id: site,
      site_name: "MS Mehriya Green Energy Private Limited — 3 MW Jodhpur",
      city: status?.city || "jodhpur",
      month,
      available_months: ["2026-12", "2026-11", "all"],
      ac_capacity_kw: 2520,
      dc_capacity_kwp: 3000,
      clean_baseline_pr: 0.86,
      tariff_inr_per_kwh: Number(tariff || 6.5),
      wash_cost_inr: Number(cost || 15000),
      generated_at: status?.timestamp || "2026-12-21T17:45:00",
      executive_kpis: {
        total_actual_kwh: totalKwh,
        total_actual_mwh: totalKwh / 1000,
        specific_yield_kwh_per_kwp: totalKwh / 2520,
        daily_avg_specific_yield: 4.17,
        peak_kw: 1920,
        days_covered: daily.length || 14,
        complete_days: daily.length || 14,
        estimated_revenue_inr: totalKwh * Number(tariff || 6.5),
      },
      loss_attribution: {
        soiling_loss_kwh: (plan?.uncleanedLoss || 0) / Math.max(1, tariff),
        soiling_loss_inr: plan?.uncleanedLoss || 0,
        weather_haze_loss_kwh: 4200,
        weather_haze_loss_inr: 4200 * Number(tariff || 6.5),
        meter_gap_kwh: 0,
        weather_breakdown: { Clear: daily.length },
      },
      wash_summary: {
        days_since_last_wash: status?.days_since_wash ?? 2,
        current_soiling_pct: status?.current_soiling_pct ?? 1.0,
        recommended_date: plan?.date || null,
        recommendation_label: plan?.action || "Hold / Monitor",
        wash_cost_inr: Number(cost || 15000),
        projected_14d_bleed_inr: plan?.uncleanedLoss || 0,
        estimated_net_savings_inr: plan?.savings || 0,
        cleaning_events: history?.cleaning_events || [],
      },
      grid_and_meters: {
        total_days: 0,
        flagged_days: 0,
        max_drift_pct: 0,
        total_main_kwh: 0,
        total_check_kwh: 0,
        frequency_excursions: 0,
        low_pf_events: 0,
        voltage_events: 0,
        data_gaps: 0,
      },
      daily_log: [],
      data_notes: [
        "Demo preview report populated from simulated telemetry.",
        `Active PPA tariff: ₹${fmt(tariff, 2)}/kWh | Wash cost: ${money(cost)}.`,
      ],
    };
  })();

  const rpt = report || demoFallback;
  const kpis = rpt?.executive_kpis || {};
  const attr = rpt?.loss_attribution || {};
  const wash = rpt?.wash_summary || {};
  const grid = rpt?.grid_and_meters || {};
  const availMonths = rpt?.available_months?.length ? rpt.available_months : ["2026-12", "2026-11", "all"];

  return (
    <div className="space-y-4">
      <div className="print:hidden no-print max-w-[940px] mx-auto flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#141619]/90 border border-white/15 px-4 py-3 text-slate-100 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="ov2-btn-ghost da-btn-sm inline-flex items-center gap-1.5"
            onClick={onBack}
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Dashboard
          </button>
          <span className="text-xs text-slate-400 hidden sm:inline">
            Printable A4 Owner Performance &amp; Soiling Statement
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300">
            <span>Period</span>
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="rounded-lg bg-[#0b0d12] border border-white/20 px-2.5 py-1.5 text-xs text-white"
              aria-label="Report period month"
            >
              {availMonths.map((m) => (
                <option key={m} value={m}>
                  {formatPeriodLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="ov2-btn-primary da-btn-sm inline-flex items-center gap-1.5"
            onClick={() => window.print()}
          >
            <Printer className="w-4 h-4" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {error && (
        <div className="print:hidden max-w-[940px] mx-auto rounded-xl bg-rose-950/70 border border-rose-500/40 px-4 py-3 text-sm text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !rpt ? (
        <div className="max-w-[940px] mx-auto rounded-2xl bg-white p-10 text-center text-slate-600 text-sm">
          Generating owner monthly report for {formatPeriodLabel(month)}…
        </div>
      ) : rpt ? (
        <article className="solglint-print-sheet max-w-[940px] mx-auto rounded-2xl bg-white text-slate-900 shadow-2xl p-7 sm:p-10 print:shadow-none print:rounded-none print:p-0 print:max-w-none space-y-6">
          {/* Editorial Report Header */}
          <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
            <div>
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-amber-700">
                <FileText className="w-3.5 h-3.5" />
                SOLGLINT · OWNER MONTHLY PERFORMANCE REPORT
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
                {rpt.site_name || "MS Mehriya Green Energy Private Limited"}
              </h1>
              <p className="text-xs text-slate-600 mt-1 tabular-nums">
                Site ID: <strong>{rpt.site_id}</strong> &middot; Rated Capacity:{" "}
                <strong>{fmt(rpt.ac_capacity_kw, 0)} kW AC</strong> ({fmt(rpt.dc_capacity_kwp || 3000, 0)} kWp DC)
                &middot; Effective Clean PR: <strong>{fmt((rpt.clean_baseline_pr || 0.86) * 100, 1)}%</strong>
              </p>
            </div>

            <div className="text-left sm:text-right text-xs text-slate-600 space-y-0.5 tabular-nums">
              <div className="inline-block rounded-md bg-slate-900 text-white px-2.5 py-1 font-semibold text-xs">
                {formatPeriodLabel(rpt.month)}
              </div>
              <div>Generated: {String(rpt.generated_at || "").replace("T", " ")} IST</div>
              <div>Operator Support: +91 7878137821</div>
            </div>
          </header>

          {/* 1. Executive KPIs */}
          <section>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              1. Executive Generation &amp; Revenue Summary
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Total Exported</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {fmt(kpis.total_actual_mwh, 2)} MWh
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{fmt(kpis.total_actual_kwh, 0)} kWh</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Daily Spec. Yield</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {fmt(kpis.daily_avg_specific_yield, 2)}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  kWh/kW/d ({fmt(kpis.specific_yield_kwh_per_kwp, 1)} period)
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Peak AC Output</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {fmt(kpis.peak_kw, 0)} kW
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {fmt(((kpis.peak_kw || 0) / Math.max(1, rpt.ac_capacity_kw || 2520)) * 100, 1)}% of AC cap
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="text-[11px] font-medium text-slate-500">Days Covered</div>
                <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                  {kpis.days_covered ?? 0} days
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {kpis.complete_days ?? 0} full / {(kpis.days_covered ?? 0) - (kpis.complete_days ?? 0)} partial
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
                <div className="text-[11px] font-medium text-emerald-800">Gross Revenue</div>
                <div className="text-lg font-bold text-emerald-950 tabular-nums mt-0.5">
                  {money(kpis.estimated_revenue_inr || 0)}
                </div>
                <div className="text-[11px] text-emerald-700 tabular-nums">
                  At ₹{fmt(rpt.tariff_inr_per_kwh, 2)}/kWh
                </div>
              </div>
            </div>
          </section>

          {/* 2. Energy Loss Attribution & Sky Classification */}
          <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Energy Loss Attribution
              </h2>
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-600">Dust &amp; Module Soiling Loss</span>
                  <strong className="text-amber-800 tabular-nums">
                    {fmt(attr.soiling_loss_kwh || 0, 0)} kWh ({money(attr.soiling_loss_inr || 0)})
                  </strong>
                </div>
                <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-slate-600">Cloud, Overcast &amp; Morning Haze</span>
                  <strong className="text-slate-900 tabular-nums">
                    {fmt(attr.weather_haze_loss_kwh || 0, 0)} kWh ({money(attr.weather_haze_loss_inr || 0)})
                  </strong>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">Unlogged Meter / Register Jumps</span>
                  <strong className="text-rose-700 tabular-nums">
                    {fmt(attr.meter_gap_kwh || 0, 0)} kWh
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {Object.entries(attr.weather_breakdown || {}).map(([tag, cnt]) => (
                  <span
                    key={tag}
                    className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums"
                  >
                    {tag}: {cnt}d
                  </span>
                ))}
              </div>
            </div>

            {/* 3. Wash Log & Next Optimal Wash ROI */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                3. Wash Audit &amp; Next Wash ROI
              </h2>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
                  <span className="text-slate-500">Current Soiling</span>
                  <div className="text-base font-bold text-slate-900 tabular-nums">
                    {fmt(wash.current_soiling_pct || 0, 2)}% ({wash.days_since_last_wash ?? 0}d post-wash)
                  </div>
                </div>
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5">
                  <span className="text-amber-800">Next Wash Action</span>
                  <div className="text-base font-bold text-amber-950 tabular-nums">
                    {wash.recommended_date ? day(wash.recommended_date, true) : "Hold / Monitor"}
                  </div>
                </div>
              </div>
              <p className="text-xs text-slate-600 tabular-nums">
                Saved Wash Cost: <strong>{money(wash.wash_cost_inr || 15000)}</strong> &middot; 14d Unwashed
                Bleed: <strong>{money(wash.projected_14d_bleed_inr || 0)}</strong> &middot; Net 14d Gain:{" "}
                <strong className="text-emerald-700">{money(wash.estimated_net_savings_inr || 0)}</strong>
              </p>
              <div className="text-xs space-y-1">
                {(wash.cleaning_events || []).slice(0, 4).map((ev) => (
                  <div key={ev.id || ev.cleaned_at} className="flex items-center justify-between text-slate-700">
                    <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {String(ev.cleaned_at || "").slice(0, 10)}
                    </span>
                    <span className="text-slate-500 truncate max-w-[240px]">{ev.notes}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* 4. Grid Health & Main vs Check Reconciliation */}
          <section className="rounded-xl border border-slate-200 p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              4. Grid Health &amp; Main-vs-Check ABT Meter Reconciliation
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div>
                <div className="text-slate-500">Main vs Check Drift</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  Max {fmt(grid.max_drift_pct || 0, 2)}% ({grid.flagged_days ?? 0}d &gt; 0.5%)
                </div>
                <div className="text-[11px] text-slate-500">
                  {fmt((grid.total_main_kwh || 0) / 1000, 2)} vs {fmt((grid.total_check_kwh || 0) / 1000, 2)} MWh
                </div>
              </div>
              <div>
                <div className="text-slate-500">Frequency Excursions</div>
                <div className="font-bold text-slate-900 mt-0.5">{grid.frequency_excursions ?? 0} events</div>
                <div className="text-[11px] text-slate-500">Band 49.5–50.5 Hz</div>
              </div>
              <div>
                <div className="text-slate-500">Daytime PF &lt; 0.90 &amp; Voltage</div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {grid.low_pf_events ?? 0} PF · {grid.voltage_events ?? 0} V events
                </div>
                <div className="text-[11px] text-slate-500">Min V: {grid.v_min_v ? `${fmt(grid.v_min_v, 0)} V` : "Nominal"}</div>
              </div>
              <div>
                <div className="text-slate-500">Logger / Data Gaps</div>
                <div className="font-bold text-slate-900 mt-0.5">{grid.data_gaps ?? 0} gap intervals</div>
                <div className="text-[11px] text-slate-500">Unlogged register gaps surfaced</div>
              </div>
            </div>
          </section>

          {/* 5. Daily Appendix Table */}
          {Array.isArray(rpt.daily_log) && rpt.daily_log.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                5. Daily Telemetry &amp; Classification Summary ({rpt.daily_log.length} days)
              </h2>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-100 text-slate-600 border-b border-slate-200">
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Sky Tag</th>
                      <th className="py-2 px-3 text-right">Export (kWh)</th>
                      <th className="py-2 px-3 text-right">kWh/kW</th>
                      <th className="py-2 px-3 text-right">Peak (kW)</th>
                      <th className="py-2 px-3 text-right">Soiling (%)</th>
                      <th className="py-2 px-3 text-right">Gap (kWh)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rpt.daily_log.map((d) => (
                      <tr key={d.date} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-1.5 px-3 font-medium text-slate-900">{d.date}</td>
                        <td className="py-1.5 px-3 text-slate-700">{d.weather_tag}</td>
                        <td className="py-1.5 px-3 text-right font-semibold">{fmt(d.actual_kwh, 1)}</td>
                        <td className="py-1.5 px-3 text-right">{fmt(d.specific_yield, 2)}</td>
                        <td className="py-1.5 px-3 text-right">{fmt(d.peak_kw, 0)}</td>
                        <td className="py-1.5 px-3 text-right">{fmt(d.soiling_pct, 2)}%</td>
                        <td className="py-1.5 px-3 text-right text-rose-700">
                          {d.reg_gap_kwh > 0 ? `+${fmt(d.reg_gap_kwh, 0)}` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Methodology Footnote */}
          <footer className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-[11px] text-slate-600 space-y-1">
            <div className="font-bold uppercase tracking-wider text-slate-700">
              Modeling Assumptions &amp; Telemetry Provenance
            </div>
            {(rpt.data_notes || []).map((note, idx) => (
              <p key={idx}>{note}</p>
            ))}
          </footer>
        </article>
      ) : null}
    </div>
  );
}
