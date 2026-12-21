"""
Ingest raw Solar LogIQ .xlsx exports (both Site and Meter workbooks) for
MS Mehriya Green Energy (Jodhpur, 2,520 kW AC / 3,000 kWp DC) into
data/soiling_telemetry.db.

Provides:
  - ABT_Main Meter & ABT_Check Meter auto-detection + header row scan
  - IST timestamp parsing (DD-MM-YYYY HH:MM:SS), negative export flip, dedup
  - 5-min intraday weather classifier (Clear, Morning Haze, Partly Cloudy, Overcast, Incomplete)
  - Cumulative export register gap detector (e.g. Nov 3-4 19,900 kWh gap)
  - Main vs Check meter daily reconciliation (>0.5% drift flag)
  - Grid Power Quality & timestamp gap event log
  - Auto wash-candidate detector (>+5% yield step-jump on dry days)

Usage:
  python src/ingest_real_data.py
"""
from __future__ import annotations

import io
import os
import sys
from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd
from pvlib.location import Location
from pvlib.modelchain import ModelChain
from pvlib.pvsystem import Array, FixedMount, PVSystem
from pvlib.temperature import TEMPERATURE_MODEL_PARAMETERS

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from api.main import (  # noqa: E402
    _days_since_last_wash,
    _fetch_historical_open_meteo,
    _get_or_create_plant,
    compute_effective_clean_baseline_pr,
    get_db_conn,
    init_db,
)

SITE_ID = "utility_3mw_plant_01"
CITY = "jodhpur"
LAT = 26.2389
LON = 73.0243
ALTITUDE_M = 231.0
TILT_DEG = 25.0
AZIMUTH_DEG = 173.0

DC_CAPACITY_KWP = 3000.0  # Physical PV DC array size (5.0 kWp/unit)
AC_CAPACITY_KW = 2520.0   # Portal AC/rated capacity (4.2 kW/unit -> 4.37 kWh/kW Dec benchmark)
SYSTEM_SCALE = 600.0      # Matches frontend utility profile scale (600x base unit)
BASE_DC_KWP = DC_CAPACITY_KWP / SYSTEM_SCALE  # 5.0 kWp DC per unit
BASE_AC_KW = AC_CAPACITY_KW / SYSTEM_SCALE    # 4.2 kW AC inverter rating per unit

SITE_FILES = [
    os.path.join(ROOT_DIR, "data", "raw", "MS_Mehriya_Green_Energy_Private_Limited-site-11-2026.xlsx"),
    os.path.join(ROOT_DIR, "data", "raw", "MS_Mehriya_Green_Energy_Private_Limited-site-12-2026.xlsx"),
]
CONFIRMED_WASH_DATE = date(2026, 12, 19)
CONFIRMED_WASH_ISO = "2026-12-19T18:00:00"
CONFIRMED_WASH_NOTES = "Confirmed array wash — Dec 18–19, 2026 (3MW real site)"
KNOWN_INCOMPLETE_DATES = {
    date(2026, 11, 3),   # 0 kWh, 39 rows (00:00-03:10 IST)
    date(2026, 11, 4),   # Started 11:45 IST (19,900 kWh unlogged gap from Nov 2)
    date(2026, 12, 12),  # Partial afternoon gap (15:55-17:55)
    date(2026, 12, 13),  # Partial afternoon gap (16:10-17:10)
}


def _find_sheet_name(sheet_names: list[str], target: str) -> str | None:
    tgt = target.strip().lower()
    for s in sheet_names:
        if s.strip().lower() == tgt:
            return s
    for s in sheet_names:
        if tgt in s.strip().lower():
            return s
    return None


def _detect_header_row(xl: pd.ExcelFile, sheet_name: str, max_scan: int = 8) -> int:
    preview = pd.read_excel(xl, sheet_name=sheet_name, header=None, nrows=max_scan)
    for row_idx in range(len(preview)):
        vals = [str(v).strip().lower() for v in preview.iloc[row_idx].tolist()]
        if any("timestamp" in v for v in vals):
            return row_idx
    return 1


def _match_col(columns: list[Any], *substrings: str) -> str | None:
    for c in columns:
        cl = str(c).strip().lower()
        if all(sub.lower() in cl for sub in substrings):
            return str(c)
    return None


def _parse_meter_sheet(xl: pd.ExcelFile, sheet_name: str) -> pd.DataFrame:
    hdr_row = _detect_header_row(xl, sheet_name)
    df = pd.read_excel(xl, sheet_name=sheet_name, header=hdr_row)
    cols = [str(c) for c in df.columns]
    ts_col = _match_col(cols, "timestamp") or cols[0]
    pwr_col = _match_col(cols, "active power")
    exp_col = _match_col(cols, "active energy export")
    freq_col = _match_col(cols, "frequency")
    pf_col = _match_col(cols, "power factor")
    vr_col = _match_col(cols, "voltage r")
    vy_col = _match_col(cols, "voltage y")
    vb_col = _match_col(cols, "voltage b")

    out = pd.DataFrame()
    out["timestamp_ist"] = pd.to_datetime(
        df[ts_col].astype(str).str.strip(),
        format="%d-%m-%Y %H:%M:%S",
        dayfirst=True,
        errors="coerce",
    )
    if out["timestamp_ist"].isna().all():
        out["timestamp_ist"] = pd.to_datetime(
            df[ts_col].astype(str).str.strip(),
            dayfirst=True,
            errors="coerce",
        )

    if pwr_col:
        pwr = pd.to_numeric(df[pwr_col], errors="coerce").fillna(0.0)
        # ABT meters export generation as negative Active Power (kW)
        out["actual_kw"] = pwr.where(pwr >= 0.0, pwr.abs()).where(pwr < 0.0, 0.0).clip(0.0, AC_CAPACITY_KW * 1.05)
    else:
        out["actual_kw"] = 0.0

    out["export_kwh_reg"] = pd.to_numeric(df[exp_col], errors="coerce") if exp_col else np.nan
    out["freq_hz"] = pd.to_numeric(df[freq_col], errors="coerce") if freq_col else np.nan
    out["pf"] = pd.to_numeric(df[pf_col], errors="coerce") if pf_col else np.nan
    out["v_r"] = pd.to_numeric(df[vr_col], errors="coerce") if vr_col else np.nan
    out["v_y"] = pd.to_numeric(df[vy_col], errors="coerce") if vy_col else np.nan
    out["v_b"] = pd.to_numeric(df[vb_col], errors="coerce") if vb_col else np.nan

    out = out.dropna(subset=["timestamp_ist"]).copy()
    return out


def parse_workbooks(sources: list[Any]) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Parse list of file paths or (filename, bytes) tuples into deduplicated Main & Check DataFrames."""
    main_frames: list[pd.DataFrame] = []
    check_frames: list[pd.DataFrame] = []
    files_parsed: list[str] = []

    for src in sources:
        if isinstance(src, (tuple, list)):
            fname, raw_bytes = str(src[0]), src[1]
            xl = pd.ExcelFile(io.BytesIO(raw_bytes))
        else:
            fname = os.path.basename(str(src))
            if not os.path.exists(str(src)):
                raise FileNotFoundError(f"Missing export file: {src}")
            xl = pd.ExcelFile(str(src))

        files_parsed.append(fname)
        main_sheet = _find_sheet_name(xl.sheet_names, "ABT_Main Meter")
        if not main_sheet:
            raise ValueError(f"Workbook '{fname}' does not contain an 'ABT_Main Meter' sheet.")
        main_frames.append(_parse_meter_sheet(xl, main_sheet))

        check_sheet = _find_sheet_name(xl.sheet_names, "ABT_Check Meter")
        if check_sheet:
            check_frames.append(_parse_meter_sheet(xl, check_sheet))

    raw_main = pd.concat(main_frames, ignore_index=True)
    raw_main_count = len(raw_main)
    main_df = raw_main.drop_duplicates(subset=["timestamp_ist"], keep="last").sort_values("timestamp_ist")
    duplicates_skipped = raw_main_count - len(main_df)

    # Infer interval step (5 min vs 15 min) from consecutive timestamps
    diffs = main_df["timestamp_ist"].diff().dropna()
    pos_mins = diffs[diffs > pd.Timedelta(0)].dt.total_seconds() / 60.0
    step_min = float(np.median(pos_mins)) if len(pos_mins) else 5.0
    step_min = 15.0 if step_min >= 10.0 else 5.0
    main_df["interval_kwh"] = main_df["actual_kw"] * (step_min / 60.0)
    main_df = main_df.set_index("timestamp_ist")

    check_df = pd.DataFrame()
    if check_frames:
        raw_chk = pd.concat(check_frames, ignore_index=True)
        chk = raw_chk.drop_duplicates(subset=["timestamp_ist"], keep="last").sort_values("timestamp_ist")
        chk_diffs = chk["timestamp_ist"].diff().dropna()
        chk_mins = chk_diffs[chk_diffs > pd.Timedelta(0)].dt.total_seconds() / 60.0
        chk_step = 15.0 if (len(chk_mins) and float(np.median(chk_mins)) >= 10.0) else 5.0
        chk["interval_kwh"] = chk["actual_kw"] * (chk_step / 60.0)
        check_df = chk.set_index("timestamp_ist")

    meta = {
        "files_parsed": files_parsed,
        "raw_rows": raw_main_count,
        "duplicates_skipped": int(duplicates_skipped),
        "step_minutes": step_min,
    }
    return main_df, check_df, meta


def load_abt_main_meter(files: list[str]) -> pd.DataFrame:
    """Backward-compatible wrapper returning deduplicated Main Meter DataFrame."""
    main_df, _, _ = parse_workbooks(files)
    return main_df


def compute_pvlib_clean_twin(df_weather: pd.DataFrame) -> np.ndarray:
    """Simulate un-derated pvlib 5.0 kWp DC / 4.2 kW AC unit clean-sky output."""
    loc = Location(latitude=LAT, longitude=LON, tz="Asia/Kolkata", altitude=ALTITUDE_M)
    tz_df = pd.DataFrame(
        {
            "ghi": df_weather["shortwave_radiation"].to_numpy(dtype=float),
            "dni": df_weather["direct_normal_irradiance"].to_numpy(dtype=float),
            "dhi": df_weather["diffuse_radiation"].to_numpy(dtype=float),
            "temp_air": df_weather["temperature_2m"].to_numpy(dtype=float),
            "wind_speed": (df_weather["wind_speed_10m"].to_numpy(dtype=float) / 3.6),
        },
        index=df_weather.index.tz_localize("Asia/Kolkata"),
    )
    mount = FixedMount(surface_tilt=TILT_DEG, surface_azimuth=AZIMUTH_DEG)
    array = Array(
        mount=mount,
        module_parameters={"pdc0": BASE_DC_KWP, "gamma_pdc": -0.0038},
        temperature_model_parameters=TEMPERATURE_MODEL_PARAMETERS["sapm"]["open_rack_glass_glass"],
    )
    system = PVSystem(
        arrays=[array],
        inverter_parameters={"pdc0": BASE_AC_KW, "eta_inv_nom": 0.986},
    )
    mc = ModelChain(system, loc, aoi_model="physical", spectral_model="no_loss")
    mc.run_model(tz_df)
    return np.nan_to_num(np.clip(mc.results.ac.to_numpy(), 0.0, BASE_AC_KW), nan=0.0)


def _classify_intraday_weather(
    meter_df: pd.DataFrame,
    step_min: float,
) -> tuple[dict, list[dict]]:
    """
    Classify each day into Clear, Morning Haze, Partly Cloudy, Overcast, or Incomplete
    using intraday delta-P, morning/midday clear-envelope ratios, and afternoon swings,
    and detect data-gap register jumps.
    """
    df = meter_df.copy()
    df["date"] = df.index.date

    expected_per_day = int(round(24 * 60 / step_min))
    min_day_samples = 32 if step_min >= 10.0 else 95

    day_09_17_counts = df.between_time("09:00", "17:00").groupby("date")["actual_kw"].count()
    total_counts = df.groupby("date")["actual_kw"].count()
    morn_mean = df.between_time("08:30", "10:15").groupby("date")["actual_kw"].mean()
    mid_mean = df.between_time("11:00", "14:00").groupby("date")["actual_kw"].mean()
    mean_dp = df.between_time("09:00", "16:00").groupby("date")["actual_kw"].apply(
        lambda s: float(s.diff().abs().mean()) if len(s) > 1 else 0.0
    )
    aft_drops = df.between_time("12:00", "16:00").groupby("date")["actual_kw"].apply(
        lambda s: int((s.diff() <= -150.0).sum()) if len(s) > 1 else 0
    )
    peak_kw = df.groupby("date")["actual_kw"].max()
    daily_kwh = df.groupby("date")["interval_kwh"].sum()
    reg_min = df.groupby("date")["export_kwh_reg"].min()
    reg_max = df.groupby("date")["export_kwh_reg"].max()

    all_dates = sorted(total_counts.index)
    morn_s = morn_mean.reindex(all_dates).fillna(0.0)
    mid_s = mid_mean.reindex(all_dates).fillna(0.0)
    morn_env = morn_s.rolling(15, min_periods=1).quantile(0.9).replace(0.0, np.nan)
    mid_env = mid_s.rolling(15, min_periods=1).quantile(0.9).replace(0.0, np.nan)

    # Detect timestamp gaps & register jumps across gaps
    ts_series = df.index.to_series()
    ts_diffs = ts_series.diff()
    gap_thresh = pd.Timedelta(minutes=step_min + 2.0)
    gap_events: list[dict] = []
    reg_gap_by_date: dict[date, float] = {}
    for ts, dt_diff in ts_diffs[ts_diffs > gap_thresh].items():
        pos = df.index.get_loc(ts)
        if isinstance(pos, slice):
            pos = pos.start
        prev_ts = df.index[pos - 1]
        mins = round(dt_diff.total_seconds() / 60.0, 1)
        prev_reg = df.iloc[pos - 1]["export_kwh_reg"]
        curr_reg = df.iloc[pos]["export_kwh_reg"]
        reg_jump = (
            float(curr_reg - prev_reg)
            if pd.notna(prev_reg) and pd.notna(curr_reg) and float(curr_reg) >= float(prev_reg)
            else 0.0
        )
        # Only count unlogged export register gap on multi-interval losses (> 100 kWh unlogged)
        d_key = ts.date()
        if reg_jump > 100.0 and mins >= 30.0:
            reg_gap_by_date[d_key] = round(reg_gap_by_date.get(d_key, 0.0) + reg_jump, 1)
        detail = f"{prev_ts.strftime('%Y-%m-%d %H:%M')} → {ts.strftime('%Y-%m-%d %H:%M')} ({mins:g} min gap)"
        if reg_jump > 0:
            detail += f" · register jump +{reg_jump:,.0f} kWh"
        gap_events.append(
            {
                "timestamp": prev_ts.strftime("%Y-%m-%dT%H:%M:%S"),
                "category": "DATA_GAP",
                "severity": "HIGH" if mins >= 60.0 or reg_jump >= 1000.0 else "MEDIUM",
                "metric_value": mins,
                "unit": "min",
                "detail": detail,
            }
        )

    day_meta: dict[date, dict] = {}
    for d in all_dates:
        day_n = int(day_09_17_counts.get(d, 0))
        tot_n = int(total_counts.get(d, 0))
        mr = float(morn_s.loc[d] / morn_env.loc[d]) if pd.notna(morn_env.loc[d]) and morn_env.loc[d] > 0 else 0.0
        md = float(mid_s.loc[d] / mid_env.loc[d]) if pd.notna(mid_env.loc[d]) and mid_env.loc[d] > 0 else 0.0
        dp = float(mean_dp.get(d, 0.0))
        drops = int(aft_drops.get(d, 0))
        exp_kwh = round(float(daily_kwh.get(d, 0.0)), 1)
        reg_diff = (
            round(float(reg_max.loc[d] - reg_min.loc[d]), 1)
            if pd.notna(reg_min.loc[d]) and pd.notna(reg_max.loc[d])
            else None
        )
        incomplete = (d in KNOWN_INCOMPLETE_DATES) or (day_n < min_day_samples)

        if incomplete:
            tag = "Incomplete"
        elif md < 0.85 or (dp >= 140.0 and drops >= 10):
            tag = "Overcast"
        elif dp >= 70.0 or drops >= 4:
            tag = "Partly Cloudy"
        elif mr < 0.85 and md >= 0.88:
            tag = "Morning Haze"
        else:
            tag = "Clear"

        day_meta[d] = {
            "date": d.isoformat(),
            "weather_tag": tag,
            "incomplete": incomplete,
            "day_samples": day_n,
            "total_samples": tot_n,
            "expected_samples": expected_per_day,
            "export_kwh": exp_kwh,
            "register_kwh": reg_diff,
            "reg_gap_kwh": reg_gap_by_date.get(d, 0.0),
            "morn_ratio": round(mr, 3),
            "mid_ratio": round(md, 3),
            "mean_delta_p_kw": round(dp, 1),
            "aft_drops": drops,
            "peak_kw": round(float(peak_kw.get(d, 0.0)), 1),
        }
    return day_meta, gap_events


def _extract_grid_pq_events(meter_df: pd.DataFrame) -> list[dict]:
    """Extract Frequency, Voltage imbalance/sag, and Low daytime Power Factor events."""
    events: list[dict] = []
    if meter_df.empty:
        return events

    freq = meter_df["freq_hz"]
    freq_exc = freq[(freq < 49.5) | (freq > 50.5)].dropna()
    for ts, val in freq_exc.items():
        v = float(val)
        events.append(
            {
                "timestamp": ts.strftime("%Y-%m-%dT%H:%M:%S"),
                "category": "FREQUENCY_EXCURSION",
                "severity": "HIGH" if (v < 49.3 or v > 50.7) else "MEDIUM",
                "metric_value": round(v, 3),
                "unit": "Hz",
                "detail": f"Grid frequency {v:.2f} Hz outside 49.5–50.5 Hz band",
            }
        )

    daytime = meter_df.between_time("09:00", "16:00")
    low_pf = daytime[(daytime["pf"].notna()) & (daytime["pf"] < 0.90) & (daytime["actual_kw"] > 100.0)]
    for ts, row in low_pf.iterrows():
        pf_v = float(row["pf"])
        events.append(
            {
                "timestamp": ts.strftime("%Y-%m-%dT%H:%M:%S"),
                "category": "LOW_POWER_FACTOR",
                "severity": "MEDIUM",
                "metric_value": round(pf_v, 3),
                "unit": "PF",
                "detail": f"Daytime PF dropped to {pf_v:.2f} (<0.90) at {row['actual_kw']:.0f} kW",
            }
        )

    v_cols = ["v_r", "v_y", "v_b"]
    if all(c in meter_df.columns for c in v_cols):
        v_df = meter_df[v_cols].dropna()
        if not v_df.empty:
            v_min = v_df.min(axis=1)
            v_max = v_df.max(axis=1)
            v_mean = v_df.mean(axis=1).replace(0, np.nan)
            imb_pct = ((v_max - v_min) / v_mean) * 100.0
            sags = v_df[(v_min < 5600.0) | (imb_pct > 5.0)]
            # Sample top/distinct voltage events per hour so table stays readable
            seen_hours: set[str] = set()
            for ts, row in sags.iterrows():
                hr_key = ts.strftime("%Y-%m-%dT%H")
                if hr_key in seen_hours:
                    continue
                seen_hours.add(hr_key)
                vmin_v = float(row.min())
                imb_v = float(imb_pct.loc[ts])
                events.append(
                    {
                        "timestamp": ts.strftime("%Y-%m-%dT%H:%M:%S"),
                        "category": "VOLTAGE_IMBALANCE_OR_SAG",
                        "severity": "HIGH" if vmin_v < 5000.0 or imb_v > 10.0 else "MEDIUM",
                        "metric_value": round(vmin_v, 1),
                        "unit": "V",
                        "detail": f"Phase V min {vmin_v:.0f} V · phase spread {imb_v:.1f}%",
                    }
                )
    return events


def _compute_meter_reconciliation(
    main_df: pd.DataFrame,
    check_df: pd.DataFrame,
) -> list[dict]:
    """Compare daily ABT_Main Meter vs ABT_Check Meter export kWh (flag >0.5% drift)."""
    if check_df.empty:
        return []
    m_daily = main_df.groupby(main_df.index.date)["interval_kwh"].sum()
    c_daily = check_df.groupby(check_df.index.date)["interval_kwh"].sum()
    rows: list[dict] = []
    for d in sorted(set(m_daily.index).intersection(c_daily.index)):
        mk = round(float(m_daily.loc[d]), 1)
        ck = round(float(c_daily.loc[d]), 1)
        drift_kwh = round(mk - ck, 1)
        denom = max(1.0, ck) if mk > 100.0 or ck > 100.0 else 0.0
        drift_pct = round((drift_kwh / denom) * 100.0, 2) if denom > 0 else 0.0
        flagged = 1 if (mk > 100.0 and abs(drift_pct) > 0.5) else 0
        rows.append(
            {
                "date": d.isoformat(),
                "main_export_kwh": mk,
                "check_export_kwh": ck,
                "drift_kwh": drift_kwh,
                "drift_pct": drift_pct,
                "flagged": flagged,
            }
        )
    return rows


def ingest_workbooks(
    site_id: str,
    sources: list[Any],
    user_id: int | None = None,
) -> dict:
    """Parse Solar LogIQ workbooks, classify weather/PQ/gaps/candidates, and store in SQLite."""
    init_db()
    meter_5m, check_5m, parse_meta = parse_workbooks(sources)
    start_dt = meter_5m.index.min()
    end_dt = meter_5m.index.max()
    step_min = float(parse_meta["step_minutes"])

    # Hourly generation energy/power
    hourly_kwh = meter_5m["interval_kwh"].resample("1h").sum().fillna(0.0)
    hourly_meter = pd.DataFrame(
        {
            "actual_kw": hourly_kwh,
            "actual_kwh": hourly_kwh,
            "n_samples": meter_5m["actual_kw"].resample("1h").count(),
        }
    )

    day_meta, gap_events = _classify_intraday_weather(meter_5m, step_min)
    pq_events = _extract_grid_pq_events(meter_5m) + gap_events
    recon_rows = _compute_meter_reconciliation(meter_5m, check_5m)

    df_weather, weather_src = _fetch_historical_open_meteo(
        LAT,
        LON,
        start_dt.strftime("%Y-%m-%d"),
        end_dt.strftime("%Y-%m-%d"),
    )
    df_weather = df_weather.copy()

    loc_cs = Location(latitude=LAT, longitude=LON, tz="Asia/Kolkata", altitude=ALTITUDE_M)
    cs_all = loc_cs.get_clearsky(df_weather.index.tz_localize("Asia/Kolkata"), model="ineichen", linke_turbidity=2.9)
    daily_max_ghi = df_weather["shortwave_radiation"].groupby(df_weather.index.date).transform("max")
    missing_irrad_mask = daily_max_ghi < 50.0
    if missing_irrad_mask.any():
        df_weather.loc[missing_irrad_mask, "shortwave_radiation"] = cs_all["ghi"].to_numpy()[missing_irrad_mask]
        df_weather.loc[missing_irrad_mask, "direct_normal_irradiance"] = cs_all["dni"].to_numpy()[missing_irrad_mask]
        df_weather.loc[missing_irrad_mask, "diffuse_radiation"] = cs_all["dhi"].to_numpy()[missing_irrad_mask]

    clean_base_ac = compute_pvlib_clean_twin(df_weather)
    df_weather["expected_clean_kw"] = np.where(
        df_weather["shortwave_radiation"] >= 10.0, clean_base_ac, 0.0
    )

    conn = get_db_conn()
    plant = _get_or_create_plant(conn, site_id, CITY)
    if user_id is not None and plant["user_id"] is None:
        conn.execute("UPDATE plants SET user_id = ? WHERE plant_id = ?", (user_id, site_id))
    base_pr = float(plant["clean_baseline_pr"] or 0.86)
    comm_year = int(plant["commissioning_year"] or 2026)
    effective_pr = compute_effective_clean_baseline_pr(base_pr, comm_year)
    wash_cost_inr = float(plant["wash_cost_inr"] or 15000.0)

    # Preserve confirmed washes; seed Oct 25 and Dec 19 only if absent
    conn.execute("DELETE FROM cleaning_events WHERE site_id = ? AND notes LIKE '%Manual water rinse%'", (site_id,))
    conn.execute("DELETE FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-12-18%'", (site_id,))
    has_oct = conn.execute(
        "SELECT 1 FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-10-25%' LIMIT 1",
        (site_id,),
    ).fetchone()
    if not has_oct:
        conn.execute(
            "INSERT INTO cleaning_events (site_id, cleaned_at, notes) VALUES (?, ?, ?)",
            (site_id, "2026-10-25T18:00:00", "Field array wash — 3MW real site (Jodhpur)"),
        )
    has_dec = conn.execute(
        "SELECT 1 FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-12-19%' LIMIT 1",
        (site_id,),
    ).fetchone()
    if not has_dec:
        conn.execute(
            "INSERT INTO cleaning_events (site_id, cleaned_at, notes) VALUES (?, ?, ?)",
            (site_id, CONFIRMED_WASH_ISO, CONFIRMED_WASH_NOTES),
        )

    confirmed_wash_dates: set[date] = set()
    for cr in conn.execute("SELECT cleaned_at FROM cleaning_events WHERE site_id = ?", (site_id,)).fetchall():
        try:
            confirmed_wash_dates.add(datetime.fromisoformat(str(cr["cleaned_at"])[:19]).date())
        except ValueError:
            pass

    joined = df_weather.join(hourly_meter, how="inner")
    joined = joined[joined.index <= end_dt].copy()
    joined["date"] = joined.index.date
    joined["clean_scaled_kw"] = joined["expected_clean_kw"] * SYSTEM_SCALE * effective_pr

    daily_records = []
    for day_date, grp in joined.groupby("date"):
        meta_d = day_meta.get(day_date, {})
        tag = str(meta_d.get("weather_tag", "Clear"))
        incomplete_day = tag == "Incomplete"
        overcast_day = tag == "Overcast"

        valid = grp[
            (grp["shortwave_radiation"] >= 150.0)
            & (grp["clean_scaled_kw"] > 50.0)
            & (grp["actual_kw"] >= 0.15 * grp["clean_scaled_kw"])
        ]
        n_valid = int(len(valid))
        v_act = float(valid["actual_kw"].sum())
        v_clean = float(valid["clean_scaled_kw"].sum())
        rain_mm = float(grp["precipitation"].sum())
        pm10_mean = float(grp["pm10"].mean())
        raw_loss = (
            float(np.clip(1.0 - (v_act / v_clean), 0.0, 0.50))
            if (v_clean > 0 and not incomplete_day)
            else np.nan
        )
        clear_ok = (not incomplete_day) and (not overcast_day) and (n_valid >= 6)
        daily_records.append(
            {
                "date": day_date,
                "n_valid": n_valid,
                "incomplete": incomplete_day,
                "clear_ok": clear_ok,
                "weather_tag": tag,
                "rain": rain_mm,
                "pm10": pm10_mean,
                "raw_loss": raw_loss,
            }
        )

    daily_df = pd.DataFrame(daily_records).sort_values("date").reset_index(drop=True)
    daily_df["clean_obs"] = np.where(daily_df["clear_ok"], daily_df["raw_loss"], np.nan)

    latest_wash_date = max(confirmed_wash_dates) if confirmed_wash_dates else CONFIRMED_WASH_DATE
    pre_mask = daily_df["date"] < latest_wash_date
    if pre_mask.any():
        pre_med = daily_df.loc[pre_mask, "clean_obs"].rolling(5, min_periods=1).median().ffill().fillna(0.01)
        pre_ewm = pre_med.ewm(alpha=0.35, adjust=False).mean()
        daily_df.loc[pre_mask, "med5"] = pre_med
        daily_df.loc[pre_mask, "ewm5"] = pre_ewm

    daily_loss_map: dict[date, float] = {}
    raw_loss_map: dict[date, float | None] = {}
    incomplete_dates: set[date] = set()
    cur_loss = float(daily_df.loc[pre_mask, "med5"].iloc[0]) if pre_mask.any() else 0.01
    last_valid_daily_loss = cur_loss
    post_wash_obs: list[float] = []

    for _, dr in daily_df.iterrows():
        d_key = dr["date"]
        if bool(dr["incomplete"]):
            incomplete_dates.add(d_key)

        if d_key in confirmed_wash_dates and d_key >= date(2026, 11, 1):
            cur_loss = 0.002
            post_wash_obs = [0.002]
        elif d_key > latest_wash_date:
            pm_drift = 0.0012 if dr["pm10"] >= 45.0 else 0.0008
            if dr["rain"] >= 2.0:
                cur_loss = 0.002
                post_wash_obs = [0.002]
            elif bool(dr["clear_ok"]) and not pd.isna(dr["clean_obs"]):
                post_wash_obs.append(float(dr["clean_obs"]))
                med_post = float(np.median(post_wash_obs[-5:]))
                ewm_post = 0.80 * cur_loss + 0.20 * med_post
                cur_loss = min(0.50, max(cur_loss + pm_drift, ewm_post))
            else:
                cur_loss = min(0.50, cur_loss + pm_drift)
        else:
            if dr["rain"] >= 2.0:
                cur_loss = 0.002
            elif bool(dr["clear_ok"]) and pd.notna(dr.get("med5")) and (cur_loss - float(dr["med5"]) > 0.05):
                cur_loss = max(0.002, float(dr["ewm5"]))
            else:
                pm_drift = 0.0012 if dr["pm10"] >= 45.0 else 0.0008
                ewm_val = float(dr["ewm5"]) if pd.notna(dr.get("ewm5")) else cur_loss
                cur_loss = min(0.50, max(cur_loss + pm_drift, ewm_val))

        daily_loss_map[d_key] = round(cur_loss, 4)
        raw_loss_map[d_key] = None if pd.isna(dr["raw_loss"]) else round(float(dr["raw_loss"]) * 100.0, 2)
        last_valid_daily_loss = round(cur_loss, 4)

    # Persist daily_weather_tags
    weather_tag_rows = []
    for d_key, m in day_meta.items():
        dr_match = daily_df[daily_df["date"] == d_key]
        clear_ok_flag = 1 if (len(dr_match) and bool(dr_match.iloc[0]["clear_ok"])) else 0
        weather_tag_rows.append(
            (
                site_id,
                m["date"],
                m["weather_tag"],
                clear_ok_flag,
                1 if m["incomplete"] else 0,
                m["day_samples"],
                m["total_samples"],
                m["expected_samples"],
                m["export_kwh"],
                m["register_kwh"],
                m["reg_gap_kwh"],
                m["morn_ratio"],
                m["mid_ratio"],
                m["mean_delta_p_kw"],
                m["aft_drops"],
                m["peak_kw"],
            )
        )
    conn.executemany(
        """
        INSERT OR REPLACE INTO daily_weather_tags (
            site_id, date, weather_tag, clear_ok, incomplete, day_samples, total_samples,
            expected_samples, export_kwh, register_kwh, reg_gap_kwh, morn_ratio, mid_ratio,
            mean_delta_p_kw, aft_drops, peak_kw
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        weather_tag_rows,
    )

    # Persist meter_reconciliation
    if recon_rows:
        conn.executemany(
            """
            INSERT OR REPLACE INTO meter_reconciliation (
                site_id, date, main_export_kwh, check_export_kwh, drift_kwh, drift_pct, flagged
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    site_id,
                    r["date"],
                    r["main_export_kwh"],
                    r["check_export_kwh"],
                    r["drift_kwh"],
                    r["drift_pct"],
                    r["flagged"],
                )
                for r in recon_rows
            ],
        )

    # Persist grid_pq_events across ingested date range cleanly without duplicates
    if pq_events:
        min_ts = start_dt.strftime("%Y-%m-%dT00:00:00")
        max_ts = end_dt.strftime("%Y-%m-%dT23:59:59")
        conn.execute(
            "DELETE FROM grid_pq_events WHERE site_id = ? AND timestamp >= ? AND timestamp <= ?",
            (site_id, min_ts, max_ts),
        )
        conn.executemany(
            """
            INSERT INTO grid_pq_events (
                site_id, timestamp, category, severity, metric_value, unit, detail
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (site_id, ev["timestamp"], ev["category"], ev["severity"], ev["metric_value"], ev["unit"], ev["detail"])
                for ev in pq_events
            ],
        )

    # Scan Auto Wash-Candidate step jumps (>+5% drop in raw soiling over previous valid day with 0mm rain)
    non_inc = daily_df[(~daily_df["incomplete"]) & (daily_df["raw_loss"].notna())].reset_index(drop=True)
    for i in range(1, len(non_inc)):
        prev_r = non_inc.iloc[i - 1]
        curr_r = non_inc.iloc[i]
        # Positive jump = raw loss dropped significantly (array became cleaner) with <1 mm rain
        jump_pct = round((float(prev_r["raw_loss"]) - float(curr_r["raw_loss"])) * 100.0, 2)
        if jump_pct > 5.0 and float(curr_r["rain"]) < 1.0:
            c_date_str = curr_r["date"].isoformat()
            p_date_str = prev_r["date"].isoformat()
            init_status = "CONFIRMED" if curr_r["date"] in confirmed_wash_dates else "PENDING"
            conn.execute(
                """
                INSERT OR IGNORE INTO wash_candidates (
                    site_id, candidate_date, prev_date, jump_pct, rain_mm, status
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (site_id, c_date_str, p_date_str, jump_pct, round(float(curr_r["rain"]), 1), init_status),
            )

    # Insert/upsert hourly telemetry without deleting existing settings or outside dates
    existing_ts = {
        r[0]
        for r in conn.execute("SELECT timestamp FROM telemetry WHERE site_id = ?", (site_id,)).fetchall()
    }
    rows_to_insert = []
    valid_ratios: list[float] = []
    latest_ts_iso = end_dt.strftime("%Y-%m-%dT%H:00:00")
    latest_valid_loss = last_valid_daily_loss

    for ts, r in joined.iterrows():
        ts_iso = ts.strftime("%Y-%m-%dT%H:%M:%S")
        ghi = round(float(r["shortwave_radiation"]), 1)
        clean_unit_kw = round(float(r["expected_clean_kw"]), 4)
        meas_unit_kw = round(float(r["actual_kw"]) / SYSTEM_SCALE, 4)
        clean_eff_unit = clean_unit_kw * effective_pr

        if ghi < 150.0 or clean_eff_unit <= 0.05:
            qflag = "NIGHT_IDLE"
            est_loss = daily_loss_map.get(ts.date(), latest_valid_loss)
        elif ts.date() in incomplete_dates:
            qflag = "INCOMPLETE_DATA"
            est_loss = daily_loss_map.get(ts.date(), latest_valid_loss)
        elif meas_unit_kw < 0.15 * clean_eff_unit:
            qflag = "GRID_TRIP_OR_CURTAILMENT"
            est_loss = daily_loss_map.get(ts.date(), latest_valid_loss)
        else:
            ratio = meas_unit_kw / clean_eff_unit
            if len(valid_ratios) >= 3:
                med = float(np.median(valid_ratios[-3:]))
                if ratio < 0.75 * med:
                    qflag = "CLOUD_TRANSIENT"
                    est_loss = daily_loss_map.get(ts.date(), latest_valid_loss)
                else:
                    qflag = "VALID"
                    valid_ratios.append(ratio)
                    est_loss = daily_loss_map.get(ts.date(), round(float(np.clip(1.0 - ratio, 0.0, 0.50)), 4))
                    latest_valid_loss = est_loss
            else:
                qflag = "VALID"
                valid_ratios.append(ratio)
                est_loss = daily_loss_map.get(ts.date(), round(float(np.clip(1.0 - ratio, 0.0, 0.50)), 4))
                latest_valid_loss = est_loss

        pm10_val = round(float(r["pm10"]), 2)
        pm25_val = round(float(r["pm2_5"]), 2)
        rows_to_insert.append(
            (
                site_id,
                CITY,
                ts_iso,
                meas_unit_kw,
                clean_unit_kw,
                ghi,
                round(float(r["temperature_2m"]), 2),
                round(float(r["relative_humidity_2m"]), 2),
                round(float(r["wind_speed_10m"]), 2),
                round(float(r["precipitation"]), 2),
                pm10_val,
                round(max(0.0, pm10_val - pm25_val), 2),
                est_loss,
                qflag,
                wash_cost_inr,
            )
        )
        latest_ts_iso = ts_iso

    new_rows_added = sum(1 for row in rows_to_insert if row[2] not in existing_ts)
    db_duplicates_skipped = len(rows_to_insert) - new_rows_added

    conn.executemany(
        """
        INSERT OR REPLACE INTO telemetry (
            site_id, city, timestamp, measured_power_kw, expected_clean_kw,
            measured_ghi, ambient_temp_c, relative_humidity_pct, wind_speed_kmh,
            precipitation_mm, pm10_ugm3, dust_ugm3, estimated_soiling_loss, quality_flag,
            wash_cost_inr
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        rows_to_insert,
    )
    conn.execute("DELETE FROM inverter_telemetry WHERE site_id = ?", (site_id,))

    days_since_wash = _days_since_last_wash(conn, site_id, latest_ts_iso)
    conn.execute(
        """
        UPDATE plants
        SET ac_capacity_kw = ?,
            current_soiling_loss_pct = ?,
            days_since_last_wash = ?,
            last_wash_at = COALESCE(last_wash_at, ?),
            recalibrate_on_next_clean = 0,
            updated_at = ?
        WHERE plant_id = ?
        """,
        (AC_CAPACITY_KW, round(latest_valid_loss * 100.0, 2), days_since_wash, latest_wash_date.isoformat() + "T18:00:00", latest_ts_iso, site_id),
    )
    # Sync confirmed wash timestamp onto plants if latest_wash_date > stored last_wash_at
    conn.execute(
        "UPDATE plants SET last_wash_at = ? WHERE plant_id = ? AND (last_wash_at IS NULL OR last_wash_at < ?)",
        (latest_wash_date.isoformat() + "T18:00:00", site_id, latest_wash_date.isoformat() + "T18:00:00"),
    )
    conn.commit()

    candidates = [
        dict(r)
        for r in conn.execute(
            "SELECT candidate_date, prev_date, jump_pct, rain_mm, status FROM wash_candidates WHERE site_id = ? ORDER BY candidate_date DESC",
            (site_id,),
        ).fetchall()
    ]
    conn.close()

    flagged_days = [
        m
        for m in day_meta.values()
        if m["weather_tag"] in ("Incomplete", "Overcast", "Partly Cloudy", "Morning Haze") or m["reg_gap_kwh"] > 0
    ]

    return {
        "status": "ingested",
        "site_id": site_id,
        "files_parsed": parse_meta["files_parsed"],
        "weather_source": weather_src,
        "date_range": {"start": start_dt.strftime("%Y-%m-%d %H:%M"), "end": end_dt.strftime("%Y-%m-%d %H:%M")},
        "total_5m_rows": len(meter_5m),
        "hourly_rows_stored": len(rows_to_insert),
        "new_rows_added": new_rows_added,
        "duplicates_skipped": parse_meta["duplicates_skipped"] + db_duplicates_skipped,
        "latest_soiling_pct": round(latest_valid_loss * 100.0, 2),
        "days_since_wash": days_since_wash,
        "weather_tags": list(day_meta.values()),
        "flagged_days": flagged_days,
        "meter_reconciliation_flagged_days": sum(1 for r in recon_rows if r["flagged"]),
        "grid_pq_events_count": len(pq_events),
        "wash_candidates": candidates,
        "daily_df": daily_df,
        "daily_loss_map": daily_loss_map,
        "raw_loss_map": raw_loss_map,
    }


def main() -> None:
    res = ingest_workbooks(SITE_ID, SITE_FILES)
    print(f"Weather source: {res['weather_source']} | Files: {res['files_parsed']}")
    print(f"Range: {res['date_range']['start']} -> {res['date_range']['end']} | 5-min rows: {res['total_5m_rows']:,} | Hourly stored: {res['hourly_rows_stored']:,}")
    print(f"Latest soiling: {res['latest_soiling_pct']}% | Days since wash: {res['days_since_wash']}")
    print("Dec 12-21 Weather Classifier Tags & Smoothed Soiling:")
    for tag in res["weather_tags"]:
        if tag["date"] >= "2026-12-12":
            d_dt = datetime.strptime(tag["date"], "%Y-%m-%d").date()
            print(
                f"  {tag['date']} | tag={tag['weather_tag']:13s} | morn={tag['morn_ratio']} mid={tag['mid_ratio']} |dP|={tag['mean_delta_p_kw']} drops={tag['aft_drops']} | smoothed={round(res['daily_loss_map'][d_dt]*100,2)}%"
            )
    print(f"Wash candidates detected ({len(res['wash_candidates'])}):", res["wash_candidates"])
    print(f"Meter flagged days: {res['meter_reconciliation_flagged_days']} | Grid PQ & gap events: {res['grid_pq_events_count']}")


if __name__ == "__main__":
    main()
