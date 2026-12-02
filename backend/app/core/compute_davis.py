"""Fixed-fiscal-year EPS × matching common-share multiple (never price / quarterly EPS)."""
from collections import defaultdict
from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo
import json
import math
import re

NY = ZoneInfo("America/New_York")
SHANGHAI = ZoneInfo("Asia/Shanghai")
FIRST_CHECK = "2026-11-26"
# Issuer fiscal calendars; a vendor's placeholder month-end is not silently remapped.
YEAR_TARGETS = {
    "NVDA": ("FY2027", "2026-01-26", "2027-01-31"),
    "AMD": ("FY2026", "2025-12-28", "2026-12-26"),
    "MU": ("FY2027", "2026-09-04", "2027-09-02"),
}
SHARE_SCOPE = "US primary common share | USD per share"
VERSION = "v1|share-base=2026-01-01"
PRICE_SOURCE = "yahoo-regular-close"


def _instant(text):
    stamp = datetime.fromisoformat(text.replace("Z", "+00:00"))
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=timezone.utc)


def _visible(point, cutoff):
    return _instant(point["published_at"]).astimezone(SHANGHAI).date().isoformat() <= cutoff


def _share_base(version):
    return version.rsplit("|share-base=", 1)[-1]


def validate_davis_observation(p):
    if p.metric not in {"share_close", "annual_eps_consensus"}:
        if getattr(p, "estimate_as_of", None) is not None:
            raise ValueError("estimate_as_of 仅用于固定财年共识")
        return
    target = YEAR_TARGETS.get(p.entity)
    if (not target or p.unit != "currency/share" or p.currency != "USD" or p.scope != SHARE_SCOPE
            or not re.fullmatch(r"[^|]+\|share-base=\d{4}-\d{2}-\d{2}", p.definition_version)):
        raise ValueError("须使用已登记的普通股、原币、每股单位和明确的可比股本基准版本")
    epoch = date.fromisoformat(_share_base(p.definition_version))
    if p.metric == "annual_eps_consensus":
        day = p.estimate_as_of
        if (day is None or p.kind != "consensus" or p.frequency != "annual"
                or p.basis not in {"US-GAAP", "non-GAAP"} or p.period_start is None
                or (p.period_start.isoformat(), p.period_end.isoformat()) != target[1:]
                or day > p.period_end or day < epoch
                or day.isoformat() > (p.published_at if len(p.published_at) == 10 else
                                      _instant(p.published_at).astimezone(NY).date().isoformat())):
            raise ValueError("年度 EPS 共识必须标注供应商观察日、已核会计口径及固定财年边界；不得倒填")
    else:
        stamp = _instant(p.published_at).astimezone(NY)
        if (p.estimate_as_of is not None or p.kind != "actual" or p.basis != "reported"
                or p.frequency != "daily" or p.period_start is not None or p.period_end.weekday() >= 5
                or p.value <= 0 or p.period_end < epoch or p.source_id != PRICE_SOURCE
                or stamp.date() < p.period_end or (stamp.date() == p.period_end and stamp.hour < 16)):
            raise ValueError("股价必须是对应美国交易日已结束的普通股常规收盘，不接受盘中价或跨日借价")


def close_vintages(cutoff):
    # Unlike the normal chart read, retain competing revisions; conflicting
    # quotes for one day must not resolve according to sqlite row/hash order.
    from backend.app.core import compute_store
    with compute_store.connection() as db:
        rows = db.execute("SELECT payload FROM observations WHERE metric='share_close' "
                          "AND date(published_at,'+8 hours')<=?", (cutoff,)).fetchall()
    return [json.loads(r["payload"]) for r in rows]


def verify(vintages, closes, cutoff, splits):
    """Independently evaluate each vendor/cohort's latest two distinct as-of dates."""
    groups, prices = defaultdict(lambda: defaultdict(list)), defaultdict(list)
    for p in vintages:
        e, day = p["entity"], p.get("estimate_as_of")
        if (p.get("metric") == "annual_eps_consensus" and e in YEAR_TARGETS and day
                and p.get("kind") == "consensus" and p.get("frequency") == "annual"
                and p.get("basis") in {"US-GAAP", "non-GAAP"} and p.get("unit") == "currency/share"
                and (p.get("period_start"), p.get("period_end")) == YEAR_TARGETS[e][1:]
                and p.get("scope") == SHARE_SCOPE and p.get("currency") == "USD"
                and _visible(p, cutoff) and day <= min(cutoff, p["period_end"])):
            groups[e, p["source_id"], p["basis"], p["scope"], p["definition_version"]][day].append(p)
    for p in closes:
        if (p.get("metric") == "share_close" and p.get("scope") == SHARE_SCOPE
                and p.get("kind") == "actual" and p.get("frequency") == "daily"
                and p.get("unit") == "currency/share" and p.get("basis") == "reported" and p["value"] > 0
                and p.get("currency") == "USD" and p.get("source_id") == PRICE_SOURCE and _visible(p, cutoff)):
            prices[p["entity"], p["period_end"], _share_base(p["definition_version"])].append(p)
    out = {e: dict(target=q, period_end=end, status="unconfirmed",
                   reason="尚无已核实的固定财年共识快照；单季 EPS、滚动 P/E 和公司指引不能代替。", cohorts=[])
           for e, (q, _, end) in YEAR_TARGETS.items()}
    for (e, vendor, basis, scope, version), dates in sorted(groups.items()):
        days = sorted(dates)[-2:]
        previous = latest = None
        reason = None
        for day in days:
            # Do not silently choose one of two contradictory values for the same as-of day.
            rows = dates[day]
            eps = rows[0]["value"] if len({p["value"] for p in rows}) == 1 else None
            ps = prices.get((e, day, _share_base(version)), [])
            close = ps[0]["value"] if len({p["value"] for p in ps}) == 1 else None
            if eps is None:
                reason = "同一观察日共识有冲突，须核实修订版本。"
            elif eps <= 0:
                reason = "非正 EPS 的 P/E 不适用，不能确认双杀。"
            elif close is None:
                reason = "缺少同日、同股本口径的唯一常规收盘价；不借用临近交易日。"
            pe = close / eps if eps is not None and eps > 0 and close is not None else None
            previous, latest = latest, dict(date=day, eps=eps, eps_url=rows[0]["source_url"],
                                            close=close, close_url=ps[0]["source_url"] if close is not None else None,
                                            pe=pe)
        if len(days) < 2:
            reason = "只有一次同口径财年共识；需要第二个不同观察日。"
        elif any(days[0] < d <= days[-1] for d, *_ in splits.get(e, [])):
            reason = "两次观察跨拆并股；不把股数口径变化当作 EPS 下修。"
        status = "unconfirmed"
        if not reason:
            eps_fell = latest["eps"] < previous["eps"]
            multiple_fell = (latest["pe"] < previous["pe"] and
                             not math.isclose(latest["pe"], previous["pe"], rel_tol=1e-12))
            status, reason = {
                (True, True): ("both_down", "同财年 EPS 与对应倍数均下降。"),
                (True, False): ("eps_only", "仅 EPS 下修，倍数未收缩。"),
                (False, True): ("multiple_only", "仅倍数收缩，EPS 未下修。"),
                (False, False): ("neither", "EPS 和倍数均未下降。"),
            }[eps_fell, multiple_fell]
        out[e]["cohorts"].append(dict(vendor=vendor, basis=basis, scope=scope, version=version,
                                      previous=previous, latest=latest, count=len(dates), status=status, reason=reason))
    for data in out.values():
        cs = data["cohorts"]
        if not cs:
            continue
        signals = {(c["status"], (c["previous"] or {}).get("date"), c["latest"]["date"]) for c in cs}
        if len(signals) == 1:
            data.update(status=cs[0]["status"], reason=cs[0]["reason"])
        else:
            data["reason"] = "多个来源/定义的状态或比较日期不一致，不能合并确认。"
    return out
