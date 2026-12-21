import { useEffect, useRef, useState } from "react";
import {
  Calculator,
  CalendarClock,
  Download,
  MessageCircle,
  Copy,
  Layers,
  History,
  X,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  PhoneCall,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
  FileSpreadsheet,
  FileText,
  Database,
  Activity,
  Gauge,
  ShieldAlert,
  ChevronDown,
} from "lucide-react";
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Cell,
  ReferenceLine,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { fmt, money, day, auditRows, exportAudit, profiles } from "./economics";
import { ScrollRevealCard } from "./ScrollReveal";
import { useInViewOnce } from "./useInViewOnce";
import { InverterDrilldown } from "./Analytics";

const INVERTER_OFFSETS = [
  { id: "INV-01", delta: -0.3 },
  { id: "INV-02", delta: 0.1 },
  { id: "INV-03", delta: -0.1 },
  { id: "INV-04", delta: 0.3 },
  { id: "INV-05", delta: 0.0 },
  { id: "INV-06", delta: 0.2 },
];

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

export function ForecastRoiCard({
  plan,
  cost,
  tariff,
  valid,
  profile,
  site,
  demo,
  refresh,
  busy,
  request,
  status,
  rec,
}) {
  const alertDialog = useRef(null);
  const [roiRef, roiInView] = useInViewOnce({ threshold: 0.4 });
  const [message, setMessage] = useState({});
  const [pending, setPending] = useState(false);
  const [copy, setCopy] = useState("Copy message");

  const netProfit = plan?.date
    ? Number(plan?.savings || 0)
    : Number(rec?.projected_14d_uncleaned_loss_inr || 0) - Number(cost || 0);
  const netAnimated = useCountUp(netProfit, 1250);
  const netDisplay = netProfit >= 0 ? Math.max(0, netAnimated) : -Math.abs(netAnimated);
  const recoverable = plan?.date
    ? Number(cost || 0) + netProfit
    : Number(rec?.projected_14d_uncleaned_loss_inr || 0);

  const totalBar = Math.max(1, Number(cost || 0) + Math.max(0, recoverable));
  const costRatioPct = Math.min(82, Math.max(14, Math.round((Number(cost || 0) / totalBar) * 100)));

  let roiSummary = "Holding wash — projected 14-day dust loss stays below the wash cost.";
  if (plan?.date && netProfit > 0) {
    const refStr = status?.last_updated?.slice(0, 10) || plan.rows?.[0]?.date || plan.date;
    const daysAway = Math.max(
      0,
      Math.round((new Date(plan.date + "T00:00:00") - new Date(refStr + "T00:00:00")) / 86400000),
    );
    roiSummary = `Highly recommended — net gain unlocked after ${
      daysAway === 0 ? "today" : `${daysAway} day${daysAway === 1 ? "" : "s"}`
    }.`;
  }

  async function sendAlert() {
    const preview = `${demo ? "Demo · " : ""}Solglint · ${site}\nSoiling loss: ${status.current_soiling_pct}%\n${plan.date ? "Wash on " + day(plan.date, true) : "Hold wash"} · Net Profit: ${money(netProfit)}\nWash cost ${money(cost)} · Tariff ${money(tariff, 2)}/kWh`;
    if (demo) {
      setMessage({
        title: "WhatsApp preview",
        text: "Demo only. No message sent.",
        preview,
      });
      alertDialog.current?.showModal();
      return;
    }
    setPending(true);
    try {
      const result = await request("/alerts/send", {
        site_id: site,
        channel: "whatsapp",
        cleaning_cost_inr: cost,
        tariff_inr_per_kwh: tariff,
        system_scale: profile.scale,
      });
      setMessage({
        title: result.status === "sent" ? "WhatsApp alert sent" : "WhatsApp preview",
        text:
          result.status === "sent"
            ? "Accepted by the messaging provider."
            : "Delivery not configured. Copy the message to send manually.",
        preview: result.message_preview || preview,
      });
      alertDialog.current?.showModal();
      void refresh();
    } catch {
      setMessage({
        title: "Alert not confirmed",
        text: "Verify delivery before sending manually.",
        preview,
      });
      alertDialog.current?.showModal();
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="da-card da-panel ov2-rise" style={{ animationDelay: "180ms" }}>
      <div className="da-card-head">
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <Calculator className="w-5 h-5" />
            </span>
            Wash ROI calculator
          </h2>
          <p className="da-card-sub">14-day wash cost vs. recovered generation revenue</p>
        </div>
        <div className="da-roi-net">
          <span className="da-roi-net-label">Net profit</span>
          <span className={"da-roi-net-val " + (netProfit >= 0 ? "is-pos" : "is-neg")}>
            {netProfit >= 0 ? "+" : ""}
            {money(netDisplay)}
          </span>
        </div>
      </div>

      <div ref={roiRef} className={`da-roi-barwrap ${roiInView ? "is-in" : ""}`}>
        <div className="da-roi-amounts">
          <span>
            Wash cost <b className="da-amber">{money(cost)}</b>
          </span>
          <span>
            Recovered revenue <b className="da-green">{money(recoverable)}</b>
          </span>
        </div>
        <div className="da-roi-bar" aria-hidden="true">
          <div className="da-roi-cost" style={{ width: `${costRatioPct}%` }} />
          <div className="da-roi-benefit" />
        </div>
        <div className="da-roi-scale" aria-hidden="true">
          <span>Cost</span>
          <span>Recovered</span>
        </div>
      </div>

      <div className="da-roi-foot">
        <div className={"da-verdict " + (netProfit > 0 ? "is-go" : "is-hold")}>
          <CheckCircle2 className="w-4 h-4" />
          <span>{roiSummary}</span>
        </div>
        <button
          type="button"
          className="da-btn-wa"
          disabled={busy || pending || !valid}
          onClick={sendAlert}
        >
          <MessageCircle className="w-4 h-4" />
          Send WhatsApp alert
        </button>
      </div>

      <dialog
        ref={alertDialog}
        aria-labelledby="alert-dialog-title"
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <div className="flex justify-between gap-3">
          <h2 id="alert-dialog-title" className="da-dialog-title">{message.title}</h2>
          <button
            type="button"
            disabled={pending}
            aria-label="Close"
            onClick={() => alertDialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <p className="text-sm">{message.text}</p>
        {message.preview && (
          <>
            <pre className="da-pre">{message.preview}</pre>
            <button
              type="button"
              className="ov2-btn-ghost da-btn-sm"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(message.preview);
                  setCopy("Copied");
                } catch {
                  setCopy("Select the message and copy manually");
                }
              }}
            >
              <Copy />
              {copy}
            </button>
          </>
        )}
      </dialog>
    </section>
  );
}

export function InvertersWashLogTab({
  history,
  site,
  demo,
  status,
  manualLogs,
  onDeleteWash,
  request,
  refresh,
}) {
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [selectedInv, setSelectedInv] = useState(null);
  const [showSimInverters, setShowSimInverters] = useState(false);
  const [diag, setDiag] = useState(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [pqTab, setPqTab] = useState("gaps");
  const [candBusyDate, setCandBusyDate] = useState(null);
  const [candNotice, setCandNotice] = useState("");
  const [invGridRef, invGridInView] = useInViewOnce({ threshold: 0.18 });
  const [manualRef, manualInView] = useInViewOnce({ threshold: 0.2 });
  const [auditRef, auditInView] = useInViewOnce({ threshold: 0.15 });

  async function reloadDiagnostics() {
    if (demo || !site || typeof request !== "function") return;
    setDiagBusy(true);
    try {
      const res = await request(`/api/plants/${encodeURIComponent(site)}/diagnostics`);
      setDiag(res);
    } catch {
      // Keep prior diagnostics if transient error
    } finally {
      setDiagBusy(false);
    }
  }

  useEffect(() => {
    if (demo || !site || typeof request !== "function") return;
    let cancelled = false;
    request(`/api/plants/${encodeURIComponent(site)}/diagnostics`)
      .then((res) => {
        if (!cancelled) setDiag(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, site, status?.timestamp]);

  async function handleCandidateAction(candidateDate, action) {
    if (demo || !request || candBusyDate) return;
    setCandBusyDate(candidateDate);
    setCandNotice("");
    try {
      const res = await request(
        `/api/plants/${encodeURIComponent(site)}/wash-candidates/${encodeURIComponent(candidateDate)}/action`,
        { action },
        "POST",
      );
      setCandNotice(
        res.status === "CONFIRMED"
          ? `Confirmed ${candidateDate} wash event and updated cleaning log.`
          : `Dismissed wash candidate for ${candidateDate}.`,
      );
      await reloadDiagnostics();
      await refresh?.();
    } catch (err) {
      setCandNotice(err?.message || `Unable to ${action} wash candidate.`);
    } finally {
      setCandBusyDate(null);
    }
  }

  const reconSummary = diag?.meter_reconciliation?.summary || {};
  const reconRows = diag?.meter_reconciliation?.rows || [];
  const pqSummary = diag?.grid_pq_summary || {};
  const pqEvents = diag?.grid_pq_events || [];
  const dataGaps = diag?.data_gaps || [];
  const incompleteDays = diag?.incomplete_days || [];
  const washCandidates = diag?.wash_candidates || [];
  const pendingCandidates = washCandidates.filter((c) => c.status === "PENDING");
  const rows = history ? auditRows(history) : [];
  const fleetAvg = Number(status?.current_soiling_pct || 0);
  const apiInverters = Array.isArray(status?.inverters) && status.inverters.length > 0
    ? status.inverters
    : null;
  const inverters = apiInverters
    ? apiInverters.map((inv) => ({
        id: inv.inverter_id,
        pct: Number(inv.soiling_pct ?? 0),
        devPct: Number(inv.deviation_from_median_pct ?? 0),
        status: inv.status || "NORMAL",
        excluded: Boolean(inv.excluded_from_soiling),
        measuredKw: Number(inv.measured_kw ?? 0),
        expectedKw: Number(inv.expected_clean_kw ?? 0),
        normalizedPr: inv.normalized_pr != null ? Number(inv.normalized_pr) : null,
        ratedKw: Number(inv.rated_kw ?? 500),
      }))
    : INVERTER_OFFSETS.map((inv) => {
        const val = Math.max(0, Number((fleetAvg + inv.delta).toFixed(2)));
        const pr = 1 - val / 100;
        const expected = 500 * 0.68;
        return {
          id: inv.id,
          pct: val,
          devPct: Number((-inv.delta).toFixed(2)),
          status: "NORMAL",
          excluded: false,
          measuredKw: Number((expected * pr).toFixed(2)),
          expectedKw: expected,
          normalizedPr: Number(pr.toFixed(4)),
          ratedKw: 500,
        };
      });
  const outlierCount = Number(status?.outlier_count || inverters.filter((i) => i.excluded).length);
  const maxBar = Math.max(8, fleetAvg * 1.4, ...inverters.map((i) => i.pct));

  return (
    <div className="da-stack">
      <header className="da-head ov2-rise">
        <div className="da-head-eyebrow">
          <span className="ov2-live">
            <i aria-hidden="true" /> Meter &amp; grid telemetry
          </span>
          <span className="da-head-eyebrowtext">ABT Main &amp; Check · PQ · Wash audit</span>
        </div>
        <h1 className="da-head-title">
          Grid, meter &amp; <span className="da-grad">wash audit log</span>
        </h1>
        <p className="da-head-sub">
          Main vs. Check meter reconciliation, 5-minute grid power quality &amp; gap log, auto wash-candidate detector, and confirmed cleaning resets.
        </p>
        <div className="da-head-chips">
          <span className="da-chip">
            <Activity className="w-3.5 h-3.5" />
            Main vs Check <b>{reconSummary.total_days ?? 0}d audited</b>
          </span>
          <span className="da-chip">
            Pending wash candidates <b>{pendingCandidates.length}</b>
          </span>
          <span className="da-chip">
            Grid PQ &amp; gaps <b>{(pqSummary.total_events ?? 0) + (pqSummary.data_gaps ?? 0)}</b>
          </span>
        </div>
      </header>

      {!demo && (
        <ScrollRevealCard delay={0}>
          <section className="da-card da-panel">
            <div className="da-card-head">
              <div>
                <h2 className="da-card-title">
                  <span className="da-iconbox">
                    <CheckCircle2 className="w-5 h-5" />
                  </span>
                  Auto wash-candidate detector
                </h2>
                <p className="da-card-sub">
                  Dry day-over-day &gt;5% PR step jumps automatically surfaced for operator review
                </p>
              </div>
              <span className={pendingCandidates.length > 0 ? "ov2-pill ov2-pill-amber" : "ov2-pill ov2-pill-calm"}>
                <i aria-hidden="true" />
                {pendingCandidates.length > 0
                  ? `${pendingCandidates.length} pending review`
                  : "All candidates reviewed"}
              </span>
            </div>

            {candNotice && (
              <p className="da-note is-ok mb-3" role="status">
                {candNotice}
              </p>
            )}

            {washCandidates.length === 0 ? (
              <p className="da-empty">
                {diagBusy ? "Scanning plant telemetry for dry PR step-ups…" : "No unreviewed >5% dry step jumps detected."}
              </p>
            ) : (
              <div className="space-y-2.5">
                {washCandidates.map((c) => {
                  const busyRow = candBusyDate === c.candidate_date;
                  return (
                    <div
                      key={c.candidate_date}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.03] border border-white/10 px-4 py-3 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <strong className="text-sm text-white tabular-nums">{day(c.candidate_date, true)}</strong>
                          <span className="rounded-full bg-[#4DB6AC]/15 border border-[#4DB6AC]/35 px-2 py-0.5 text-[11px] font-semibold text-[#80CBC4] tabular-nums">
                            +{fmt(c.jump_pct, 1)}% PR jump
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                              c.status === "CONFIRMED"
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/35"
                                : c.status === "DISMISSED"
                                  ? "bg-slate-700/40 text-slate-400 border border-white/10"
                                  : "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                            }`}
                          >
                            {c.status}
                          </span>
                        </div>
                        <p className="text-slate-400 tabular-nums">
                          Compared against {c.prev_date || "prior day"} · Rain {fmt(c.rain_mm, 1)} mm
                        </p>
                      </div>

                      {c.status === "PENDING" && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="ov2-btn-primary da-btn-sm"
                            disabled={Boolean(candBusyDate)}
                            onClick={() => handleCandidateAction(c.candidate_date, "confirm")}
                          >
                            {busyRow ? "Saving…" : "Confirm as Wash"}
                          </button>
                          <button
                            type="button"
                            className="ov2-btn-ghost da-btn-sm"
                            disabled={Boolean(candBusyDate)}
                            onClick={() => handleCandidateAction(c.candidate_date, "dismiss")}
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </ScrollRevealCard>
      )}

      {!demo && (
        <ScrollRevealCard delay={40}>
          <section className="da-card da-panel">
            <div className="da-card-head">
              <div>
                <h2 className="da-card-title">
                  <span className="da-iconbox">
                    <Gauge className="w-5 h-5" />
                  </span>
                  Main vs. Check meter reconciliation
                </h2>
                <p className="da-card-sub">
                  Daily ABT_Main Meter vs ABT_Check Meter export agreement (flags drift &gt; 0.5%)
                </p>
              </div>
              <span className={(reconSummary.flagged_days || 0) > 0 ? "ov2-pill ov2-pill-hot" : "ov2-pill ov2-pill-calm"}>
                <i aria-hidden="true" />
                {(reconSummary.flagged_days || 0) > 0
                  ? `${reconSummary.flagged_days} days > 0.5% drift`
                  : `Within 0.5% · max ${fmt(reconSummary.max_drift_pct || 0, 2)}%`}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-xs">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Main Meter Total</span>
                <div className="text-base font-semibold text-white tabular-nums mt-0.5">
                  {fmt((reconSummary.total_main_kwh || 0) / 1000, 2)} MWh
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Check Meter Total</span>
                <div className="text-base font-semibold text-white tabular-nums mt-0.5">
                  {fmt((reconSummary.total_check_kwh || 0) / 1000, 2)} MWh
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Cumulative Drift</span>
                <div className="text-base font-semibold text-[#80CBC4] tabular-nums mt-0.5">
                  {fmt(reconSummary.total_drift_kwh || 0, 1)} kWh
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Max Daily Drift</span>
                <div className="text-base font-semibold text-[#F5B942] tabular-nums mt-0.5">
                  {fmt(reconSummary.max_drift_pct || 0, 2)}%
                </div>
              </div>
            </div>

            {reconRows.length > 0 ? (
              <div className="h-[220px] w-full">
                <ResponsiveContainer>
                  <ComposedChart data={reconRows} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke="#1e293b" strokeDasharray="3 4" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={(d) => day(d)}
                      stroke="#64748b"
                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                      minTickGap={22}
                    />
                    <YAxis
                      stroke="#64748b"
                      tick={{ fill: "#94a3b8", fontSize: 11 }}
                      tickFormatter={(v) => `${v}%`}
                      domain={[-0.75, 0.75]}
                      width={48}
                    />
                    <Tooltip
                      isAnimationActive={false}
                      content={({ active, payload }) => {
                        if (!active || !payload?.length) return null;
                        const r = payload[0].payload;
                        return (
                          <div className="tip da-tip">
                            <b>{day(r.date, true)}</b>
                            <div className="flex justify-between gap-4">
                              <span>ABT Main</span>
                              <strong>{fmt(r.main_export_kwh, 1)} kWh</strong>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span>ABT Check</span>
                              <strong>{fmt(r.check_export_kwh, 1)} kWh</strong>
                            </div>
                            <div className="flex justify-between gap-4">
                              <span>Drift</span>
                              <strong className={r.flagged ? "text-rose-400" : "text-[#80CBC4]"}>
                                {fmt(r.drift_kwh, 1)} kWh ({r.drift_pct >= 0 ? "+" : ""}
                                {fmt(r.drift_pct, 2)}%)
                              </strong>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <ReferenceLine y={0.5} stroke="#F27457" strokeDasharray="4 4" strokeWidth={1.2} />
                    <ReferenceLine y={-0.5} stroke="#F27457" strokeDasharray="4 4" strokeWidth={1.2} />
                    <ReferenceLine y={0} stroke="#475569" strokeWidth={1} />
                    <Bar dataKey="drift_pct" radius={[4, 4, 0, 0]} maxBarSize={14}>
                      {reconRows.map((entry) => (
                        <Cell
                          key={entry.date}
                          fill={entry.flagged ? "#F27457" : "#4DB6AC"}
                          fillOpacity={0.85}
                        />
                      ))}
                    </Bar>
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="da-empty">Upload Solar LogIQ workbooks with an ABT_Check Meter sheet to compare meter drift.</p>
            )}
          </section>
        </ScrollRevealCard>
      )}

      {!demo && (
        <ScrollRevealCard delay={60}>
          <section className="da-card da-panel">
            <div className="da-card-head">
              <div>
                <h2 className="da-card-title">
                  <span className="da-iconbox">
                    <ShieldAlert className="w-5 h-5" />
                  </span>
                  Grid power quality &amp; downtime gaps
                </h2>
                <p className="da-card-sub">
                  5-minute frequency excursions, voltage sags, daytime PF drops, and logger downtime intervals
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={pqTab === "gaps" ? "ov2-btn-primary da-btn-sm" : "ov2-btn-ghost da-btn-sm"}
                  onClick={() => setPqTab("gaps")}
                >
                  Data Gaps ({dataGaps.length})
                </button>
                <button
                  type="button"
                  className={pqTab === "pq" ? "ov2-btn-primary da-btn-sm" : "ov2-btn-ghost da-btn-sm"}
                  onClick={() => setPqTab("pq")}
                >
                  Grid PQ ({pqEvents.length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-xs">
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Freq (&lt;49.5 / &gt;50.5 Hz)</span>
                <div className="text-base font-semibold text-white tabular-nums mt-0.5">
                  {pqSummary.frequency_excursions ?? 0} events
                  {pqSummary.freq_min_hz != null && (
                    <span className="text-[11px] font-normal text-slate-400 ml-1">
                      ({pqSummary.freq_min_hz}–{pqSummary.freq_max_hz} Hz)
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Daytime PF &lt; 0.90</span>
                <div className="text-base font-semibold text-white tabular-nums mt-0.5">
                  {pqSummary.low_pf_events ?? 0} intervals
                  {pqSummary.pf_min != null && (
                    <span className="text-[11px] font-normal text-slate-400 ml-1">
                      (min {pqSummary.pf_min})
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Voltage Sag / Imbalance</span>
                <div className="text-base font-semibold text-white tabular-nums mt-0.5">
                  {pqSummary.voltage_events ?? 0} events
                  {pqSummary.v_min_v != null && (
                    <span className="text-[11px] font-normal text-slate-400 ml-1">
                      (min {fmt(pqSummary.v_min_v, 0)} V)
                    </span>
                  )}
                </div>
              </div>
              <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3">
                <span className="text-slate-400">Logger / Register Gaps</span>
                <div className="text-base font-semibold text-[#F27457] tabular-nums mt-0.5">
                  {pqSummary.data_gaps ?? 0} gaps ({incompleteDays.length}d flagged)
                </div>
              </div>
            </div>

            {pqTab === "gaps" && incompleteDays.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-2 text-[11px] text-slate-300">
                <span className="text-slate-400 font-medium">Flagged partial / gap days:</span>
                {incompleteDays.map((d) => (
                  <span
                    key={d.date}
                    className="rounded-md bg-white/[0.05] border border-white/10 px-2 py-0.5 tabular-nums"
                  >
                    {d.date} · {d.day_samples}/{d.expected_samples} samples
                    {d.reg_gap_kwh > 0 ? ` · +${fmt(d.reg_gap_kwh, 0)} kWh reg gap` : ""}
                  </span>
                ))}
              </div>
            )}

            <div className="da-tablewrap max-h-72 overflow-y-auto">
              <table className="da-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Category</th>
                    <th>Severity</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {(pqTab === "gaps" ? dataGaps : pqEvents).slice(0, 60).map((ev) => (
                    <tr key={ev.id}>
                      <td className="da-num whitespace-nowrap">{String(ev.timestamp).replace("T", " ")}</td>
                      <td className="text-xs font-medium text-slate-200">{ev.category}</td>
                      <td>
                        <span
                          className={
                            ev.severity === "HIGH" ? "ov2-pill ov2-pill-hot" : "ov2-pill ov2-pill-amber"
                          }
                        >
                          <i aria-hidden="true" />
                          {ev.severity}
                        </span>
                      </td>
                      <td className="text-xs text-slate-300">{ev.detail}</td>
                    </tr>
                  ))}
                  {(pqTab === "gaps" ? dataGaps : pqEvents).length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center text-slate-400 py-4">
                        No events recorded in this category.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </ScrollRevealCard>
      )}

      {!apiInverters ? (
        <ScrollRevealCard delay={100}>
          <section className="da-card da-panel">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="da-card-title">
                  <span className="da-iconbox">
                    <Cpu className="w-5 h-5" />
                  </span>
                  String &amp; inverter-level drift
                </h2>
                <p className="da-card-sub">
                  No inverter telemetry feed connected — ready for future feed (using plant ABT meter exports today)
                </p>
              </div>
              <button
                type="button"
                className="ov2-btn-ghost da-btn-sm inline-flex items-center gap-1.5"
                onClick={() => setShowSimInverters((v) => !v)}
              >
                <ChevronDown
                  className={`w-4 h-4 transition-transform ${showSimInverters ? "rotate-180" : ""}`}
                />
                {showSimInverters ? "Hide placeholder layout" : "Preview reference layout"}
              </button>
            </div>
          </section>
        </ScrollRevealCard>
      ) : null}

      {(apiInverters || showSimInverters) && (
        <>
          <ScrollRevealCard delay={0}>
            <section className="da-card da-panel">
              <div className="da-card-head">
            <div>
              <h2 className="da-card-title">
                <span className="da-iconbox">
                  <Cpu className="w-5 h-5" />
                </span>
                Inverter-level drift
              </h2>
              <p className="da-card-sub">
                String-group soiling relative to the fleet average ({fmt(fleetAvg, 2)}%)
              </p>
            </div>
            <span className={outlierCount > 0 ? "ov2-pill ov2-pill-hot" : "ov2-pill ov2-pill-calm"}>
              <i aria-hidden="true" />
              {outlierCount > 0
                ? `${outlierCount} flagged · excluded`
                : `Fleet median ${fmt(fleetAvg, 2)}%`}
            </span>
          </div>

          <div ref={invGridRef} className={`da-inv-grid ${invGridInView ? "is-in" : ""}`}>
            {inverters.map((inv, idx) => {
              const widthPct =
                inv.status === "OFFLINE"
                  ? 4
                  : Math.min(100, Math.max(6, (inv.pct / maxBar) * 100));
              const isFlagged = inv.excluded;
              const isOffline = inv.status === "OFFLINE";
              const pillCls = isOffline
                ? "ov2-pill ov2-pill-muted"
                : isFlagged
                  ? "ov2-pill ov2-pill-hot"
                  : "ov2-pill ov2-pill-calm";
              const pillLabel = isOffline
                ? "OFFLINE"
                : isFlagged
                  ? "LIKELY FAULT / SHADING"
                  : "NORMAL";
              return (
                <button
                  key={inv.id}
                  type="button"
                  aria-label={`${inv.id}, ${pillLabel}, ${isOffline ? "0.0 kW" : `${fmt(inv.pct, 2)}% soiling`}. Show drill-down.`}
                  aria-pressed={selectedInv === inv.id}
                  onClick={() => setSelectedInv(inv.id)}
                  className={
                    "da-inv" +
                    (isOffline ? " is-offline" : isFlagged ? " is-hot" : "") +
                    (selectedInv === inv.id ? " is-selected" : "")
                  }
                  style={{ "--sp-i": idx, "--kt-i": idx }}
                >
                  <span className="da-inv-ghost" aria-hidden="true">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div className="da-inv-top">
                    <span className="da-inv-id">
                      <i aria-hidden="true" />
                      {inv.id}
                    </span>
                    <span className="da-inv-valwrap">
                      <span className={pillCls}>
                        {isFlagged && !isOffline && <AlertTriangle className="w-3 h-3" />}
                        {pillLabel}
                      </span>
                      <span className="da-inv-val">
                        {isOffline ? "0.0" : fmt(inv.pct, 2)}
                        <small>{isOffline ? "kW" : "% soiling"}</small>
                      </span>
                    </span>
                  </div>
                  <div className="da-inv-track" aria-hidden="true">
                    <div
                      className={
                        "da-inv-fill" +
                        (isOffline ? " is-offline" : isFlagged ? " is-hot" : "")
                      }
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <div className="da-inv-foot">
                    <span className={inv.excluded ? "da-inv-excluded" : ""}>
                      {inv.excluded ? "Excluded from soiling" : "Healthy fleet baseline"}
                    </span>
                    <b>
                      {inv.devPct >= 0 ? "+" : ""}
                      {fmt(inv.devPct, 1)}% vs median
                    </b>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </ScrollRevealCard>

      <ScrollRevealCard delay={40}>
        <InverterDrilldown
          inverters={inverters.map((i) => ({
            inverter_id: i.id,
            measured_kw: i.measuredKw,
            expected_clean_kw: i.expectedKw,
            normalized_pr: i.normalizedPr,
            deviation_from_median_pct: i.devPct,
            rated_kw: i.ratedKw,
            status: i.status,
            excluded_from_soiling: i.excluded,
          }))}
          selectedId={selectedInv}
          onSelect={setSelectedInv}
        />
      </ScrollRevealCard>
        </>
      )}

      {manualLogs.length > 0 && (
        <ScrollRevealCard delay={80}>
          <section className="da-card da-panel">
            <h2 className="da-card-title">
              <span className="da-iconbox">
                <History className="w-5 h-5" />
              </span>
              Recent manual kWh entries
            </h2>
            <div ref={manualRef} className={`da-tablewrap kt-rows ${manualInView ? "is-in" : ""}`}>
              <table className="da-table">
                <thead>
                  <tr>
                    <th>Logged time</th>
                    <th>Actual generation</th>
                    <th>Calculated loss</th>
                    <th>Effective baseline PR</th>
                  </tr>
                </thead>
                <tbody>
                  {manualLogs.map((m, idx) => (
                    <tr key={idx} style={{ "--kt-i": idx }}>
                      <td className="da-num">{m.time}</td>
                      <td className="da-num da-strong">{fmt(m.kwh)} kWh</td>
                      <td className="da-num da-hot">{fmt(m.lossPct, 2)}%</td>
                      <td className="da-num">{(m.pr * 100).toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </ScrollRevealCard>
      )}

      <ScrollRevealCard delay={160}>
        <section className="da-card da-panel">
          <div className="da-card-head">
            <div>
              <h2 className="da-card-title">
                <span className="da-iconbox">
                  <History className="w-5 h-5" />
                </span>
                Wash event audit log
              </h2>
              <p className="da-card-sub">Recorded array cleanings and soiling baseline resets</p>
            </div>
            <button
              type="button"
              className="ov2-btn-ghost da-btn-sm"
              disabled={!rows.length}
              onClick={() => exportAudit(rows, site, demo)}
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          </div>

          {rows.length ? (
            <div ref={auditRef} className={`da-tablewrap kt-rows ${auditInView ? "is-in" : ""}`}>
              <table className="da-table">
                <thead>
                  <tr>
                    <th>Wash timestamp</th>
                    <th>Soiling reset</th>
                    <th>Daily revenue loss</th>
                    <th>Notes</th>
                    {!demo && onDeleteWash && <th className="da-th-r">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, idx) => (
                    <tr key={r.id} style={{ "--kt-i": idx }}>
                      <td className="da-num">{r.cleaned_at.replace("T", " ")}</td>
                      <td>
                        <span className="ov2-pill ov2-pill-calm">{r.reset}%</span>
                      </td>
                      <td className="da-num">{money(r.loss, 2)}</td>
                      <td className="da-notes">{r.notes}</td>
                      {!demo && onDeleteWash && (
                        <td className="da-td-r">
                          {confirmDeleteId === r.id ? (
                            <span className="da-delconfirm">
                              <button
                                type="button"
                                className="da-btn-danger-sm"
                                disabled={deleteBusy}
                                onClick={async () => {
                                  setDeleteBusy(true);
                                  try {
                                    await onDeleteWash(r.id);
                                    setConfirmDeleteId(null);
                                  } finally {
                                    setDeleteBusy(false);
                                  }
                                }}
                              >
                                {deleteBusy ? "…" : "Delete"}
                              </button>
                              <button
                                type="button"
                                className="ov2-btn-ghost da-btn-xs"
                                disabled={deleteBusy}
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="da-iconbtn-danger"
                              aria-label={`Delete wash event ${r.cleaned_at}`}
                              title="Delete wash event"
                              onClick={() => setConfirmDeleteId(r.id)}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="da-empty">
              {history ? "No wash events recorded yet." : "History unavailable. Sync to retry."}
            </p>
          )}
        </section>
      </ScrollRevealCard>
    </div>
  );
}

export function PlantSettingsTab({
  site = "utility_3mw_plant_01",
  activePlant,
  systemProfile,
  setSystemProfile,
  draft = {},
  setDraft,
  profile,
  valid,
  changed,
  cost = 15000,
  tariff = 6.5,
  status,
  fleet,
  choose,
  request,
  refresh,
  demo,
  onOpenConnect,
  onOpenReport,
}) {
  const [washDate, setWashDate] = useState(status?.last_wash_date || "2026-10-25");
  const [fleetRef, fleetInView] = useInViewOnce({ threshold: 0.15 });
  const [commYear, setCommYear] = useState(String(status?.commissioning_year || 2026));
  const [backfillBusy, setBackfillBusy] = useState(false);
  const [backfillNote, setBackfillNote] = useState(null);

  const capacityMw = activePlant?.ac_capacity_kw
    ? `${fmt(activePlant.ac_capacity_kw / 1000, 2)} MW`
    : site === "utility_3mw_plant_01"
      ? "3.15 MW"
      : `${fmt((profile.scale * 5) / 1000, 2)} MW`;

  async function runDay1Backfill(e) {
    e.preventDefault();
    if (!washDate || demo) return;
    setBackfillBusy(true);
    setBackfillNote(null);
    try {
      const res = await request(`/api/plants/${encodeURIComponent(site)}/backfill-from-wash`, {
        last_wash_date: washDate,
        commissioning_year: Number(commYear) || 2026,
      });
      setBackfillNote({
        ok: true,
        text: `Day-1 HSU backfill complete (${washDate}) → ${fmt(res.soiling_loss_pct, 2)}% loss · PR ${(res.effective_clean_baseline_pr * 100).toFixed(1)}%`,
      });
      void refresh();
    } catch {
      setBackfillNote({ ok: false, text: "HSU backfill failed. Verify date and backend." });
    } finally {
      setBackfillBusy(false);
    }
  }

  const [contactPhone, setContactPhone] = useState(
    () => localStorage.getItem("solarclean_operator_phone") || "+91 7878137821",
  );
  const [smsAlerts, setSmsAlerts] = useState(
    () => localStorage.getItem("solarclean_operator_sms") !== "false",
  );
  const [contactSaved, setContactSaved] = useState(false);

  function saveOperatorContact(e) {
    e.preventDefault();
    localStorage.setItem("solarclean_operator_phone", contactPhone.trim() || "+91 7878137821");
    localStorage.setItem("solarclean_operator_sms", String(smsAlerts));
    setContactSaved(true);
    setTimeout(() => setContactSaved(false), 3000);
  }

  return (
    <div className="da-stack">
      <header className="da-head ov2-rise">
        <div className="da-head-eyebrow">
          <span className="ov2-live">
            <i aria-hidden="true" /> Configuration
          </span>
          <span className="da-head-eyebrowtext">{site}</span>
        </div>
        <h1 className="da-head-title">
          Plant calibration &amp; <span className="da-grad">operator alerts</span>
        </h1>
        <p className="da-head-sub">
          System scale, wash-cost economics, Day-1 HSU backfill, and primary O&amp;M contact settings.
        </p>
        <div className="da-head-chips">
          <span className="da-chip">
            Site <b>{site ?? "utility_3mw_plant_01"}</b>
          </span>
          <span className="da-chip">
            Tariff <b>₹{fmt(tariff ?? 6.5, 1)}/kWh</b>
          </span>
          <span className="da-chip">
            Wash cost <b>{money(cost ?? profile?.cost ?? 15000)}</b>
          </span>
        </div>
      </header>

      <section className="da-card da-panel ov2-rise" style={{ animationDelay: "80ms" }}>
        <div className="da-card-head">
          <div>
            <h2 className="da-card-title">
              <span className="da-iconbox">
                <SlidersHorizontal className="w-5 h-5" />
              </span>
              Plant configuration &amp; economics
            </h2>
            <p className="da-card-sub">
              Capacity profile, tariff, wash cost, baseline PR — or connect a new inverter site
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenReport && (
              <button type="button" className="ov2-btn-ghost da-btn-sm" onClick={onOpenReport}>
                <FileText className="w-4 h-4" />
                Export Report
              </button>
            )}
            <button type="button" className="ov2-btn-primary da-btn-sm" onClick={onOpenConnect}>
              <Plus className="w-4 h-4" />
              Connect plant
            </button>
          </div>
        </div>

        <div className="da-formgrid">
          <label className="da-fieldwrap">
            <span className="da-fieldlabel">
              Plant capacity profile <em>{capacityMw}</em>
            </span>
            <select
              aria-label="Plant capacity profile"
              className="da-select"
              value={systemProfile}
              onChange={(e) => setSystemProfile(e.target.value)}
            >
              {Object.entries(profiles).map(([key, p]) => (
                <option key={key} value={key}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="da-fieldwrap">
            <span className="da-fieldlabel">Tariff (₹ / kWh)</span>
            <span className="da-field">
              <span className="da-fieldcur">₹</span>
              <input
                type="number"
                min="0.01"
                max="100000"
                step="any"
                aria-label="Tariff per kWh"
                value={draft?.tariff ?? "6.50"}
                onChange={(e) => setDraft({ ...draft, tariff: e.target.value })}
              />
            </span>
          </label>

          <label className="da-fieldwrap">
            <span className="da-fieldlabel">Wash cost (₹ / wash)</span>
            <span className="da-field">
              <span className="da-fieldcur">₹</span>
              <input
                type="number"
                min="1"
                max="1000000000"
                step="any"
                aria-label="Wash cost"
                value={draft?.cost ?? status?.wash_cost_inr ?? profile?.cost ?? 15000}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setDraft({ ...draft, cost: nextVal });
                }}
                onBlur={async (e) => {
                  const num = Number(e.target.value);
                  if (!demo && Number.isFinite(num) && num > 0 && num <= 1e9) {
                    try {
                      await request(
                        `/api/plants/${encodeURIComponent(site)}/wash-cost`,
                        { wash_cost_inr: num },
                        "PATCH",
                      );
                      void refresh();
                    } catch {
                      // Keep client-side draft active even if persist fails
                    }
                  }
                }}
              />
            </span>
          </label>

          <div className="da-fieldwrap">
            <span className="da-fieldlabel">Effective baseline PR</span>
            <div className="da-stat-tile">
              {((status?.clean_baseline_pr || 0.86) * 100).toFixed(1)}%
              <small>({status?.commissioning_year || 2026})</small>
            </div>
          </div>
        </div>

        {(changed || !valid) && (
          <div className="da-notice">
            <span>
              {valid
                ? "Custom tariff / wash cost active for ROI calculations."
                : "Enter positive numbers within range."}
            </span>
            <button
              type="button"
              className="ov2-btn-ghost da-btn-sm"
              onClick={async () => {
                setDraft({});
                if (!demo && profile?.cost) {
                  try {
                    await request(
                      `/api/plants/${encodeURIComponent(site)}/wash-cost`,
                      { wash_cost_inr: profile.cost },
                      "PATCH",
                    );
                    void refresh();
                  } catch {
                    // Ignore reset persist failure
                  }
                }
              }}
            >
              Reset defaults
            </button>
          </div>
        )}

        {!demo && (
          <form onSubmit={runDay1Backfill} className="da-subpanel">
            <div className="da-subpanel-title">
              <CalendarClock className="w-4 h-4" />
              Day-1 last wash backfill
              <small>Open-Meteo · pvlib HSU · XGBoost</small>
            </div>
            <div className="da-backfillgrid">
              <label className="da-fieldwrap">
                <span className="da-fieldlabel">Last wash date</span>
                <span className="da-field">
                  <input
                    type="date"
                    aria-label="Last Wash Date"
                    value={washDate}
                    max="2026-12-31"
                    onChange={(e) => setWashDate(e.target.value)}
                  />
                </span>
              </label>
              <label className="da-fieldwrap">
                <span className="da-fieldlabel">Commissioned</span>
                <span className="da-field">
                  <input
                    type="number"
                    min="1995"
                    max="2035"
                    aria-label="Commissioning Year"
                    value={commYear}
                    onChange={(e) => setCommYear(e.target.value)}
                  />
                </span>
              </label>
              <button
                type="submit"
                className="ov2-btn-primary da-btn-sm"
                disabled={backfillBusy || !washDate}
              >
                {backfillBusy ? "Running HSU…" : "Run Day-1 HSU backfill"}
              </button>
            </div>
            {backfillNote && (
              <p className={"da-note " + (backfillNote.ok ? "is-ok" : "is-err")} aria-live="polite">
                {backfillNote.text}
              </p>
            )}
          </form>
        )}
        {!demo && (
          <ExcelUploadDropzone
            site={site}
            demo={demo}
            request={request}
            refresh={refresh}
            inline
          />
        )}
      </section>

      {fleet?.sites?.length > 0 && (
        <section className="da-card da-panel ov2-rise" style={{ animationDelay: "160ms" }}>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <Layers className="w-5 h-5" />
            </span>
            Connected fleet sites
            <span className="da-count">{fleet.total_sites}</span>
          </h2>
          <div ref={fleetRef} className={`da-tablewrap kt-rows ${fleetInView ? "is-in" : ""}`}>
            <table className="da-table fleet-table">
              <thead>
                <tr>
                  <th>Site ID</th>
                  <th>City</th>
                  <th>Soiling loss</th>
                  <th>Condition</th>
                  <th>Daily loss</th>
                  <th>14-day net gain</th>
                </tr>
              </thead>
              <tbody>
                {fleet.sites.map((s, idx) => {
                  const badgeCls = /action/i.test(s.status_badge || "")
                    ? "ov2-pill-hot"
                    : /clean/i.test(s.status_badge || "")
                      ? "ov2-pill-calm"
                      : "ov2-pill-amber";
                  return (
                    <tr key={s.site_id} style={{ "--kt-i": idx }} aria-selected={s.site_id === site} onClick={() => choose(s.site_id)}>
                      <td>
                        <button type="button" className="da-sitebtn">
                          {s.site_id}
                        </button>
                      </td>
                      <td className="capitalize">{s.city}</td>
                      <td className="da-num">{fmt(s.current_soiling_pct, 2)}%</td>
                      <td>
                        <span className={"ov2-pill " + badgeCls}>
                          <i aria-hidden="true" />
                          {s.status_badge}
                        </span>
                      </td>
                      <td className="da-num da-hot">{money(s.daily_revenue_loss_inr, 2)}</td>
                      <td className="da-num da-green">{money(s.estimated_net_savings_inr)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="da-hint">Select a row to switch the dashboard to that site.</p>
        </section>
      )}

      <section className="da-card da-panel ov2-rise" style={{ animationDelay: "240ms" }}>
        <div>
          <h2 className="da-card-title">
            <span className="da-iconbox">
              <PhoneCall className="w-5 h-5" />
            </span>
            Operator &amp; alert contact
          </h2>
          <p className="da-card-sub">
            Primary on-site O&amp;M contact for wash dispatch and break-even alerts
          </p>
        </div>

        <form onSubmit={saveOperatorContact} className="da-contactgrid">
          <label className="da-fieldwrap">
            <span className="da-fieldlabel">Primary operator phone</span>
            <span className="da-field">
              <input
                type="tel"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 7878137821"
                aria-label="Primary operator phone"
              />
            </span>
          </label>

          <label className="da-checkrow">
            <input
              type="checkbox"
              className="da-check"
              checked={smsAlerts}
              onChange={(e) => setSmsAlerts(e.target.checked)}
            />
            <span>Wash recommendation SMS / WhatsApp alerts</span>
          </label>

          <button type="submit" className="ov2-btn-primary da-btn-sm">
            Save contact
          </button>
        </form>

        {contactSaved && (
          <p role="status" className="da-saved">
            <CheckCircle2 className="w-4 h-4" />
            Operator contact saved ({contactPhone}).
          </p>
        )}
      </section>
    </div>
  );
}

export function ExcelUploadDropzone({ site, demo, request, refresh, inline = false, onUploaded }) {
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [ingestStatus, setIngestStatus] = useState(null);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (demo || !site || typeof request !== "function") return;
    let cancelled = false;
    request(`/api/ingest/status?site_id=${encodeURIComponent(site)}`)
      .then((res) => {
        if (!cancelled) setIngestStatus(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [demo, site, request]);

  function addPickedFiles(fileList) {
    const picked = Array.from(fileList || []).filter((f) => /\.(xlsx|xlsm)$/i.test(f.name));
    if (!picked.length) {
      setErrorMsg("Please drop raw Solar LogIQ .xlsx workbooks (site or meter exports).");
      return;
    }
    setErrorMsg("");
    setFiles((prev) => {
      const seen = new Set(prev.map((x) => `${x.name}:${x.size}`));
      const next = [...prev];
      for (const f of picked) {
        if (!seen.has(`${f.name}:${f.size}`)) next.push(f);
      }
      return next;
    });
  }

  async function handleUpload(e) {
    e?.preventDefault();
    if (demo || busy || !files.length) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const formData = new FormData();
      formData.append("site_id", site);
      for (const f of files) formData.append("files", f);
      const summary = await request("/api/ingest/upload", formData, "POST");
      setResult(summary);
      setFiles([]);
      const latestStatus = await request(`/api/ingest/status?site_id=${encodeURIComponent(site)}`).catch(() => null);
      if (latestStatus) setIngestStatus(latestStatus);
      await refresh?.();
      onUploaded?.(summary);
    } catch (err) {
      setErrorMsg(err?.message || "Failed to ingest Solar LogIQ .xlsx export.");
    } finally {
      setBusy(false);
    }
  }

  const tagCounts = result?.weather_tags || ingestStatus?.weather_tag_counts || {};
  const flaggedDays = result?.flagged_days || ingestStatus?.flagged_days || [];

  return (
    <div className={inline ? "da-subpanel" : "space-y-4"}>
      <div className="da-subpanel-title">
        <FileSpreadsheet className="w-4 h-4" />
        Solar LogIQ .xlsx telemetry ingestion
        <small>Auto Main/Check Meter · Data Hygiene · 5-min Classifier</small>
      </div>

      {ingestStatus && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-1 tabular-nums">
            <Database className="w-3.5 h-3.5 text-[#F5B942]" />
            {fmt(ingestStatus.telemetry_rows, 0)} hourly rows stored
          </span>
          {ingestStatus.date_range?.start && (
            <span className="rounded-full bg-white/[0.06] border border-white/10 px-2.5 py-1 tabular-nums">
              {String(ingestStatus.date_range.start).slice(0, 10)} → {String(ingestStatus.date_range.end).slice(0, 10)}
            </span>
          )}
          {Object.entries(tagCounts).map(([tag, cnt]) => (
            <span
              key={tag}
              className="rounded-full bg-white/[0.05] border border-white/10 px-2.5 py-0.5 text-[11px] text-slate-300 tabular-nums"
            >
              {tag}: {cnt}d
            </span>
          ))}
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          addPickedFiles(e.dataTransfer.files);
        }}
        className={`rounded-xl border border-dashed p-5 text-center cursor-pointer transition-colors ${
          dragging
            ? "border-[#F5B942] bg-[#F5B942]/10"
            : "border-white/20 bg-white/[0.03] hover:border-white/35 hover:bg-white/[0.05]"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".xlsx,.xlsm"
          className="hidden"
          onChange={(e) => {
            addPickedFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Upload className="w-5 h-5 mx-auto mb-2 text-[#F5B942]" />
        <p className="text-sm font-medium text-white">
          Drop raw Solar LogIQ <code>.xlsx</code> workbooks here, or click to browse
        </p>
        <p className="text-xs text-slate-400 mt-1">
          Supports <code>site-*.xlsx</code> &amp; <code>meter-*.xlsx</code> · preserves wash logs &amp; settings
        </p>
      </div>

      {files.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.04] border border-white/10 p-3">
          <div className="flex flex-wrap gap-2">
            {files.map((f, idx) => (
              <span
                key={`${f.name}-${idx}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#141619] border border-white/15 px-2.5 py-1 text-xs text-slate-200"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#4DB6AC]" />
                {f.name}
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  className="text-slate-400 hover:text-white ml-1"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <button
            type="button"
            className="ov2-btn-primary da-btn-sm"
            disabled={busy || demo}
            onClick={handleUpload}
          >
            {busy ? "Ingesting workbooks…" : `Ingest ${files.length} file${files.length > 1 ? "s" : ""}`}
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="da-note is-err" role="alert">
          {errorMsg}
        </p>
      )}

      {result && (
        <div className="rounded-xl bg-[#4DB6AC]/10 border border-[#4DB6AC]/30 p-3.5 text-xs text-slate-200 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-[#80CBC4]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Ingested {result.files_parsed?.join(", ")}
            </span>
            <span className="tabular-nums">
              +{fmt(result.new_rows_added, 0)} new · {fmt(result.duplicates_skipped, 0)} duplicates skipped
            </span>
          </div>
          <p className="text-slate-300 tabular-nums">
            Range {result.date_range?.start} → {result.date_range?.end} · Latest soiling {fmt(result.latest_soiling_pct, 2)}% ·{" "}
            {result.days_since_wash}d since wash · {result.grid_pq_events_count} PQ/gap events ·{" "}
            {result.wash_candidates?.length || 0} wash candidates detected
          </p>
        </div>
      )}

      {flaggedDays.length > 0 && (
        <div className="text-[11px] text-slate-400 flex flex-wrap gap-1.5 items-center">
          <span className="text-slate-300 font-medium">Auto-flagged days:</span>
          {flaggedDays.slice(0, 8).map((d) => (
            <span
              key={d.date}
              className="rounded-md bg-white/[0.05] border border-white/10 px-2 py-0.5 tabular-nums"
              title={`Samples: ${d.day_samples || 0} | Gap: ${d.register_gap_kwh || 0} kWh`}
            >
              {d.date} · {d.weather_tag}
              {d.register_gap_kwh > 0 ? ` (+${fmt(d.register_gap_kwh, 0)} kWh gap)` : ""}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
