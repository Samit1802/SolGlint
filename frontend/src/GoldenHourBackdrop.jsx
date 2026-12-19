import { useEffect, useRef } from "react";
import solarBackdropImg from "./assets/solar-hero.jpg";

/**
 * Golden-hour photographic backdrop for the dashboard.
 *
 * A fixed photograph of a utility-scale solar array at dawn, treated like
 * an editorial print: the sky blooms warm at the top, the array dissolves
 * into a luminous aerial haze at the bottom. The single source of light is
 * the sun glow upper-right — it drifts almost imperceptibly and leans a few
 * pixels with the pointer and scroll, like a camera breathing.
 *
 * Mounted only inside .bento-app-shell (App.jsx), so the Login screen —
 * which renders before the shell — is never affected.
 */
export function GoldenHourBackdrop() {
  const rootRef = useRef(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const shell = root.closest(".bento-app-shell");
    if (!shell) return undefined;

    const reduceQuery = window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    let raf = 0;
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let lastT = performance.now();
    let running = true;

    // Normalized targets in [-0.5, 0.5].
    const onPointer = (e) => {
      tx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
      ty = e.clientY / Math.max(1, window.innerHeight) - 0.5;
    };
    const onScroll = () => {
      shell.style.setProperty("--gh-scroll", `${window.scrollY || 0}px`);
    };

    const loop = (now) => {
      if (!running) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min(50, Math.max(0, now - lastT));
      lastT = now;
      const k = 1 - Math.pow(0.0018, dt / 1000); // smooth lean toward pointer
      cx += (tx - cx) * k;
      cy += (ty - cy) * k;
      shell.style.setProperty("--gh-nx", cx.toFixed(4));
      shell.style.setProperty("--gh-ny", cy.toFixed(4));
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else {
        running = true;
        lastT = performance.now();
        raf = requestAnimationFrame(loop);
      }
    };

    onScroll();
    if (reduceQuery?.matches) {
      shell.style.setProperty("--gh-nx", "0");
      shell.style.setProperty("--gh-ny", "0");
    } else {
      raf = requestAnimationFrame(loop);
      window.addEventListener("pointermove", onPointer, { passive: true });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <div className="gh-fx" aria-hidden="true">
      <img
        className="gh-photo"
        src={solarBackdropImg}
        alt=""
        loading="eager"
        decoding="async"
        fetchPriority="high"
      />
      <div className="gh-sun" />
      <div className="gh-haze" />
      <div className="gh-grain" />
    </div>
  );
}
