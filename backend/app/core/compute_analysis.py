"""Fiscal-period calculations and facts for a read-only Agent-authored panorama."""
from __future__ import annotations

import calendar
import hashlib
import json
import math
from collections import defaultdict
from datetime import date, datetime, timezone, timedelta

from backend.app.core import compute_store as store
from backend.app.core.compute_catalog import ENTITIES, METRICS, PANELS, SOURCES, LENSES, research_entities
from backend.app.core.compute_memory_prices import memory_horizons, METRIC_IDS as MEMORY_PRICES


def _date(s):
    return date.fromisoformat(s[:10])


# Fixed targets, not "next quarter" aliases. No interpolation or paid feed.
EPS_TARGETS = {
    "NVDA": ("FY2027 Q4", "2026-10-26", "2027-01-31"),
    "AMD": ("FY2026 Q4", "2026-09-27", "2026-12-26"),
    "MU": ("FY2027 Q1", "2026-09-04", "2026-12-03"),
}

# Ratios apply to the common share, not to ADRs, consensus or non-GAAP series.
# An SEC comparative is already restated through the date of the filing that
# contains it, which is not necessarily the financial period being compared.
EPS_SPLITS = {
    "NVDA": [
        ("2021-07-20", 4, "https://investor.nvidia.com/files/doc_downloads/doc_faq/06/21/NVIDIA-2021-Stock-Split-FAQ.pdf"),
        ("2024-06-10", 10, "https://investor.nvidia.com/files/doc_downloads/2024/05/NVIDIA-2024-Stock-Split-FAQ.pdf"),
    ],
    "AVGO": [("2024-07-15", 10, "https://investors.broadcom.com/static-files/e90fe911-25c9-47eb-afbe-8e763b71eb64")],
}


def _eps_share_basis(p, cutoff):
    e = p["entity"]
    if (e not in EPS_SPLITS or p["metric"] != "eps" or p["kind"] != "actual"
            or p["unit"] != "currency/share" or p.get("currency") != "USD"
            or p["scope"] != "consolidated" or p["basis"] != "US-GAAP"):
        return p
    relevant = [(day, ratio, url) for day, ratio, url in EPS_SPLITS[e] if p["period_end"] < day <= cutoff]
    if not relevant:
        return p
    # Only use the original filing's date on a verified original-vintage input.
    # A third-party backfill timestamp says nothing about its share denominator.
    known = ((p["source_id"] == "sec:" + e and p["source_locator"].startswith("us-gaap:EarningsPerShareDiluted;"))
             or p["source_id"] == "issuer-printed-eps:" + e
             or (p["source_id"] == "official-quarter-backfill:" + e and "split-adjusted" in p["source_locator"]))
    if not known:
        return {**p, "definition_version": p["definition_version"] + ":unverified-share-basis",
                "eps_basis_unknown": True, "scope": p["scope"] + " · 历史每股基准未核，不计算同比"}
    missing = [(d, n, url) for d, n, url in relevant if p["published_at"][:10] < d]
    if not missing:
        return p
    factor = math.prod(n for _, n, _ in missing)
    return {**p, "value": p["value"] / factor, "method": "calculated",
            "source_locator": p["source_locator"] + f"；原披露 EPS {p['value']} ÷ {factor}（按所查日股本）",
            "source_urls": [p["source_url"], *(url for _, _, url in missing)],
            "source_excerpt": p.get("source_excerpt", "") + "；拆股生效日：" + "、".join(d for d, _, _ in missing)}

def eps_pilot(vintages, cutoff=None, *, closes=None):
    """Compare the latest two DISTINCT source dates inside each comparable cohort."""
    if cutoff and cutoff < "2026-11-21":  # The pilot did not yet exist.
        return {}
    from backend.app.core import compute_davis
    day_cutoff = cutoff or store.today().isoformat()
    out = {e: {"target": q, "period_end": end, "cohorts": []} for e, (q, _, end) in EPS_TARGETS.items()
           if e != "MU" or day_cutoff >= compute_davis.FIRST_CHECK}
    groups = defaultdict(dict)
    for p in vintages:
        target = EPS_TARGETS.get(p["entity"])
        if (p["entity"] not in out or not target or p["kind"] != "consensus" or p["metric"] != "eps_consensus"
                or p["frequency"] != "quarterly" or (p.get("period_start"), p["period_end"]) != target[1:]
                or p["basis"] not in {"US-GAAP", "non-GAAP"} or p["currency"] != "USD"):
            continue
        ts = datetime.fromisoformat(p["published_at"].replace("Z", "+00:00"))
        if not ts.tzinfo:
            ts = ts.replace(tzinfo=timezone.utc)  # match SQLite's publication clock
        day = ts.astimezone(timezone(timedelta(hours=8))).date().isoformat()
        # Conservative pre-quarter-end snapshots only; don't infer a pre-release
        # estimate from a post-quarter earnings-surprise article.
        if day > target[2] or (cutoff and day > cutoff):
            continue
        key = (p["entity"], p["source_id"], p["basis"], p["scope"], p["definition_version"])
        old = groups[key].get(day)
        if not old or ts > old[0]:
            groups[key][day] = (ts, {"date": day, "value": p["value"], "url": p["source_url"]})
        elif ts == old[0] and old[1] and old[1]["value"] != p["value"]:
            # Equal publication instants, contradictory figures: there is no
            # defensible "latest" one. Exclude this day until resolved.
            groups[key][day] = (ts, None)
    for (e, vendor, basis, scope, version), days in sorted(groups.items()):
        points = [days[d][1] for d in sorted(days) if days[d][1] is not None]
        if not points:
            continue
        delta = round(points[-1]["value"] - points[-2]["value"], 6) if len(points) >= 2 else None
        out[e]["cohorts"].append({"vendor": vendor, "basis": basis, "scope": scope, "version": version,
                                  "latest": points[-1], "previous": points[-2] if len(points) >= 2 else None,
                                  "count": len(points), "delta": delta})
    if day_cutoff >= compute_davis.FIRST_CHECK:
        if closes is None:
            closes = compute_davis.close_vintages(day_cutoff) if any(
                p.get("metric") == "annual_eps_consensus" for p in vintages) else []
        for e, status in compute_davis.verify(vintages, closes, day_cutoff, EPS_SPLITS).items():
            out[e]["davis"] = status
    return out


def _derived(base, metric, value, inputs, formula):
    if value is None or not math.isfinite(value):
        return None
    return {**base, "metric": metric, "value": round(value, 6), "unit": METRICS[metric]["unit"],
            "method": "calculated", "source_locator": formula,
            "published_at": max(p["published_at"] for p in inputs),
            "observed_at": max(p["observed_at"] for p in inputs),
            "source_urls": list(dict.fromkeys(url for p in inputs for url in p.get("source_urls", [p["source_url"]]))),
            "source_excerpt": "程序按同公司、同口径原始数据计算；所需基期缺失则不生成。"}


def calculate(points):
    result = list(points)
    groups = defaultdict(dict)
    for p in points:
        if p["kind"] != "actual":
            continue
        key = (p["entity"], p["scope"], p["basis"], p["currency"], p["frequency"], p["definition_version"])
        # Stock fields have no start date. Statement flows are matched by end and scope.
        groups[key].setdefault(p["metric"], {})[p["period_end"]] = p
    for key, metrics in groups.items():
        frequency = key[4]
        for raw, out in [("revenue", "revenue_yoy"), ("eps", "eps_yoy"), ("segment_revenue", "segment_revenue_yoy"),
                         ("cloud_revenue", "cloud_revenue_yoy"), ("monthly_revenue", "monthly_revenue_yoy")]:
            rows = sorted(metrics.get(raw, {}).values(), key=lambda p: p["period_end"])
            for p in rows:
                t = _date(p["period_end"])
                # Fiscal years need not end on identical calendar dates; match within 15 days.
                candidates = [x for x in rows if 350 <= (t - _date(x["period_end"])).days <= 380]
                if not candidates:
                    continue
                old = min(candidates, key=lambda x: abs((t - _date(x["period_end"])).days - 365))
                if old["value"] <= 0 or old.get("eps_basis_unknown") or p.get("eps_basis_unknown"):
                    continue
                if frequency == "monthly" and (t.month != _date(old["period_end"]).month):
                    continue
                q = _derived(p, out, (p["value"] / old["value"] - 1) * 100, [p, old], "同口径本期 / 上年同期 − 1；单位 %")
                if p["period_end"] not in metrics.get(out, {}):
                    result.append(q)
        monthly = metrics.get("monthly_revenue", {})
        if monthly:
            by_month = {(int(d[:4]), int(d[5:7])): p for d, p in monthly.items()}
            for (y, m), p in by_month.items():
                n = y * 12 + m - 1
                indexes = [n, n - 1, n - 2, n - 12, n - 13, n - 14]
                six = [by_month.get((i // 12, i % 12 + 1)) for i in indexes]
                if all(six):
                    prev = sum(x["value"] for x in six[3:])
                    if prev > 0:
                        result.append(_derived(p, "monthly_revenue_3m_yoy", (sum(x["value"] for x in six[:3]) / prev - 1) * 100,
                                               six, "最近三月合计 / 上年相同三月合计 − 1；单位 %"))
        if frequency != "quarterly":
            continue
        for end, p in metrics.get("revenue", {}).items():
            cost = metrics.get("cost_of_revenue", {}).get(end)
            gp = metrics.get("gross_profit", {}).get(end)
            op = metrics.get("operating_income", {}).get(end)
            if p["value"] > 0:
                if gp or cost:
                    inputs = [p, gp or cost]
                    value = gp["value"] if gp else p["value"] - cost["value"]
                    if end not in metrics.get("gross_margin", {}):
                        result.append(_derived(p, "gross_margin", value / p["value"] * 100, inputs, "报告毛利 / 营收 × 100"))
                if op and end not in metrics.get("operating_margin", {}):
                    result.append(_derived(p, "operating_margin", op["value"] / p["value"] * 100, [p, op], "营业利润 / 营收 × 100"))
            if not p.get("period_start"):
                continue
            days = (_date(end) - _date(p["period_start"])).days + 1
            for stock, denom, metric in [("inventory_total", cost, "dio"), ("trade_receivables", p, "dso"),
                                         ("inventory_finished", cost, "finished_inventory_days")]:
                current = metrics.get(stock, {}).get(end)
                previous = [x for d, x in metrics.get(stock, {}).items()
                            if abs((_date(p["period_start"]) - _date(d)).days - 1) <= 7]
                if current and previous and denom and denom["value"] > 0:
                    old = max(previous, key=lambda x: x["period_end"])
                    result.append(_derived(p, metric, (old["value"] + current["value"]) / 2 / denom["value"] * days,
                                           [old, current, denom], "期初期末平均余额 / 同期成本或收入 × 财季实际天数"))
        for end, revenue in metrics.get("cloud_revenue", {}).items():
            profit = metrics.get("cloud_operating_income", {}).get(end)
            if profit and revenue["value"] > 0 and end not in metrics.get("cloud_operating_margin", {}):
                result.append(_derived(revenue, "cloud_operating_margin", profit["value"] / revenue["value"] * 100,
                                       [revenue, profit], "同披露范围云营业利润 / 云收入 × 100"))
        for end, ocf in metrics.get("operating_cash_flow", {}).items():
            capex = metrics.get("cash_capex", {}).get(end)
            if not capex:
                continue
            if end not in metrics.get("free_cash_flow", {}):
                result.append(_derived(ocf, "free_cash_flow", ocf["value"] - capex["value"],
                                       [ocf, capex], "单季经营现金流 − 现金资本开支"))
            if ocf["value"] > 0 and end not in metrics.get("capex_to_ocf", {}):
                result.append(_derived(capex, "capex_to_ocf", capex["value"] / ocf["value"] * 100,
                                       [capex, ocf], "现金资本开支 / 经营现金流 × 100"))
    # API and original tables may duplicate a derived reported ratio; keep original.
    return [p for p in result if p is not None]


def _series(points, cutoff=None):
    grouped = defaultdict(list)
    for p in points:
        key = (p["entity"], p["metric"], p["kind"], p["basis"], p["scope"], p["currency"], p["frequency"], p["definition_version"],
               p["source_id"] if p["kind"] == "consensus" else "")
        grouped[key].append(p)
    rows = []
    for key, ps in grouped.items():
        entity, metric, kind, basis, scope, currency, frequency, version, _ = key
        ordered = sorted(ps, key=lambda x: (x["period_end"], x["published_at"]))
        by_end = {p["period_end"]: p for p in ordered}
        ordered = list(by_end.values())
        max_age = {"daily": 7, "monthly": 75, "quarterly": 200, "weekly": 21, "annual": 450, "ttm": 200, "event": 365}[frequency]
        stale = kind == "actual" and ((cutoff or store.today()) - _date(ordered[-1]["period_end"])).days > max_age
        stable_key = key if kind == "consensus" else key[:-1]
        rows.append(dict(id=hashlib.sha256(json.dumps(stable_key).encode()).hexdigest()[:16],
                         entity=entity, metric=metric, kind=kind, basis=basis, scope=scope,
                         currency=currency, unit=METRICS[metric]["unit"], frequency=frequency,
                         definition_version=version, stale=stale, points=ordered))
    return rows


def _dated_series(raw, cutoff, months=None):
    # Early imports classified Amazon's Sep/Jun/Mar trailing-12-month cash
    # flow columns as fiscal years. Never use those rows in yearly series.
    day = cutoff.isoformat()
    def presentation_fact(p):
        if store.amazon_ttm(p):
            return {**p, "frequency": "ttm"}
        # The Sep 2 exhibit is the very same FY27 Azure definition used in
        # the Oct comparative. Repair the one known malformed import in the
        # read model; archive IDs, other scopes and historical cutoffs survive.
        if (p["entity"] == "MSFT" and p["metric"] == "cloud_revenue" and p["definition_version"] == "v1"
                and p["scope"] == "Azure product revenue; FY2027重述比较; 非Intelligent Cloud或Microsoft Cloud"
                and p["source_url"] == "https://www.sec.gov/Archives/edgar/data/789019/000119312526380280/d291965dex991.htm"):
            return {**p, "definition_version": "FY2027-recast"}
        return _eps_share_basis(p, day)
    points = calculate([presentation_fact(p) for p in raw])
    if months is not None:
        n = cutoff.year * 12 + cutoff.month - 1 - months
        y, m = divmod(n, 12)
        lower = date(y, m + 1, min(cutoff.day, calendar.monthrange(y, m + 1)[1])).isoformat()
        points = [p for p in points if p["period_end"] >= lower]
    return _series(points, cutoff)


def _panel(panel, series):
    wanted = {m for _, ms in panel["charts"] for m in ms}
    lenses = LENSES.get(panel["id"], {})
    for lens in lenses.values():
        wanted.update(m for _, ms in lens["charts"] for m in ms)
    if "assets" in lenses:
        wanted.add("pb_percentile_5y")
    allowed = set(research_entities(panel))
    ss = [s for s in series if s["entity"] in allowed and s["metric"] in wanted
          and (s["frequency"] != "ttm" or s["metric"] == "roe_ttm")]
    return {**panel, "lenses": lenses, "series": ss,
            "as_of": max((p["period_end"] for s in ss if s["kind"] == "actual" for p in s["points"]), default=None)}


_VALUATION_METRICS = ("forward_pe", "trailing_pe", "ev_to_ebitda", "market_cap")
_PULSE_ENTITIES = (
    "CRWV", "DELL", "MEM_DDR4", "MEM_DDR5", "MEM_NAND",
    "MSFT", "AMZN", "GOOGL", "META", "ORCL",
    "NVDA", "AMD", "AVGO", "MU", "TSM",
    "TW6669", "TW2382", "TW2317",
    "GETDEPLOYING_H100", "GETDEPLOYING_B200", "SEMIANALYSIS_H100",
)


def _valuation_snapshot(series):
    out = {}
    dates = defaultdict(list)
    for s in series:
        if s["kind"] != "actual" or s["metric"] not in _VALUATION_METRICS or not s["points"]:
            continue
        pt = s["points"][-1]
        entry = out.setdefault(s["entity"], {})
        prev_end = entry.get("_date_" + s["metric"], "")
        if pt["period_end"] >= prev_end:
            entry[s["metric"]] = pt["value"]
            entry["_date_" + s["metric"]] = pt["period_end"]
            dates[s["entity"]].append(pt["period_end"])
            if pt.get("source_url"):
                entry["source_url"] = pt["source_url"]
    for entity, entry in out.items():
        for k in [k for k in entry if k.startswith("_date_")]:
            entry.pop(k)
        entry["as_of"] = max(dates[entity])
        entry["currency"] = ENTITIES.get(entity, {}).get("currency")
    return out


def _latest_metric(series, entity, metric, *, freq_order=("quarterly", "monthly", "weekly", "daily")):
    candidates = [s for s in series if s["entity"] == entity and s["metric"] == metric and s["kind"] == "actual"
                  and s["frequency"] != "ttm" and s["points"]]
    if not candidates:
        return None
    def _rank(s):
        scope_pref = 2 if s["scope"] in {"consolidated", "market-snapshot"} else 1 if "ON_DEMAND" in s["scope"] else 0
        basis_pref = 2 if s["basis"] in {"US-GAAP", "IFRS", "TIFRS", "K-IFRS"} else 1 if s["basis"] == "reported" else 0
        freq_pref = len(freq_order) - freq_order.index(s["frequency"]) if s["frequency"] in freq_order else -1
        return (scope_pref, basis_pref, freq_pref, s["points"][-1]["period_end"])
    best = max(candidates, key=_rank)
    pt = best["points"][-1]
    return {"value": pt["value"], "period_end": pt["period_end"], "unit": best["unit"], "currency": best["currency"]}


def _key_changes(series):
    # At most one comparable movement per question. Never cross cohorts or
    # present a missing baseline / an unchanged snapshot as a new signal.
    changes = []
    for panel, lens, candidates in [
        ("demand", "bonds", [("CRWV", "bond_spread_bp")]),
        ("rental", "memory", [("MEM_NAND", "nand_wafer_spot_price"), ("MEM_DDR4", "memory_spot_price"), ("MEM_DDR5", "memory_spot_price")]),
        ("quality", "assets", [("MU", "price_to_book"), ("TSM", "price_to_book")]),
        ("manufacturing", "", [("DELL", "new_orders")]),
    ]:
        available = [s for s in series if (s["entity"], s["metric"]) in candidates
                     and s["kind"] == "actual" and not s["stale"] and len(s["points"]) >= 2]
        for s in sorted(available, key=lambda s: s["points"][-1]["period_end"], reverse=True):
            a, b = s["points"][-2:]
            gap = (_date(b["period_end"]) - _date(a["period_end"])).days
            if s["frequency"] == "quarterly" and not 65 <= gap <= 105:
                continue
            if a["value"] == b["value"]:
                continue
            changes.append(dict(panel=panel, lens=lens, entity=s["entity"], metric=s["metric"],
                                series_id=s["id"], previous_date=a["period_end"], date=b["period_end"],
                                previous=a["value"], value=b["value"], unit=s["unit"], currency=s["currency"]))
            break
    return changes


def _build_pulse(as_of, cutoff):
    raw = store.observations(as_of, _PULSE_ENTITIES)
    series = _dated_series(raw, cutoff, months=36) if raw else []
    hyperscaler_capex = []
    for entity in ("MSFT", "AMZN", "GOOGL", "META", "ORCL"):
        capex = _latest_metric(series, entity, "cash_capex")
        intensity = _latest_metric(series, entity, "capex_to_ocf")
        rpo = _latest_metric(series, entity, "rpo")
        if capex or intensity or rpo:
            hyperscaler_capex.append({
                "entity": entity, "name": ENTITIES[entity]["name"], "currency": ENTITIES[entity]["currency"],
                "cash_capex": capex, "capex_to_ocf": intensity, "rpo": rpo,
            })
    earnings_leaders = []
    for entity in ("NVDA", "AMD", "AVGO", "MU", "TSM"):
        rev_yoy = _latest_metric(series, entity, "revenue_yoy")
        gm = _latest_metric(series, entity, "gross_margin")
        fpe = _latest_metric(series, entity, "forward_pe", freq_order=("daily", "quarterly"))
        if rev_yoy or gm or fpe:
            earnings_leaders.append({
                "entity": entity, "name": ENTITIES[entity]["name"], "currency": ENTITIES[entity]["currency"],
                "revenue_yoy": rev_yoy, "gross_margin": gm, "forward_pe": fpe,
            })
    odm_momentum = []
    for entity in ("TW6669", "TW2382", "TW2317"):
        yoy3m = _latest_metric(series, entity, "monthly_revenue_3m_yoy", freq_order=("monthly",))
        rev = _latest_metric(series, entity, "monthly_revenue", freq_order=("monthly",))
        if yoy3m or rev:
            odm_momentum.append({
                "entity": entity, "name": ENTITIES[entity]["name"], "currency": ENTITIES[entity]["currency"],
                "monthly_revenue_3m_yoy": yoy3m, "monthly_revenue": rev,
            })
    rental_snapshot = []
    for entity, metric, label in [
        ("GETDEPLOYING_H100", "gpu_hour_price", "H100 · GetDeploying 周中位"),
        ("GETDEPLOYING_B200", "gpu_hour_price", "B200 · GetDeploying 周中位"),
        ("SEMIANALYSIS_H100", "gpu_rental_composite", "H100 · SemiAnalysis 合成"),
    ]:
        item = _latest_metric(series, entity, metric, freq_order=("weekly", "daily"))
        if item:
            rental_snapshot.append({"entity": entity, "name": label, "metric": metric, **item})
    return {
        "key_changes": _key_changes(series),
        "hyperscaler_capex": hyperscaler_capex,
        "earnings_leaders": earnings_leaders,
        "odm_momentum": odm_momentum,
        "rental_snapshot": rental_snapshot,
    }


def panel_view(panel_id, as_of=None, months=None, *, series_id=None):
    panel = next((p for p in PANELS if p["id"] == panel_id), None)
    if panel is None:
        return None
    ss = _dated_series(store.observations(as_of, research_entities(panel)), _date(as_of or store.today().isoformat()), months)
    result = _panel(panel, ss)
    if series_id is not None:
        return next((s for s in result["series"] if s["id"] == series_id), None)
    valuation = _valuation_snapshot(ss) if panel_id in {"earnings", "demand", "power"} else None
    for s in result["series"]:
        if s["metric"] in MEMORY_PRICES:
            s["horizons"] = memory_horizons(s)
        if s["metric"] in {"purchase_due_12m", "purchase_commitments_total"}:
            latest = s["points"][-1]
            s["disclosure_note"] = latest["source_locator"] + "。 " + latest["source_excerpt"]
        s["points"] = [{"period_end": p["period_end"], "value": p["value"]} for p in s["points"]]
    if panel_id == "earnings":
        result["eps_pilot"] = eps_pilot(store.expectation_vintages(as_of), as_of)
    if valuation:
        result["valuation"] = valuation
    return result


def overview(as_of=None, months=None, *, compact=False):
    cutoff = _date(as_of or store.today().isoformat())
    digest, count = store.fact_identity(as_of)
    report = store.report(as_of)
    if report:
        fresh = report["data_hash"] == digest
        if not fresh and "hash_version" not in report["payload"]:
            # Accept an existing report only on an EXACT match of the old
            # hash, never by date/count. Do not rewrite or rebind it on GET.
            old = store.observations(as_of, legacy_order=True)
            fresh = report["data_hash"] == hashlib.sha256(json.dumps(old, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        report = {**report, "stale": not fresh}
    base = dict(as_of=cutoff.isoformat(), entities=ENTITIES, metrics=METRICS, sources=SOURCES,
                observation_count=count, data_hash=digest, analysis=report, pulse=_build_pulse(as_of, cutoff))
    if compact:
        return {**base, "panels": [{"id": p["id"], "title": p["title"]} for p in PANELS]}
    series = _dated_series(store.observations(as_of), cutoff, months)
    vintages = store.expectation_vintages(as_of)
    return {**base, "panels": [_panel(p, series) for p in PANELS], "series_count": len(series),
            "expectation_vintages": vintages, "eps_pilot": eps_pilot(vintages, as_of)}
