"""Versioned macro expansion score (v3: institutional 3-axis model).

v3 keeps a transparent 0–100 headline score (50 = neutral) while addressing the
distortion modes found in v2:

1. **Coincident-led weighting aligned with Conference Board CEI/LEI & Goldman CAI**:
   * Axis 1 (`domestic_activity`, 65%): coincident domestic growth (53%) + housing (12%),
     bringing in retail sales, non-manufacturing PMI and survey unemployment so
     domestic demand is measured rather than proxied solely by annual GDP & industry.
   * Axis 2 (`policy_credit`, 20%): leading/counter-cyclical credit (14%, including
     real lending rate) + fiscal impulse (6%). Because China's policy credit is
     counter-cyclical, capping its headline weight at 20% and surfacing the three
     axes explicitly prevents policy easing/tightening from masking real activity.
   * Axis 3 (`external_price`, 15%): external demand (10%) + directional price
     temperature (5%, distinguishing deflationary chill from overheating).
2. **Smooth sigmoid & causal rolling robust Z-scores**:
   Replaces hard-clipped linear ranges (which pinned external demand at 100 and
   drifted M2-M1 spread's neutral point to +4pp). Time-varying trend series use a
   strictly causal 60-month rolling median / MAD z-score -> sigmoid.
3. **Decoupled reliability vs. divergence**:
   ``data_reliability`` measures coverage and freshness purely; ``divergence``
   measures cross-pillar dispersion explicitly; ``price_regime`` names deflation vs.
   reflation vs. overheating.
"""

from __future__ import annotations

import json
import math
import sqlite3
from datetime import datetime
from typing import Iterable

import numpy as np
import pandas as pd

from analysis.debt_basis import upgrade_legacy_basis
from analysis.real_estate import analyze_real_estate

SCORE_VERSION = "macro-expansion-v3"

COMPONENT_WEIGHTS = {
    "growth": 0.53,
    "housing": 0.12,
    "credit": 0.14,
    "fiscal": 0.06,
    "external": 0.10,
    "price": 0.05,
}

COMPONENT_LABELS = {
    "growth": "实体活动",
    "housing": "房地产",
    "credit": "信用条件",
    "fiscal": "财政姿态",
    "external": "外需",
    "price": "价格温度",
}

AXIS_SPEC = (
    {
        "key": "domestic_activity",
        "label": "国内实体活动",
        "role": "同步基本面",
        "weight": 0.65,
        "components": ("growth", "housing"),
    },
    {
        "key": "policy_credit",
        "label": "政策与信用动能",
        "role": "前瞻逆周期",
        "weight": 0.20,
        "components": ("credit", "fiscal"),
    },
    {
        "key": "external_price",
        "label": "外需与价格环境",
        "role": "外生与物价",
        "weight": 0.15,
        "components": ("external", "price"),
    },
)

# Expected freshness half-life in months. Annual/quarterly/slow series age more
# gently before materially reducing data reliability.
FRESHNESS_HALF_LIFE = {
    "growth": 3.0,
    "housing": 2.0,
    "credit": 2.0,
    "fiscal": 3.0,
    "external": 2.0,
    "price": 2.0,
}


def _clip(value: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, value))


def _scale(value: float | None, low: float, high: float) -> float | None:
    """Linearly map ``low..high`` to ``0..100`` (still used for bounded stress indices)."""
    if value is None or pd.isna(value) or high == low:
        return None
    return _clip((float(value) - low) / (high - low) * 100.0)


def _sigmoid(
    value: float | None,
    center: float,
    half_width: float,
    *,
    invert: bool = False,
) -> float | None:
    """Smooth economic-anchor mapping: ``center`` -> 50, ``±half_width`` -> 73.1 / 26.9."""
    if value is None or pd.isna(value) or half_width <= 0:
        return None
    z = (float(value) - center) / half_width
    if invert:
        z = -z
    z = max(-40.0, min(40.0, z))
    return 100.0 / (1.0 + math.exp(-z))


def _causal_robust_z_sigmoid(
    df: pd.DataFrame,
    col: str,
    *,
    window_months: int = 60,
    min_periods: int = 24,
    invert: bool = False,
    k: float = 0.75,
) -> tuple[float | None, float | None, str | None]:
    """Latest value, strictly causal rolling median/MAD sigmoid score, and as_of date.

    Uses only observations in ``[latest_date - window_months, latest_date]``.
    Returns ``(val, None, as_of)`` if sample count < ``min_periods`` so callers
    can apply a documented anchor fallback on short test/bootstrapped DBs.
    """
    if df.empty or col not in df.columns or "date" not in df.columns:
        return None, None, None
    sub = df[["date", col]].dropna(subset=[col]).copy()
    if sub.empty:
        return None, None, None
    sub["_dt"] = pd.to_datetime(sub["date"], errors="coerce")
    sub = sub.dropna(subset=["_dt"]).sort_values("_dt")
    if sub.empty:
        return None, None, None
    latest_row = sub.iloc[-1]
    latest_val = float(latest_row[col])
    latest_dt = latest_row["_dt"]
    as_of = str(latest_row["date"])[:10]

    cutoff = latest_dt - pd.DateOffset(months=window_months)
    hist = sub.loc[sub["_dt"] >= cutoff, col].astype(float).to_numpy()
    if len(hist) < min_periods:
        return latest_val, None, as_of

    med = float(np.median(hist))
    mad = float(np.median(np.abs(hist - med))) * 1.4826
    scale = mad if mad > 1e-6 else float(np.std(hist))
    if scale <= 1e-6:
        return latest_val, 50.0, as_of
    z = (latest_val - med) / scale
    if invert:
        z = -z
    z = max(-40.0, min(40.0, k * z))
    return latest_val, 100.0 / (1.0 + math.exp(-z)), as_of


def _read_table(db_path: str, table: str) -> pd.DataFrame:
    """Read an optional table without making a missing table fatal."""
    try:
        conn = sqlite3.connect(db_path)
        try:
            frame = pd.read_sql(f"SELECT * FROM {table}", conn)
            return upgrade_legacy_basis(frame, conn) if table == "derived_quarterly" else frame
        finally:
            conn.close()
    except (sqlite3.Error, pd.errors.DatabaseError):
        return pd.DataFrame()


def _latest(df: pd.DataFrame, col: str) -> tuple[float | None, str | None]:
    if df.empty or col not in df.columns:
        return None, None
    rows = df.dropna(subset=[col]).sort_values("date")
    if rows.empty:
        return None, None
    row = rows.iloc[-1]
    return float(row[col]), str(row["date"])[:10]


def _month_gap(latest: str | None, frontier: str | None) -> int | None:
    if not latest or not frontier:
        return None
    try:
        a = datetime.fromisoformat(latest[:7] + "-01")
        b = datetime.fromisoformat(frontier[:7] + "-01")
    except ValueError:
        return None
    return max(0, (b.year - a.year) * 12 + b.month - a.month)


def _avg_parts(parts: Iterable[dict]) -> tuple[float | None, list[dict]]:
    """Weighted availability-aware average for sub-indicators."""
    usable = [p for p in parts if p["score"] is not None]
    if not usable:
        return None, []
    total = sum(float(p["weight"]) for p in usable)
    score = sum(float(p["weight"]) * float(p["score"]) for p in usable) / total
    return score, usable


def _part(
    name: str,
    label: str,
    value,
    score,
    weight: float,
    unit: str,
    as_of: str | None,
) -> dict:
    return {
        "name": name,
        "label": label,
        "value": None if value is None or (isinstance(value, float) and pd.isna(value)) else round(float(value), 3),
        "score": None if score is None else round(float(score), 1),
        "weight": weight,
        "unit": unit,
        "as_of": as_of + "-01" if as_of and len(as_of) == 7 else as_of,
    }


def _component(key: str, parts: list[dict]) -> dict:
    score, usable = _avg_parts(parts)
    weight = COMPONENT_WEIGHTS[key]
    return {
        "key": key,
        "label": COMPONENT_LABELS[key],
        "score": None if score is None else round(score, 1),
        "weight": weight,
        "contribution": None,  # calculated after effective pillar weights are known
        "available": score is not None,
        "parts": parts,
        "as_of": max((p["as_of"] for p in usable if p["as_of"]), default=None),
    }


def _label(score: float | None) -> str:
    if score is None:
        return "数据不足"
    if score < 25:
        return "明显收缩"
    if score < 42:
        return "偏弱"
    if score < 49:
        return "接近中性，略偏弱"
    if score <= 51:
        return "接近中性"
    if score < 55:
        return "接近中性，略偏强"
    if score < 68:
        return "温和扩张"
    if score < 82:
        return "扩张偏强"
    return "强扩张"


def _price_regime(cpi: float | None, ppi: float | None) -> str:
    if cpi is None:
        return "未知"
    if cpi < 0.0 or (cpi < 0.5 and ppi is not None and ppi < 0.0):
        return "通缩压力"
    if cpi < 1.2:
        return "偏冷低通胀"
    if cpi <= 3.0:
        return "温和通胀"
    return "过热压力"


def _price_pressure(cpi: float | None, ppi: float | None) -> float | None:
    parts: list[float] = []
    if cpi is not None:
        parts.append(_clip(abs(cpi - 2.0) * 32.0))
    if cpi is not None and ppi is not None:
        parts.append(_clip(abs(ppi - cpi) * 14.0))
    return sum(parts) / len(parts) if parts else None


def _property_stress(
    new_yoy: float | None,
    used_yoy: float | None,
    breadth: float | None,
) -> float | None:
    parts: list[float] = []
    if new_yoy is not None:
        parts.append(_scale(new_yoy, -5.0, 2.0))
    if used_yoy is not None:
        parts.append(_scale(used_yoy, -8.0, 2.0))
    if breadth is not None:
        parts.append(_clip(breadth * 100.0))
    return 100.0 - (sum(parts) / len(parts)) if parts else None


def _freshness(components: list[dict], frontier: str | None) -> float:
    vals: list[tuple[float, float]] = []
    for comp in components:
        for part in comp["parts"]:
            if part["score"] is None:
                continue
            age = _month_gap(part["as_of"], frontier)
            half_life = FRESHNESS_HALF_LIFE[comp["key"]]
            vals.append(
                (comp["weight"] * part["weight"], 0.5 ** (age / half_life) if age is not None else 0.0)
            )
    if not vals:
        return 0.0
    return sum(w * f for w, f in vals) / sum(w for w, _ in vals)


def _agreement(components: list[dict]) -> float:
    rows = [(c["weight"], c["score"]) for c in components if c["available"] and c["score"] is not None]
    if not rows:
        return 0.0
    mean = sum(w * s for w, s in rows) / sum(w for w, _ in rows)
    variance = sum(w * (s - mean) ** 2 for w, s in rows) / sum(w for w, _ in rows)
    return _clip(1.0 - math.sqrt(variance) / 35.0, 0.0, 1.0)


def _pos_neg(components: list[dict]) -> tuple[list[str], list[str]]:
    usable = [c for c in components if c["available"]]
    positive = sorted((c for c in usable if c["score"] > 52), key=lambda c: c["contribution"], reverse=True)
    negative = sorted((c for c in usable if c["score"] < 48), key=lambda c: c["contribution"])
    pos = [f"{c['label']} {c['score']:.1f}/100" for c in positive[:2]]
    neg = [f"{c['label']} {c['score']:.1f}/100" for c in negative[:2]]
    return pos, neg


def _build_axes(components_by_key: dict[str, dict], avail_weight: float) -> dict[str, dict]:
    axes: dict[str, dict] = {}
    for spec in AXIS_SPEC:
        members = [components_by_key[k] for k in spec["components"] if k in components_by_key]
        avail_members = [c for c in members if c["available"] and c["score"] is not None]
        raw_w = sum(c["weight"] for c in avail_members)
        if avail_members and raw_w > 0 and avail_weight > 0:
            ax_score = round(sum(c["score"] * c["weight"] for c in avail_members) / raw_w, 1)
            ax_contrib = round(sum(float(c["contribution"] or 0.0) for c in avail_members), 2)
            ax_as_of = max((c["as_of"] for c in avail_members if c["as_of"]), default=None)
        else:
            ax_score = None
            ax_contrib = None
            ax_as_of = None
        axes[spec["key"]] = {
            "key": spec["key"],
            "label": spec["label"],
            "role": spec["role"],
            "weight": spec["weight"],
            "score": ax_score,
            "contribution": ax_contrib,
            "available": ax_score is not None,
            "component_keys": list(spec["components"]),
            "as_of": ax_as_of,
        }
    return axes


def _previous_period(db_path: str, frontier: str | None, score: float | None, components=()):
    """Latest snapshot of the closest *earlier observation month* on this version."""
    if not frontier or score is None:
        return None
    conn = sqlite3.connect(db_path)
    try:
        columns = {r[1] for r in conn.execute("PRAGMA table_info(signal_history)")}
        if not {"data_as_of", "macro_score", "score_version", "ts"} <= columns:
            return None
        snapshot_col = "component_snapshot" if "component_snapshot" in columns else "NULL"
        row = conn.execute(
            f"""
            SELECT substr(data_as_of,1,7), macro_score, ts, {snapshot_col} FROM signal_history
            WHERE score_version=? AND macro_score IS NOT NULL
              AND length(data_as_of)>=7 AND substr(data_as_of,1,7) < ?
            ORDER BY substr(data_as_of,1,7) DESC, ts DESC, rowid DESC LIMIT 1
            """,
            (SCORE_VERSION, frontier[:7]),
        ).fetchone()
        if row is None:
            return None
        try:
            prior = json.loads(row[3]) if row[3] else {}
        except (ValueError, TypeError):
            prior = {}
        changes = {}
        for current in components:
            before = prior.get(current["key"]) if isinstance(prior, dict) else None
            if not isinstance(before, dict) or not all(
                isinstance(item.get(k), (float, int)) and math.isfinite(item[k])
                for item in (before, current)
                for k in ("score", "contribution")
            ):
                continue
            changes[current["key"]] = {
                "previous_score": before["score"],
                "score_change": round(current["score"] - before["score"], 1),
                "previous_contribution": before["contribution"],
                "contribution_change": round(current["contribution"] - before["contribution"], 2),
            }
        return dict(
            period=row[0],
            score=row[1],
            snapshot_at=row[2],
            change=round(round(score, 1) - row[1], 1),
            components=changes,
        )
    finally:
        conn.close()


def compute_macro_score(
    db_path: str,
    merrill_df: pd.DataFrame,
    credit_df: pd.DataFrame,
    inventory_df: pd.DataFrame,
    debt_df: pd.DataFrame,
) -> dict:
    """Build the versioned v3 expansion / 3-axis / pressure / reliability result."""
    monthly = _read_table(db_path, "derived_monthly")
    demand = _read_table(db_path, "domestic_demand")
    pmi_tbl = _read_table(db_path, "pmi")
    fiscal = _read_table(db_path, "fiscal")
    external = _read_table(db_path, "external_demand")

    # ── 1. growth (0.53) ────────────────────────────────────────────────────
    pmi_source = monthly if "pmi_official" in monthly else inventory_df
    pmi, pmi_as_of = _latest(pmi_source, "pmi_official")

    pmi_nm_source = monthly if "pmi_non_mfg" in monthly else pmi_tbl
    pmi_nm, pmi_nm_as_of = _latest(pmi_nm_source, "pmi_non_mfg")

    ip_source = monthly if ("ip_yoy" in monthly and monthly["ip_yoy"].notna().any()) else inventory_df
    ip_val, ip_score, ip_as_of = _causal_robust_z_sigmoid(ip_source, "ip_yoy", window_months=60, min_periods=24)
    if ip_val is not None and ip_score is None:
        i_last = inventory_df.iloc[-1] if not inventory_df.empty else None
        if i_last is not None and pd.notna(i_last.get("ip_yoy")) and pd.notna(i_last.get("ip_trend")):
            ip_gap_fb = float(i_last["ip_yoy"]) - float(i_last["ip_trend"])
            ip_score = _sigmoid(ip_gap_fb, 0.0, 2.0)
        else:
            ip_score = _sigmoid(ip_val, 5.0, 2.5)

    retail_val, retail_score, retail_as_of = _causal_robust_z_sigmoid(
        demand, "retail_yoy", window_months=60, min_periods=24
    )
    if retail_val is not None and retail_score is None:
        retail_score = _sigmoid(retail_val, 5.0, 4.0)

    unemp_val, unemp_score, unemp_as_of = _causal_robust_z_sigmoid(
        demand, "unemployment_rate", window_months=60, min_periods=18, invert=True
    )
    if unemp_val is not None and unemp_score is None:
        unemp_score = _sigmoid(unemp_val, 5.2, 0.5, invert=True)

    m_last = merrill_df.iloc[-1] if not merrill_df.empty else None
    gdp_gap = None
    gdp_as_of = None
    if m_last is not None and pd.notna(m_last.get("gdp_yoy")) and pd.notna(m_last.get("gdp_trend")):
        gdp_gap = float(m_last["gdp_yoy"]) - float(m_last["gdp_trend"])
        gdp_as_of = str(m_last["date"])[:10]

    growth = _component(
        "growth",
        [
            _part("pmi", "官方制造业 PMI", pmi, _sigmoid(pmi, 50.0, 2.0), 0.22, "点", pmi_as_of),
            _part("pmi_non_mfg", "官方非制造业 PMI", pmi_nm, _sigmoid(pmi_nm, 51.0, 3.0), 0.16, "点", pmi_nm_as_of),
            _part("ip_yoy", "工业增加值同比", ip_val, ip_score, 0.22, "%", ip_as_of),
            _part("retail_yoy", "社零当月同比", retail_val, retail_score, 0.22, "%", retail_as_of),
            _part("unemployment", "城镇调查失业率", unemp_val, unemp_score, 0.10, "%", unemp_as_of),
            _part("gdp_gap", "GDP 相对潜在增长", gdp_gap, _sigmoid(gdp_gap, 0.0, 1.5), 0.08, "pp", gdp_as_of),
        ],
    )

    # ── 2. housing (0.12) ───────────────────────────────────────────────────
    assessment = analyze_real_estate(db_path).get("assessment", {})
    new_mom = assessment.get("price_mom_12m") if assessment.get("price_momentum_available") else None
    new_mom_score = (
        _sigmoid(new_mom, 100.0, 0.45)
        if new_mom is not None
        else (
            float(assessment["price_momentum_score"])
            if assessment.get("price_momentum_available") and assessment.get("price_momentum_score") is not None
            else None
        )
    )
    hp = _read_table(db_path, "house_price")
    used_mom = None
    used_as_of = None
    breadth = None
    breadth_as_of = None
    if not hp.empty and {"date", "new_mom"}.issubset(hp.columns):
        by_date = hp.groupby("date", dropna=True)
        agg = by_date.agg(
            new_mom=("new_mom", "mean"),
            breadth_new=("new_mom", lambda s: s.dropna().gt(100).mean()),
        )
        if "used_mom" in hp.columns:
            agg["used_mom"] = by_date["used_mom"].mean()
            used_series = agg["used_mom"].dropna()
            if not used_series.empty:
                used_mom = float(used_series.tail(12).mean())
                used_as_of = str(used_series.index[-1])[:10]
        breadth_series = agg["breadth_new"].dropna()
        if not breadth_series.empty:
            breadth = float(breadth_series.iloc[-1])
            breadth_as_of = str(breadth_series.index[-1])[:10]

    housing = _component(
        "housing",
        [
            _part("new_price_momentum", "新房环比12月均值", new_mom, new_mom_score, 0.35, "指数", assessment.get("as_of_price")),
            _part("used_price_momentum", "二手房环比12月均值", used_mom, _sigmoid(used_mom, 100.0, 0.50), 0.35, "指数", used_as_of),
            _part(
                "new_price_breadth",
                "新房环比上涨城市占比",
                None if breadth is None else breadth * 100.0,
                _clip(breadth * 100.0) if breadth is not None else None,
                0.30,
                "%",
                breadth_as_of,
            ),
        ],
    )

    # ── 3. credit (0.14) ────────────────────────────────────────────────────
    c_last = credit_df.iloc[-1] if not credit_df.empty else None
    impulse = float(c_last["credit_impulse"]) if c_last is not None and pd.notna(c_last.get("credit_impulse")) else None
    credit_as_of = str(c_last["date"])[:10] if c_last is not None else None
    spread, spread_as_of = _latest(monthly, "m2_m1_spread")
    sf_yoy, sf_as_of = _latest(monthly, "sf_stock_yoy")
    loan_yoy, loan_as_of = _latest(monthly, "loan_stock_yoy")
    real_rate_val, real_rate_score, real_rate_as_of = _causal_robust_z_sigmoid(
        monthly, "real_rate", window_months=60, min_periods=24, invert=True
    )
    if real_rate_val is not None and real_rate_score is None:
        real_rate_score = _sigmoid(real_rate_val, 2.0, 1.5, invert=True)

    credit = _component(
        "credit",
        [
            _part("credit_impulse", "M2 信贷脉冲", impulse, _sigmoid(impulse, 0.0, 1.5), 0.30, "pp", credit_as_of),
            _part("m2_m1_spread", "M2-M1 剪刀差", spread, _sigmoid(spread, 2.0, 4.0, invert=True), 0.20, "pp", spread_as_of),
            _part("sf_flow_yoy", "12个月社融增量同比", sf_yoy, _sigmoid(sf_yoy, 0.0, 12.0), 0.20, "%", sf_as_of),
            _part("loan_flow_yoy", "12个月新增贷款同比", loan_yoy, _sigmoid(loan_yoy, 0.0, 15.0), 0.15, "%", loan_as_of),
            _part("real_rate", "实际利率", real_rate_val, real_rate_score, 0.15, "%", real_rate_as_of),
        ],
    )

    # ── 4. fiscal (0.06) ────────────────────────────────────────────────────
    joint = fiscal.reindex(columns=["date", "revenue_cum_yoy", "expenditure_cum_yoy"]).dropna().sort_values("date")
    last_fiscal = joint.iloc[-1] if not joint.empty else None
    spend_minus_rev = (
        float(last_fiscal["expenditure_cum_yoy"] - last_fiscal["revenue_cum_yoy"])
        if last_fiscal is not None
        else None
    )
    fiscal_comp = _component(
        "fiscal",
        [
            _part(
                "fiscal_impulse",
                "财政收支累计增速差",
                spend_minus_rev,
                _sigmoid(spend_minus_rev, 0.0, 6.0),
                1.0,
                "pp",
                str(last_fiscal["date"])[:10] if last_fiscal is not None else None,
            ),
        ],
    )

    # ── 5. external (0.10) ──────────────────────────────────────────────────
    export_3m = None
    export_as_of = None
    if not external.empty and "exports_yoy" in external.columns:
        ex = external.dropna(subset=["exports_yoy"]).sort_values("date").tail(3)
        if len(ex) == 3 and _month_gap(str(ex.iloc[0]["date"]), str(ex.iloc[-1]["date"])) == 2:
            export_3m = float(ex["exports_yoy"].mean())
            export_as_of = str(ex.iloc[-1]["date"])[:10]
    ism, ism_as_of = _latest(external, "us_ism_pmi")
    external_comp = _component(
        "external",
        [
            _part("exports_3m", "出口同比（近3月均值）", export_3m, _sigmoid(export_3m, 5.0, 10.0), 0.55, "%", export_as_of),
            _part("us_ism", "美国 ISM 制造业 PMI", ism, _sigmoid(ism, 50.0, 4.0), 0.45, "点", ism_as_of),
        ],
    )

    # ── 6. price (0.05) ─────────────────────────────────────────────────────
    cpi, cpi_as_of = _latest(monthly, "cpi_yoy")
    ppi, ppi_as_of = _latest(monthly, "ppi_yoy")
    price_comp = _component(
        "price",
        [
            _part("cpi_yoy", "CPI 同比", cpi, _sigmoid(cpi, 1.8, 1.5), 0.55, "%", cpi_as_of),
            _part("ppi_yoy", "PPI 同比", ppi, _sigmoid(ppi, 0.5, 3.5), 0.45, "%", ppi_as_of),
        ],
    )

    components = [growth, housing, credit, fiscal_comp, external_comp, price_comp]
    available = [c for c in components if c["available"]]
    avail_weight = sum(c["weight"] for c in available)
    score = sum(c["score"] * c["weight"] for c in available) / avail_weight if avail_weight else None
    for c in available:
        c["contribution"] = round((c["score"] - 50.0) * c["weight"] / avail_weight, 2)

    comp_map = {c["key"]: c for c in components}
    axes = _build_axes(comp_map, avail_weight)

    coverage = sum(c["weight"] * p["weight"] for c in available for p in c["parts"] if p["score"] is not None)
    frontier = max((c["as_of"] for c in available if c["as_of"]), default=None)
    fresh = _freshness(components, frontier)
    agreement = _agreement(components)

    data_reliability = round(_clip(100.0 * coverage * (0.35 + 0.65 * fresh)), 1)
    divergence = round(_clip(100.0 - agreement * 100.0), 1)
    confidence = 100.0 * coverage * (0.25 + 0.35 * fresh + 0.40 * agreement)

    # ── Pressure sub-scores ─────────────────────────────────────────────────
    pressure_price = _price_pressure(cpi, ppi)
    pressure_credit_parts = [
        _clip(-impulse / 3.0 * 100.0) if impulse is not None else None,
        _clip(-sf_yoy / 20.0 * 100.0) if sf_yoy is not None else None,
        _clip(-loan_yoy / 20.0 * 100.0) if loan_yoy is not None else None,
    ]
    credit_known = [x for x in pressure_credit_parts if x is not None]
    pressure_credit = sum(credit_known) / len(credit_known) if credit_known else None
    latest_q = _read_table(db_path, "derived_quarterly")
    debt_to_income, _ = _latest(latest_q, "hh_debt_to_income")
    d_last = debt_df.iloc[-1] if not debt_df.empty else None
    corp_change = abs(float(d_last["net_change"])) if d_last is not None and pd.notna(d_last.get("net_change")) else None
    pressure_debt_parts = [
        _scale(debt_to_income, 100.0, 180.0) if debt_to_income is not None else None,
        _scale(corp_change, 0.0, 12.0) if corp_change is not None else None,
    ]
    debt_known = [x for x in pressure_debt_parts if x is not None]
    pressure_debt = sum(debt_known) / len(debt_known) if debt_known else None
    new_yoy = None
    used_yoy = None
    if not hp.empty and {"new_yoy", "used_yoy"}.intersection(hp.columns):
        latest_hp = hp.sort_values("date").iloc[-1]["date"]
        row = hp[hp["date"] == latest_hp]
        if not row.empty:
            new_yoy = float(row["new_yoy"].mean()) - 100.0 if "new_yoy" in row and row["new_yoy"].notna().any() else None
            used_yoy = float(row["used_yoy"].mean()) - 100.0 if "used_yoy" in row and row["used_yoy"].notna().any() else None
    pressure_housing = _property_stress(new_yoy, used_yoy, breadth)
    pressure_parts = [
        (pressure_price, 0.30),
        (pressure_credit, 0.25),
        (pressure_debt, 0.25),
        (pressure_housing, 0.20),
    ]
    pressure_total = sum(w for v, w in pressure_parts if v is not None)
    pressure = sum(v * w for v, w in pressure_parts if v is not None) / pressure_total if pressure_total else None

    pos, neg = _pos_neg(components)
    warnings: list[str] = []
    _, caixin_as_of = _latest(pmi_tbl, "pmi_caixin")
    frontier_dt = frontier
    if caixin_as_of and frontier_dt and (_month_gap(caixin_as_of, frontier_dt) or 0) > 2:
        warnings.append("民间制造业 PMI 滞后超过两个月，仅作旁证；模型使用官方制造业 PMI")
    if export_as_of and ism_as_of and (_month_gap(export_as_of, ism_as_of) or 0) > 1:
        warnings.append("出口三个月均值早于美国 ISM 超过一个月，外需两项对照各自观测期")
    if any(not c["available"] for c in components):
        warnings.append("部分一级维度无可用数据，分数按已覆盖维度重算")
    elif coverage < 1.0 - 1e-9:
        warnings.append("部分底层指标缺失，维度内按可用子项重算")

    return {
        "version": SCORE_VERSION,
        "score": None if score is None else round(score, 1),
        "label": _label(None if score is None else round(score, 1)),
        "structure": (
            "维度不足，不能判断分歧"
            if len(available) < 2
            else "强弱分化"
            if pos and neg
            else "未见明显反向维度"
        ),
        "comparison": _previous_period(db_path, frontier, score, components),
        "pressure": None if pressure is None else round(pressure, 1),
        "pressure_components": {
            "price": None if pressure_price is None else round(pressure_price, 1),
            "credit": None if pressure_credit is None else round(pressure_credit, 1),
            "debt": None if pressure_debt is None else round(pressure_debt, 1),
            "housing": None if pressure_housing is None else round(pressure_housing, 1),
        },
        "price_regime": _price_regime(cpi, ppi),
        "data_reliability": data_reliability,
        "divergence": divergence,
        "confidence": round(_clip(confidence), 1),
        "freshness": round(fresh * 100.0, 1),
        "agreement": round(agreement * 100.0, 1),
        "coverage": round(coverage * 100.0, 1),
        "dimension_coverage": round(avail_weight * 100.0, 1),
        "as_of": frontier,
        "axes": axes,
        "components": comp_map,
        "positives": pos,
        "negatives": neg,
        "warnings": warnings,
        "weights": dict(COMPONENT_WEIGHTS),
        "method": "macro-expansion-v3: 3-axis (65% domestic / 20% policy-credit / 15% external-price), smooth sigmoid + 60m causal robust Z; 50=neutral",
    }
