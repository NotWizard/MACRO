"""Never infer an annual re-rating from quarterly EPS, a rolling forward P/E, or stale prices."""
from importlib import import_module
from datetime import datetime, timezone
from copy import deepcopy
import pytest

from backend.app.core import compute_analysis as analysis
from backend.app.core.compute_davis import (PRICE_SOURCE, SHARE_SCOPE, VERSION, YEAR_TARGETS,
                                           validate_davis_observation, verify)
from backend.app.schemas.compute import Observation


def estimate(day, eps, **extra):
    _, start, end = YEAR_TARGETS["NVDA"]
    p = dict(entity="NVDA", metric="annual_eps_consensus", kind="consensus", frequency="annual", basis="non-GAAP",
             scope=SHARE_SCOPE, currency="USD", unit="currency/share", definition_version=VERSION,
             period_start=start, period_end=end, estimate_as_of=day, published_at=day, source_id="test EPS",
             source_url="https://example.com/consensus", source_excerpt="Synthetic fixed fiscal year mean.",
             source_locator="FY27 average", method="agent", value=eps)
    return {**p, **extra}


def close(day, price, **extra):
    return {**estimate(day, price), "metric":"share_close","kind":"actual","frequency":"daily","basis":"reported",
            "period_start":None,"estimate_as_of":None,"period_end":day, "source_id":PRICE_SOURCE,
            "published_at":day+"T21:00:00Z", **extra}


def result(estimates=None, closes=None, *, split=False, cutoff="2026-11-26"):
    return verify(estimates if estimates is not None else [estimate("2026-11-12", 10), estimate("2026-11-24", 8)],
                  closes if closes is not None else [close("2026-11-12",100),close("2026-11-24",72)],cutoff,
                  {"NVDA":[("2026-11-20",2,"source")]} if split else {})["NVDA"]


@pytest.mark.parametrize("eps, px, status", [(8,72,"both_down"),(8,90,"eps_only"),(11,100,"multiple_only"),(10,100,"neither")])
def test_two_distinct_dates_and_constant_denom_basis(eps, px, status):
    data = result([estimate("2026-11-12",10),estimate("2026-11-24",eps)],
                  [close("2026-11-12",100),close("2026-11-24",px)])
    assert data["status"] == status
    cohort = data["cohorts"][0]
    assert cohort["previous"]["pe"] == 10
    assert cohort["latest"]["pe"] == pytest.approx(px/eps)
    assert cohort["latest"]["eps_url"] and cohort["latest"]["close_url"]


def test_missing_or_inapplicable_is_not_a_negative_signal():
    old, new = estimate("2026-11-12",10), estimate("2026-11-24",8)
    assert result([])["status"] == result([old])["status"] == "unconfirmed"
    for prop in [dict(source_id="other"),dict(basis="US-GAAP"),dict(scope="ADR"),
                 dict(definition_version="new|share-base=2026-01-01"),dict(period_end="2027-01-30"),
                 dict(value=0), dict(value=-1), dict(metric="eps_consensus")]:
        assert result([old,new|prop])["status"] == "unconfirmed"
    assert result(split=True)["status"] == "unconfirmed"
    assert result(closes=[close("2026-11-12",100),close("2026-11-23",70)])["status"] == "unconfirmed"
    assert result([old,new|{"published_at":"2026-11-27"}])["status"] == "unconfirmed"
    assert result(closes=[close("2026-11-12",100),close("2026-11-24",72,published_at="2026-11-27")])["status"] == "unconfirmed"
    different = close("2026-11-24",72,definition_version="price|share-base=2026-11-23")
    assert result(closes=[close("2026-11-12",100),different])["status"] == "unconfirmed"


def test_conflicting_same_day_never_silently_resolves_or_skips():
    old,new=estimate("2026-11-12",10),estimate("2026-11-24",8)
    assert result([old,new,new|{"value":9}])["status"] == "unconfirmed"
    assert result(closes=[close("2026-11-12",100),close("2026-11-24",72),close("2026-11-24",73)])["status"] == "unconfirmed"
    assert result([old,new,old|{"source_id":"B"},new|{"source_id":"B","value":12}])["status"] == "unconfirmed"


def test_contract_rejects_rolling_fy_date_mismatch_or_not_closed():
    good = estimate("2026-11-24",9)
    validate_davis_observation(Observation.model_validate(good))
    for data in [good|{"period_end":"2027-02-01"}, good|{"estimate_as_of":None},
                 good|{"estimate_as_of":"2026-11-25"}, good|{"basis":"unknown"},
                 good|{"scope":"consolidated ADR"},close("2026-11-24",55,published_at="2026-11-24T18:00:00Z"),
                 close("2026-11-21",55)]:
        with pytest.raises(ValueError):
            validate_davis_observation(Observation.model_validate(data))


def test_close_collector_filters_unfinished_session_and_any_intervening_split():
    collector = import_module("scripts.compute_davis_closes")
    now=datetime(2026,11,25,17,tzinfo=timezone.utc)
    src={"meta":{"symbol":"NVDA","currency":"USD","exchangeTimezoneName":"America/New_York","instrumentType":"EQUITY"},
         "timestamp":[1795530600,1795617000],"indicators":{"quote":[{"close":[101,20]}]}}
    got=collector.observations("NVDA",{"2026-11-24","2026-11-25"},src,now,"https://example.com/prices")
    assert [p.period_end.isoformat() for p in got] == ["2026-11-24"]
    changed = deepcopy(src);changed["events"]={"splits":{"event":{"splitRatio":"2:1"}}}
    with pytest.raises(ValueError,match="split"):
        collector.observations("NVDA",{"2026-11-24"},changed,now,"https://example.com/prices")
