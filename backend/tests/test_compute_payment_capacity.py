"""Regression for the signed-off batch; never convert YTD, post-quarter or carrying amounts silently."""
from pathlib import Path

from backend.app.schemas.compute import ObservationBatch


def test_payment_batch_distinguishes_duration_stock_and_later_commitments():
    path = Path(__file__).resolve().parents[2] / "data/ai_compute_evidence/2026-11-26-payment-capacity.json"
    points = ObservationBatch.model_validate_json(path.read_text()).observations
    by = {(p.entity, p.metric, str(p.period_end)): p for p in points}
    assert len(by) == len(points)
    def get(e, m, d):
        return by[e, m, d]
    assert get("ANTH", "operating_cash_flow", "2026-09-30").value == (6569-3929)*1e6
    assert get("ANTH", "operating_cash_flow", "2025-09-30").value == (-2024+1513)*1e6
    assert get("ANTH", "operating_cash_flow_9m", "2026-09-30").frequency == "event"
    assert ("ANTH", "operating_cash_flow", "2026-06-30") not in by
    commitment = get("ANTH", "purchase_due_12m", "2026-11-19")
    assert commitment.frequency == "event" and "2027-09-30" in commitment.source_locator
    assert commitment.value == 70_700e6 and "先决条件" in commitment.source_excerpt
    assert get("CRWV","credit_undrawn","2026-09-30").value == 5_653e6
    assert get("CRWV","current_debt_carrying","2026-09-30").value == (9_183+1_389)*1e6
    assert get("CRWV","current_finance_lease_carrying","2026-09-30").value == 296e6
    assert not {"lease_due_12m","debt_due_12m"} & {p.metric for p in points}
