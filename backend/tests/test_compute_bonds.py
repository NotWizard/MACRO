from datetime import date, datetime, timezone

import pytest

from backend.app.core.compute_bonds import CUSIP, ISIN, TAPE, matched_curve, reviewed_bond_points


NOW = datetime(2026, 11, 26, 23, 59, tzinfo=timezone.utc)


def last():
    # Synthetic trade and Treasury curve; CI must not need licensed local prints.
    return dict(cusip=CUSIP, isin=ISIN, print_kind="last_observed_trace_trade", source_url=TAPE,
                trade_date="2026-11-25", trade_time_et="16:45", price_per_100="90",
                reported_yield_pct="12", curve_date="2026-11-25", cmt_3y="4", cmt_5y="6",
                verified_at="2026-11-26T12:00:00+00:00")


def test_fixed_bond_dates_and_own_spread():
    rows = reviewed_bond_points([last()], NOW)
    by = {r.metric: r for r in rows}
    assert by["bond_trade_price"].value == 90
    assert by["bond_yield_pct"].value == 12
    expected = 4 + (date(2030, 6, 1) - date(2026, 11, 25)).days / 365.25 - 3
    assert by["treasury_matched_yield"].value == pytest.approx(expected, abs=.000006)
    assert by["bond_spread_bp"].value == pytest.approx((12 - expected) * 100, abs=.006)
    assert all(r.period_end == date(2026, 11, 25) and "21873SAB4" in r.scope for r in rows)
    # These points are not information that the local analyst possessed on Nov 25.
    assert all(r.published_at.startswith("2026-11-26") for r in rows)


@pytest.mark.parametrize("overrides", [
    {"cusip": "21873SAG3"}, {"isin": "other"}, {"print_kind": "indicative_quote"},
    {"curve_date": "2026-11-24"}, {"price_per_100": "nan"},
    {"verified_at": "2026-11-25T12:00:00+00:00"}, {"verified_at": "2026-11-25"},
    {"verified_at": "2026-11-27T17:30:00+00:00"},
])
def test_contract_rejects_wrong_bond_basis_date_and_future(overrides):
    with pytest.raises(ValueError):
        reviewed_bond_points([{**last(), **overrides}], NOW)


def test_real_absence_is_not_zero_and_gaps_are_not_interpolated_across_dates():
    raw = last()
    for override in ({"curve_date": ""}, {"cmt_3y": ""}, {"cmt_5y": "", "cmt_7y": "4.8"}):
        assert {r.metric for r in reviewed_bond_points([{**raw, **override}], NOW)} == {"bond_trade_price", "bond_yield_pct"}
    assert [r.metric for r in reviewed_bond_points([{**raw, "reported_yield_pct": ""}], NOW)] == ["bond_trade_price"]
    assert matched_curve(date(2026,11,25), {1:4.2,2:4.3}) is None
    with pytest.raises(ValueError, match="重复"):
        reviewed_bond_points([raw,raw], NOW)
