"""Versioned 0–100 macro score contract (v3) and deterministic aggregation."""

import math
import sqlite3
import sys
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from analysis import macro_score as scoring  # noqa: E402
from analysis.signals import compute_signals  # noqa: E402

DB = Path(__file__).resolve().parents[2] / "data" / "macro_data.db"


def _score():
    return compute_signals(str(DB))["macro_score"]


@pytest.mark.skipif(not DB.exists(), reason="real macro DB absent")
def test_macro_score_contract_and_weights():
    m = _score()
    assert m["version"] == "macro-expansion-v3"
    assert set(m["components"]) == {"growth", "housing", "credit", "fiscal", "external", "price"}
    assert set(m["axes"]) == {"domestic_activity", "policy_credit", "external_price"}
    assert sum(m["weights"].values()) == pytest.approx(1.0)
    assert sum(ax["weight"] for ax in m["axes"].values()) == pytest.approx(1.0)
    assert 0 <= m["score"] <= 100
    assert 0 <= m["pressure"] <= 100
    assert 0 <= m["confidence"] <= 100
    assert 0 <= m["data_reliability"] <= 100
    assert 0 <= m["divergence"] <= 100
    assert 0 <= m["coverage"] <= 100
    assert m["price_regime"] in {"通缩压力", "偏冷低通胀", "温和通胀", "过热压力", "未知"}


@pytest.mark.skipif(not DB.exists(), reason="real macro DB absent")
def test_headline_is_weighted_component_and_axis_average():
    m = _score()
    weighted = sum(
        c["score"] * c["weight"] for c in m["components"].values() if c["available"]
    )
    coverage = sum(c["weight"] for c in m["components"].values() if c["available"])
    assert m["score"] == pytest.approx(weighted / coverage, abs=0.11)
    assert 50.0 + sum(c["contribution"] or 0.0 for c in m["components"].values()) == pytest.approx(m["score"], abs=0.11)
    assert 50.0 + sum(a["contribution"] or 0.0 for a in m["axes"].values()) == pytest.approx(m["score"], abs=0.11)


@pytest.mark.skipif(not DB.exists(), reason="real macro DB absent")
def test_components_remain_interpretable():
    m = _score()
    for c in m["components"].values():
        assert c["weight"] > 0
        assert c["parts"]
        for p in c["parts"]:
            if p["score"] is not None:
                assert not math.isnan(p["score"])
                assert 0 <= p["score"] <= 100
            assert p["as_of"] is None or len(p["as_of"]) >= 7


def test_part_coverage_matched_fiscal_axes_reliability_and_price_regime(tmp_path, monkeypatch):
    db = str(tmp_path / "example.db")
    frames = {
        "fiscal": pd.DataFrame({
            "date": ["2025-09-01", "2025-10-01"],
            "revenue_cum_yoy": [2.0, 9.0],
            "expenditure_cum_yoy": [3.0, None],
        }),
        "derived_monthly": pd.DataFrame([dict(
            date="2025-10-01",
            m2_m1_spread=2.0,
            sf_stock_yoy=3.0,
            loan_stock_yoy=4.0,
            real_rate=2.0,
            cpi_yoy=-0.2,
            ppi_yoy=-2.5,
        )]),
        "domestic_demand": pd.DataFrame([dict(
            date="2025-10-01",
            retail_yoy=5.0,
            unemployment_rate=5.2,
        )]),
        "pmi": pd.DataFrame([dict(date="2025-10-01", pmi_non_mfg=51.0)]),
        "house_price": pd.DataFrame({
            "date": ["2025-10-01"] * 3,
            "new_mom": [101.0, None, 99.0],
            "used_mom": [100.0] * 3,
        }),
        "external_demand": pd.DataFrame({
            "date": ["2025-08-01", "2025-09-01", "2025-10-01"],
            "exports_yoy": [35.0, 35.0, 35.0],
            "us_ism_pmi": [55.5, 55.5, 55.5],
        }),
    }
    monkeypatch.setattr(scoring, "_read_table", lambda path, table: frames.get(table, pd.DataFrame()))
    monkeypatch.setattr(scoring, "analyze_real_estate", lambda path: {"assessment": {
        "price_mom_12m": 100.0, "price_momentum_available": True, "price_momentum_score": 50.0, "as_of_price": "2025-10",
    }})
    m = pd.DataFrame([dict(date="2025-09-01", gdp_yoy=5.0, gdp_trend=5.0)])
    c = pd.DataFrame([dict(date="2025-10-01", credit_impulse=0.0)])
    i = pd.DataFrame([
        dict(date="2025-09-01", pmi_official=50.0, pmi_used=50.0, ip_yoy=3.0, ip_trend=3.0),
        dict(date="2025-10-01", pmi_official=None, pmi_used=50.0, ip_yoy=3.0, ip_trend=3.0),
    ])
    calc = lambda: scoring.compute_macro_score(db, m, c, i, pd.DataFrame())
    score = calc()
    assert score["coverage"] == score["dimension_coverage"] == 100.0
    assert score["components"]["growth"]["parts"][0]["as_of"] == "2025-09-01"  # carried forward official PMI
    assert score["freshness"] < 100.0
    assert score["data_reliability"] > 90.0  # reliability reflects completeness/freshness, not divergence
    assert score["price_regime"] == "通缩压力"

    # Smooth sigmoid keeps strong external readings strictly below 100 (no hard clip)
    ext_parts = {p["name"]: p["score"] for p in score["components"]["external"]["parts"]}
    assert 90.0 < ext_parts["exports_3m"] < 99.0
    assert 75.0 < ext_parts["us_ism"] < 85.0

    # Common fiscal month matching
    joint = score["components"]["fiscal"]["parts"][0]
    assert (joint["value"], joint["as_of"]) == (1.0, "2025-09-01")
    # Null city excluded from denominator
    assert score["components"]["housing"]["parts"][2]["value"] == 50.0
    # Axis additive invariant
    assert 50.0 + sum(a["contribution"] or 0.0 for a in score["axes"].values()) == pytest.approx(score["score"], abs=0.11)

    # Overheating check
    frames["derived_monthly"]["cpi_yoy"] = [3.6]
    assert calc()["price_regime"] == "过热压力"

    # Drop fiscal → dimension_coverage drops by 6% (from 100 to 94)
    frames.pop("fiscal")
    score = calc()
    assert score["dimension_coverage"] == 94.0
    assert score["components"]["fiscal"]["contribution"] is None
    assert 50.0 + sum(item["contribution"] or 0.0 for item in score["components"].values()) == pytest.approx(score["score"], abs=0.11)
    assert 50.0 + sum(a["contribution"] or 0.0 for a in score["axes"].values()) == pytest.approx(score["score"], abs=0.11)

    # Non-consecutive 3m export gap invalidates exports_3m
    frames["external_demand"].loc[0, "date"] = "2025-07-01"
    assert calc()["components"]["external"]["parts"][0]["score"] is None


def test_previous_period_ignores_same_month_revisions_future_and_other_version(tmp_path):
    db = str(tmp_path / "history.db")
    with sqlite3.connect(db) as conn:
        conn.execute("create table signal_history (data_as_of text, macro_score real, ts text, score_version text)")
        conn.executemany("insert into signal_history values (?,?,?,?)", [
            ("2026-09", 41, "2026-10-10", scoring.SCORE_VERSION),
            ("2026-09", 42, "2026-10-11", scoring.SCORE_VERSION),
            ("2026-09", 60, "2026-10-12", "macro-expansion-v2"),
            ("2026-10", 55, "2026-11-10", scoring.SCORE_VERSION),
            ("2026-11", 38, "2026-12-10", scoring.SCORE_VERSION),
        ])
    prev = scoring._previous_period(db, "2026-10-01", 47.9)
    assert prev == {"period": "2026-09", "score": 42, "snapshot_at": "2026-10-11", "change": 5.9, "components": {}}
    assert scoring._previous_period(db, "2026-09-01", 47.9) is None
    assert scoring._label(47.9) == "接近中性，略偏弱"
    assert "复苏" not in scoring._label(52.1) and "分化" not in scoring._label(52.1)
