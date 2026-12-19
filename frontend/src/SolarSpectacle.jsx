import { useEffect } from "react";
import { day, fmt, money } from "./economics";

const CARD_SELECTOR =
  ".ov2-hero, .ov2-gauge-card, .ov2-card, .ov2-ticket, .da-card, .da-inv, .sp-ticker, .dynamic-island-nav";

/**
 * Dashboard-only pointer tracker for card glints.
 * Renders inside .bento-app-shell, so the Login screen (which returns
 * before the shell) never mounts it. The photographic backdrop itself is
 * GoldenHourBackdrop; this only feeds --sp-cx/--sp-cy to cards.
 */
export function SolarSpectacle() {
  // Pointer + scroll CSS variables: card glints only (backdrop handled by
  // GoldenHourBackdrop). Kept lightweight — no particle canvas.
  useEffect(() => {
    const host = document.querySelector(".bento-app-shell");
    if (!host) return undefined;

    let frame = 0;
    let px = 0;
    let py = 0;
    let card = null;

    const apply = () => {
      frame = 0;
      host.style.setProperty("--sp-mx", `${px}px`);
      host.style.setProperty("--sp-my", `${py}px`);
      if (card) {
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--sp-cx", `${Math.round(px - rect.left)}px`);
        card.style.setProperty("--sp-cy", `${Math.round(py - rect.top)}px`);
      }
    };

    const onPointer = (e) => {
      px = e.clientX;
      py = e.clientY;
      card =
        e.target && e.target.closest ? e.target.closest(CARD_SELECTOR) : null;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const onScroll = () => {
      host.style.setProperty("--gh-scroll", `${window.scrollY || 0}px`);
    };

    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  // (Pointer + scroll vars only — the photographic backdrop is
  // GoldenHourBackdrop; no canvas particles anymore.)

  return <div className="sp-fx" aria-hidden="true" />;
}

/**
 * Live telemetry ribbon shown above dashboard tabs. Decorative duplicate is
 * aria-hidden so screen readers hear the metrics once.
 */
export function SolarTicker({ site, status, plan, forecast }) {
  const soiling = Number(status?.current_soiling_pct || 0);
  const delivered = Math.max(0, 100 - Math.min(100, Math.max(0, soiling)));
  const pm10 = Number(status?.latest_pm10_ugm3 || 0);
  const items = [
    { label: "Soiling", value: `${fmt(soiling, 2)}%`, tone: "hot" },
    { label: "Delivered", value: `${fmt(delivered, 2)}%`, tone: "teal" },
    {
      label: "Wash window",
      value: plan?.date ? day(plan.date, true) : "Hold",
      tone: "amber",
    },
    {
      label: "Net saving",
      value: money(plan?.savings || 0),
      tone: "amber",
    },
    {
      label: "Daily bleed",
      value: money(status?.daily_revenue_loss_inr || 0),
      tone: "hot",
    },
    { label: "PM10", value: `${fmt(pm10, 1)} µg/m³`, tone: "muted" },
    {
      label: "Model",
      value: forecast?.model_source || status?.model_source || "XGBoost",
      tone: "muted",
    },
    { label: "Plant", value: site || "—", tone: "white" },
  ];

  const renderGroup = () =>
    items.map((item) => (
      <span key={item.label} className={`sp-tick is-${item.tone}`}>
        {item.label}
        <b>{item.value}</b>
      </span>
    ));

  return (
    <div className="sp-ticker" role="region" aria-label="Live plant telemetry">
      <span className="sp-ticker-tag">
        <i aria-hidden="true" />
        Live feed
      </span>
      <div className="sp-ticker-viewport">
        <div className="sp-ticker-track">
          <div className="sp-ticker-group">{renderGroup()}</div>
          <div className="sp-ticker-group" aria-hidden="true">
            {renderGroup()}
          </div>
        </div>
      </div>
    </div>
  );
}
