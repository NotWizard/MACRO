"""Synthetic price fixtures only; vendor observations are not test data."""
from datetime import date
import pytest

from backend.app.core.compute_memory_prices import SPOT_SPECS, memory_horizons, validate_memory_observation
from backend.app.schemas.compute import Observation


def quote(entity="MEM_DDR4", **changes):
    metric, unit, frequency, scope = SPOT_SPECS[entity]
    base = dict(entity=entity, metric=metric, unit=unit, currency="USD", value=20,
                frequency=frequency, kind="actual", basis="reported", scope=scope,
                period_end="2025-04-01", published_at="2025-04-02",
                method="agent", source_id="trendforce_public_spot", definition_version="spot-v1",
                source_url="https://www.trendforce.com/news/2025/example/",
                source_excerpt="Synthetic fixture for fixed-spec quote validation.",
                source_locator="DRAM spot / branded / session average")
    return Observation.model_validate({**base, **changes})


@pytest.mark.parametrize("entity", SPOT_SPECS)
def test_fixed_definition_and_calendar_horizons(entity):
    obs = quote(entity)
    validate_memory_observation(obs)
    series = obs.model_dump(mode="json") | {"points": [
        {"period_end": "2025-01-01", "value": 1},  # off by one; not thirteen weeks
        {"period_end": "2025-03-04", "value": 25},
        {"period_end": "2025-04-01", "value": 20},
    ]}
    assert memory_horizons(series)["4w"] == pytest.approx(-20)
    assert memory_horizons(series)["13w"] is None
    assert memory_horizons(series | {"points": series["points"][-1:]}) == {"4w": None, "13w": None}
    assert memory_horizons(series | {"scope": "eTT module / retailer quotes"}) == {"4w": None, "13w": None}


@pytest.mark.parametrize("changes", [
    {"metric": "nand_wafer_spot_price", "unit": "USD/die"},
    {"source_id": "anonymous_channel"},
    {"scope": "DDR5 eTT"},
    {"source_url": "https://example.org/weekly"},
    {"currency": "EUR"},
    {"kind": "estimate"},
    {"period_start": date(2025, 3, 26)},
    {"value": 0},
])
def test_mismatched_spec_never_enters_series(changes):
    with pytest.raises(ValueError):
        validate_memory_observation(quote(**changes))
