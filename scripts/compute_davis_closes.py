#!/usr/bin/env python3
"""Collect only the US trading dates cited by accepted fixed-FY EPS snapshots (dry run by default)."""
from __future__ import annotations
import argparse
from collections import defaultdict
from datetime import datetime, time, timezone
import json
from pathlib import Path
import sys
from urllib.parse import urlencode

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.core import compute_store as store
from backend.app.core.compute_davis import (NY, PRICE_SOURCE, SHARE_SCOPE, VERSION,
                                           YEAR_TARGETS, validate_davis_observation)
from backend.app.schemas.compute import ObservationBatch, Observation


def observations(entity, days, result, checked, url):
    meta = result["meta"]
    if (meta.get("symbol") != entity or meta.get("currency") != "USD" or
            meta.get("exchangeTimezoneName") != "America/New_York" or meta.get("instrumentType") != "EQUITY"):
        raise ValueError(f"{entity} listing, currency or market clock not verified")
    # The query spans the share-basis reference day through acquisition, not
    # merely the two comparison dates. Never use a retrospectively split-adjusted
    # series on an older EPS share base.
    if result.get("events", {}).get("splits"):
        raise ValueError(f"{entity}: split inside the reference window; review and register a new share basis")
    times, values = result["timestamp"], result["indicators"]["quote"][0]["close"]
    if len(times) != len(values):
        raise ValueError("market response timestamps/close lengths differ")
    rows = []
    for ts, value in zip(times, values):
        day = datetime.fromtimestamp(ts, NY).date()
        if (day.isoformat() not in days or value is None or
                checked < datetime.combine(day, time(16), NY)):
            continue
        if meta.get("priceHint") == 2:
            value = round(value, 2)  # remove the quote feed's binary representation noise
        p = Observation(entity=entity, metric="share_close", period_end=day, frequency="daily",
                        kind="actual", basis="reported", currency="USD", unit="currency/share",
                        scope=SHARE_SCOPE, definition_version=VERSION, source_id=PRICE_SOURCE, value=value,
                        published_at=checked.isoformat(), method="api", source_url=url,
                        source_locator=f"{entity} / America/New_York / {day} / regular close (not adjusted close)",
                        source_excerpt="USD primary common share; no split event in source response from reference date through retrieval.")
        validate_davis_observation(p)
        rows.append(p)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--consensus-file", type=Path, help="Optional validated fact batch instead of database vintages")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    now = datetime.now(timezone.utc)
    if args.consensus_file:
        estimates = [p.model_dump(mode="json") for p in ObservationBatch.model_validate_json(
            args.consensus_file.read_text()).observations]
    else:
        estimates = store.expectation_vintages()
    targets = defaultdict(set)
    for p in estimates:
        if p["metric"] == "annual_eps_consensus" and p["entity"] in YEAR_TARGETS:
            validate_davis_observation(Observation.model_validate(p))
            targets[p["entity"]].add(p["estimate_as_of"])
    # Do not manufacture new publication vintages by polling an unchanged close.
    wanted = {e for e in targets}
    known = {(p["entity"], p["period_end"], p["definition_version"], p["value"]) for p in
             (store.observations(entities=list(wanted)) if wanted else []) if p["metric"] == "share_close"
             and p["scope"] == SHARE_SCOPE and p["source_id"] == PRICE_SOURCE}
    pending = []
    missed = {}
    for e, days in sorted(targets.items()):
        url = "https://query1.finance.yahoo.com/v8/finance/chart/" + e + "?" + urlencode({
            "period1": int(datetime(2026, 1, 1, tzinfo=NY).timestamp()),
            "period2": int(now.timestamp()), "interval": "1d", "events": "splits",
        })
        response = requests.get(url, timeout=15, headers={"User-Agent": "Mozilla/5.0"})
        response.raise_for_status()
        result = response.json()["chart"]["result"][0]
        points = observations(e, days, result, now, url)
        missed[e] = sorted(days - {p.period_end.isoformat() for p in points})
        pending.extend(p for p in points if (e, p.period_end.isoformat(), p.definition_version, p.value) not in known)
    outcome = (store.import_batch(ObservationBatch(observations=pending), dry_run=not args.apply)
               if pending else {"status": "unchanged", "inserted": 0})
    incomplete = any(missed.values())
    print(json.dumps({**outcome, "status": "partial" if incomplete else outcome["status"],
                      "unmatched_sessions": missed}, ensure_ascii=False))
    return 2 if incomplete else 0


if __name__ == "__main__":
    raise SystemExit(main())
