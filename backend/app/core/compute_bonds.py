"""One identified cash bond, transcribed day-end prints and same-day Treasury par curve.

No TRACE download or key is needed. The local Agent appends reviewed snapshots;
this module never turns an indicative quote or a fund mark into a trade.
"""
from __future__ import annotations

import csv
import math
from datetime import date, datetime, time, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from backend.app.core.compute_catalog import METRICS
from backend.app.schemas.compute import Observation, ObservationBatch

CUSIP = "21873SAB4"
ISIN = "US21873SAB43"
MATURITY = date(2030, 6, 1)
SCOPE = "CoreWeave 9.250% 2030-06-01 · 144A · 21873SAB4 / US21873SAB43"
TAPE = "https://news.kilambi.com/leverage/bond/21873sab4/"
EVIDENCE = Path(__file__).resolve().parents[3] / "data/ai_compute_evidence/bonds"
ET = ZoneInfo("America/New_York")
TENORS = (1/12, 2/12, .25, 4/12, .5, 1., 2., 3., 5., 7., 10., 20., 30.)


def matched_curve(day: date, curve: dict[float, float]) -> tuple[float, str] | None:
    """Linear interpolation on actual remaining days / 365.25. Never extrapolate."""
    years = (MATURITY - day).days / 365.25
    if not 0 < years or any(not math.isfinite(v) or not math.isfinite(k) or k <= 0 for k, v in curve.items()):
        raise ValueError("债券已到期或美债基准数据无效")
    lower = max((k for k in TENORS if k <= years), default=None)
    upper = min((k for k in TENORS if k >= years), default=None)
    if lower not in curve or upper not in curve:
        return None
    a, b = curve[lower], curve[upper]
    value = a if lower == upper else a + (b - a) * (years - lower) / (upper - lower)
    return value, f"剩余 {years:.5f} 年；{lower:g}Y={a:g}%, {upper:g}Y={b:g}%，按剩余年限线性插值"


def reviewed_bond_points(rows, now=None):
    """One signed-off observation per date per file; absent yield / CMT stays absent."""
    now = now or datetime.now(timezone.utc)
    points, seen = [], set()
    for row in rows:
        if (row["cusip"], row["isin"], row["print_kind"], row["source_url"]) != (
                CUSIP, ISIN, "last_observed_trace_trade", TAPE):
            raise ValueError("只接受指定券号的已核实 TRACE 转录成交，不接受报价或基金估值")
        day = date.fromisoformat(row["trade_date"])
        trade = datetime.combine(day, time.fromisoformat(row["trade_time_et"]), ET)
        checked = datetime.fromisoformat(row["verified_at"])
        if (checked.tzinfo is None or not trade <= checked <= now or
                day < date(2025, 5, 27) or day >= MATURITY or day in seen):
            raise ValueError("重复交易日或交易/核验时间无效")
        seen.add(day)
        px = float(row["price_per_100"])
        if not math.isfinite(px) or px <= 0:
            raise ValueError("成交价必须是实际正值")
        quote = f"{CUSIP}；{day} {row['trade_time_et']} ET 转录表内最后核实成交；每百元面值 {px:g}。"
        def add(metric, value, source, locator, excerpt, derived=False):
            points.append(Observation(
                entity="CRWV", metric=metric, period_end=day, frequency="daily", kind="actual",
                value=value, unit=METRICS[metric]["unit"], currency="USD", basis="reported", scope=SCOPE,
                source_url=source, source_locator=locator, source_excerpt=excerpt,
                published_at=checked.isoformat(), observed_at=checked.isoformat(),
                method="parser" if derived else "agent", source_id="crwv2030:public-print+cmt:v1",
                definition_version="trace-reported:same-day-cmt-v1"))
        add("bond_trade_price", px, TAPE, f"{day} 成交明细 · Price (% of par)", quote)
        if not row["reported_yield_pct"].strip():
            continue
        yld = float(row["reported_yield_pct"])
        if not math.isfinite(yld):
            raise ValueError("收益率非有限数字")
        quote += f" TRACE 所报收益率 {yld:g}%，不是页面另算的 YTW。"
        add("bond_yield_pct", yld, TAPE, f"{day} 成交明细 · Yield as reported by FINRA (%)", quote)
        if not row["curve_date"]:
            continue
        if date.fromisoformat(row["curve_date"]) != day:
            raise ValueError("不能用异日美债补成交日利差")
        curve = {float(k.removeprefix("cmt_").removesuffix("y")): float(v)
                 for k, v in row.items() if k.startswith("cmt_") and k.endswith("y") and v}
        matched = matched_curve(day, curve)
        if matched is None:
            continue
        benchmark, calc = matched
        treasury = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView"
                    f"?field_tdr_date_value_month={day:%Y%m}&type=daily_treasury_yield_curve")
        add("treasury_matched_yield", round(benchmark, 5), treasury, f"{day} · Treasury par yields (%), ACT/365.25",
            f"{day} 同日美国国债固定期限收益率。{calc}。", True)
        add("bond_spread_bp", round((yld - benchmark) * 100, 2), TAPE, f"{day} TRACE 转录及 {treasury}",
            f"{quote} {calc}。利差=(报告收益率−同日美债插值)×100 bp；不是 OAS 或 CDS。", True)
    if not points:
        raise ValueError("没有已核实成交，不能记为成功")
    return points


def collect_bonds():
    paths = sorted(EVIDENCE.glob("*-crwv2030.csv"))
    if not paths:
        raise ValueError("未找到固定券已核实成交文件")
    points = []
    for path in paths:
        with path.open(encoding="utf-8", newline="") as stream:
            points.extend(reviewed_bond_points(csv.DictReader(stream)))
    return points


if __name__ == "__main__":
    print(ObservationBatch(observations=collect_bonds()).model_dump_json())
