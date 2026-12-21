"""
Ingest real MS Mehriya Green Energy (Jodhpur) 5-minute ABT_Main Meter exports
(November & December 2026) into data/soiling_telemetry.db and pair them with
Open-Meteo weather/irradiance + pvlib Clean-Sky Twin (3,000 kWp DC / 2,520 kW AC).

Usage:
  python src/ingest_real_data.py
"""
from __future__ import annotations

import os
import sys
from datetime import date, datetime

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

DC_CAPACITY_KWP = 3000.0  # Physical PV DC array size (3,000 kWp DC -> 5.0 kWp/unit)
AC_CAPACITY_KW = 2520.0   # Portal AC/rated capacity (2,520 kW AC -> 4.37 kWh/kW Dec benchmark)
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
    date(2026, 12, 12),  # Partial afternoon telemetry (84 of 97 daytime intervals)
    date(2026, 12, 13),  # Partial afternoon telemetry (87 of 97 daytime intervals)
}


def load_abt_main_meter(files: list[str]) -> pd.DataFrame:
    """Load 5-minute ABT_Main Meter exports, deduplicate, and parse IST timestamps."""
    frames = []
    for path in files:
        if not os.path.exists(path):
            raise FileNotFoundError(f"Missing export file: {path}")
        df = pd.read_excel(path, sheet_name="ABT_Main Meter", header=1)
        frames.append(df)

    raw = pd.concat(frames, ignore_index=True)
    ts_col = "Timestamp (DD-MM-YYYY HH:MM:SS)"
    raw["timestamp_ist"] = pd.to_datetime(
        raw[ts_col].astype(str).str.strip(),
        format="%d-%m-%Y %H:%M:%S",
        errors="coerce",
    )
    raw = raw.dropna(subset=["timestamp_ist"]).copy()
    raw = raw.drop_duplicates(subset=["timestamp_ist"], keep="last").sort_values("timestamp_ist")

    # ABT meter exports power as negative Active Power (kW) during solar export
    pwr = pd.to_numeric(raw["Active Power (kW)"], errors="coerce").fillna(0.0)
    raw["actual_kw"] = pwr.where(pwr >= 0.0, pwr.abs()).where(pwr < 0.0, 0.0).clip(lower=0.0, upper=AC_CAPACITY_KW * 1.05)
    raw["export_kwh_reg"] = pd.to_numeric(raw["Active Energy Export (kWh)"], errors="coerce")
    raw["interval_kwh"] = raw["actual_kw"] * (5.0 / 60.0)
    return raw.set_index("timestamp_ist")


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


def main() -> None:
    init_db()
    meter_5m = load_abt_main_meter(SITE_FILES)
    start_dt = meter_5m.index.min()
    end_dt = meter_5m.index.max()

    # Resample 5-min readings to hourly energy (kWh == mean kW over 1h) so totals match portal reports
    hourly_kwh = meter_5m["interval_kwh"].resample("1h").sum().fillna(0.0)
    hourly_meter = pd.DataFrame(
        {
            "actual_kw": hourly_kwh,
            "actual_kwh": hourly_kwh,
            "n_samples": meter_5m["actual_kw"].resample("1h").count(),
        }
    )

    df_weather, weather_src = _fetch_historical_open_meteo(
        LAT,
        LON,
        start_dt.strftime("%Y-%m-%d"),
        end_dt.strftime("%Y-%m-%d"),
    )
    df_weather = df_weather.copy()

    # Guard against trailing Open-Meteo lag days where GHI was forward-filled to 0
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
    plant = _get_or_create_plant(conn, SITE_ID, CITY)
    base_pr = float(plant["clean_baseline_pr"] or 0.86)
    comm_year = int(plant["commissioning_year"] or 2026)
    effective_pr = compute_effective_clean_baseline_pr(base_pr, comm_year)
    wash_cost_inr = float(plant["wash_cost_inr"] or 15000.0)

    joined = df_weather.join(hourly_meter, how="inner")
    joined = joined[joined.index <= end_dt].copy()

    # Reconcile confirmed wash log: preserve initial Oct 25 wash + confirmed Dec 19 wash,
    # removing any temporary test wash rows so days-since-wash anchors to Dec 19.
    conn.execute("DELETE FROM cleaning_events WHERE site_id = ? AND notes LIKE '%Manual water rinse%'", (SITE_ID,))
    conn.execute("DELETE FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-12-18%'", (SITE_ID,))
    has_oct_wash = conn.execute(
        "SELECT 1 FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-10-25%' LIMIT 1",
        (SITE_ID,),
    ).fetchone()
    if not has_oct_wash:
        conn.execute(
            "INSERT INTO cleaning_events (site_id, cleaned_at, notes) VALUES (?, ?, ?)",
            (SITE_ID, "2026-10-25T18:00:00", "Field array wash — 3MW real site (Jodhpur)"),
        )
    has_dec_wash = conn.execute(
        "SELECT 1 FROM cleaning_events WHERE site_id = ? AND cleaned_at LIKE '2026-12-19%' LIMIT 1",
        (SITE_ID,),
    ).fetchone()
    if not has_dec_wash:
        conn.execute(
            "INSERT INTO cleaning_events (site_id, cleaned_at, notes) VALUES (?, ?, ?)",
            (SITE_ID, CONFIRMED_WASH_ISO, CONFIRMED_WASH_NOTES),
        )

    # Check 5-min daytime interval completeness (09:00-17:00 IST, 97 intervals/day)
    day_5m_counts = (
        meter_5m.between_time("09:00", "17:00")["actual_kw"]
        .groupby(lambda ts: ts.date())
        .count()
        .to_dict()
    )

    # Daily energy-weighted soiling loss across VALID daytime hours (GHI >= 150)
    # Exclude incomplete/corrupted days (2026-11-03, 2026-11-04, 2026-12-12, 2026-12-13)
    # and heavy cloud days (2026-12-20), smooth within each wash epoch, and reset cleanly
    # on confirmed wash (2026-12-19).
    joined["date"] = joined.index.date
    joined["clean_scaled_kw"] = joined["expected_clean_kw"] * SYSTEM_SCALE * effective_pr

    daily_records = []
    for day_date, grp in joined.groupby("date"):
        day_5m_n = int(day_5m_counts.get(day_date, 0))
        incomplete_day = (day_date in KNOWN_INCOMPLETE_DATES) or (day_5m_n < 95)
        valid = grp[
            (grp["shortwave_radiation"] >= 150.0)
            & (grp["clean_scaled_kw"] > 50.0)
            & (grp["actual_kw"] >= 0.15 * grp["clean_scaled_kw"])
        ]
        n_valid = int(len(valid))
        max_ghi = float(grp["shortwave_radiation"].max())
        v_act = float(valid["actual_kw"].sum())
        v_clean = float(valid["clean_scaled_kw"].sum())
        rain_mm = float(grp["precipitation"].sum())
        pm10_mean = float(grp["pm10"].mean())
        raw_loss = float(np.clip(1.0 - (v_act / v_clean), 0.0, 0.50)) if (v_clean > 0 and not incomplete_day) else np.nan
        daily_records.append(
            {
                "date": day_date,
                "n_valid": n_valid,
                "day_5m_n": day_5m_n,
                "incomplete": incomplete_day,
                "max_ghi": max_ghi,
                "v_clean": v_clean,
                "rain": rain_mm,
                "pm10": pm10_mean,
                "raw_loss": raw_loss,
            }
        )

    daily_df = pd.DataFrame(daily_records).sort_values("date").reset_index(drop=True)
    daily_df["p90_clean"] = daily_df["v_clean"].rolling(15, min_periods=1, center=True).quantile(0.9)
    daily_df["clear_ok"] = (
        (~daily_df["incomplete"])
        & (daily_df["n_valid"] >= 6)
        & (daily_df["max_ghi"] >= 605.0)
        & (daily_df["v_clean"] >= 0.90 * daily_df["p90_clean"])
    )
    daily_df["clean_obs"] = np.where(daily_df["clear_ok"], daily_df["raw_loss"], np.nan)

    # Smooth independently within wash epochs (pre-wash < Dec 19 vs post-wash >= Dec 19)
    # so pre-wash cumulative dust never bleeds into the post-wash trajectory.
    daily_loss_map: dict = {}
    raw_loss_map: dict = {}
    clear_ok_map: dict = {}
    incomplete_dates: set = set()
    cur_loss = 0.01
    last_valid_daily_loss = 0.01
    post_wash_obs: list[float] = []

    pre_mask = daily_df["date"] < CONFIRMED_WASH_DATE
    if pre_mask.any():
        pre_med = daily_df.loc[pre_mask, "clean_obs"].rolling(5, min_periods=1).median().ffill().fillna(0.01)
        pre_ewm = pre_med.ewm(alpha=0.35, adjust=False).mean()
        daily_df.loc[pre_mask, "med5"] = pre_med
        daily_df.loc[pre_mask, "ewm5"] = pre_ewm
        cur_loss = float(pre_med.iloc[0])

    for _, dr in daily_df.iterrows():
        d_key = dr["date"]
        if bool(dr["incomplete"]):
            incomplete_dates.add(d_key)

        if d_key == CONFIRMED_WASH_DATE:
            # Confirmed Dec 18-19 panel wash resets post-wash soiling baseline to clean (0.20%)
            cur_loss = 0.002
            post_wash_obs = [0.002]
        elif d_key > CONFIRMED_WASH_DATE:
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
                # Overcast / incomplete day (e.g. heavy-cloud Dec 20): never distort baseline
                cur_loss = min(0.50, cur_loss + pm_drift)
        else:
            if dr["rain"] >= 2.0:
                cur_loss = 0.002
            elif bool(dr["clear_ok"]) and (cur_loss - float(dr["med5"]) > 0.05):
                cur_loss = max(0.002, float(dr["ewm5"]))
            else:
                pm_drift = 0.0012 if dr["pm10"] >= 45.0 else 0.0008
                ewm_val = float(dr["ewm5"]) if pd.notna(dr.get("ewm5")) else cur_loss
                cur_loss = min(0.50, max(cur_loss + pm_drift, ewm_val))

        daily_loss_map[d_key] = round(cur_loss, 4)
        raw_loss_map[d_key] = None if pd.isna(dr["raw_loss"]) else round(float(dr["raw_loss"]) * 100.0, 2)
        clear_ok_map[d_key] = bool(dr["clear_ok"])
        last_valid_daily_loss = round(cur_loss, 4)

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
                SITE_ID,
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

    conn.execute("DELETE FROM telemetry WHERE site_id = ?", (SITE_ID,))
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
    # Clear stale inverter telemetry so it re-seeds cleanly at the new real plant date
    conn.execute("DELETE FROM inverter_telemetry WHERE site_id = ?", (SITE_ID,))

    days_since_wash = _days_since_last_wash(conn, SITE_ID, latest_ts_iso)
    conn.execute(
        """
        UPDATE plants
        SET ac_capacity_kw = ?,
            current_soiling_loss_pct = ?,
            days_since_last_wash = ?,
            last_wash_at = ?,
            recalibrate_on_next_clean = 0,
            updated_at = ?
        WHERE plant_id = ?
        """,
        (AC_CAPACITY_KW, round(latest_valid_loss * 100.0, 2), days_since_wash, CONFIRMED_WASH_ISO, latest_ts_iso, SITE_ID),
    )
    conn.commit()
    conn.close()

    daily_kwh = meter_5m["interval_kwh"].groupby(meter_5m.index.date).sum().round(1)
    nov_mask = joined.index < pd.Timestamp("2026-12-01")
    dec_mask = joined.index >= pd.Timestamp("2026-12-01")
    nov_kwh = float(joined.loc[nov_mask, "actual_kwh"].sum())
    dec_kwh = float(joined.loc[dec_mask, "actual_kwh"].sum())
    nov_clean = float((joined.loc[nov_mask, "expected_clean_kw"] * SYSTEM_SCALE).sum())
    dec_clean = float((joined.loc[dec_mask, "expected_clean_kw"] * SYSTEM_SCALE).sum())
    nov_days = int(joined.loc[nov_mask].index.normalize().nunique())
    dec_days = int(joined.loc[dec_mask].index.normalize().nunique())
    dec_5m_slice = meter_5m.loc["2026-12-01":]
    dec_reg_kwh = float(dec_5m_slice["export_kwh_reg"].max() - dec_5m_slice["export_kwh_reg"].min())

    print(f"Weather source: {weather_src} | Rated capacity: {AC_CAPACITY_KW:,.0f} kW AC")
    print(f"Ingested 5-min meter rows: {len(meter_5m):,} ({start_dt} -> {end_dt} IST)")
    print(f"Peak positive export power (converted from negative ABT export): {meter_5m['actual_kw'].max():,.1f} kW")
    print(f"Stored hourly telemetry rows: {len(rows_to_insert):,} (latest={latest_ts_iso})")
    print(f"Latest real soiling loss: {round(latest_valid_loss * 100.0, 2)}% | Days since wash: {days_since_wash}")
    print(
        f"Nov 1-30 ({nov_days}d): sum={nov_kwh:,.1f} kWh | Specific Energy={nov_kwh / nov_days / AC_CAPACITY_KW:.2f} kWh/kW/day | PR={(nov_kwh / nov_clean * 100):.2f}%"
    )
    print(
        f"Dec 1-21 ({dec_days}d): hourly_sum={dec_kwh:,.1f} kWh | register_diff={dec_reg_kwh:,.1f} kWh | Specific Energy={dec_reg_kwh / dec_days / AC_CAPACITY_KW:.2f} kWh/kW/day | PR={(dec_kwh / dec_clean * 100):.2f}%"
    )
    print("Dec 13-21 raw vs smoothed soiling (%):")
    for _, dr in daily_df[daily_df["date"] >= datetime(2026, 12, 13).date()].iterrows():
        dk = dr["date"]
        print(
            f"  {dk}: clear_ok={clear_ok_map[dk]} raw={raw_loss_map[dk]}% -> smoothed={round(daily_loss_map[dk] * 100.0, 2)}%"
        )
    print("Sample Nov 2026 daily kWh:")
    for d_str in ("2026-11-01", "2026-11-11", "2026-11-25", "2026-11-30"):
        d_key = datetime.strptime(d_str, "%Y-%m-%d").date()
        if d_key in daily_kwh.index:
            print(f"  {d_str}: {daily_kwh[d_key]:,.1f} kWh ({daily_kwh[d_key] / AC_CAPACITY_KW:.2f} kWh/kW)")
    print("Sample Dec 2026 daily kWh:")
    for d_str in ("2026-12-01", "2026-12-12", "2026-12-18", "2026-12-20", "2026-12-21"):
        d_key = datetime.strptime(d_str, "%Y-%m-%d").date()
        if d_key in daily_kwh.index:
            print(f"  {d_str}: {daily_kwh[d_key]:,.1f} kWh ({daily_kwh[d_key] / AC_CAPACITY_KW:.2f} kWh/kW)")


if __name__ == "__main__":
    main()
