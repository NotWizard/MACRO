"""Compute facts are isolated, versioned and calculated only on comparable inputs."""
import hashlib
import json
import threading
import time
from datetime import date, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app.core import auth, compute_analysis as analysis, compute_collect as collect, compute_service as service, compute_store as store
from backend.app.main import app
from backend.app.schemas.compute import Observation, ObservationBatch


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "DB_PATH", tmp_path / "compute.db")
    monkeypatch.setattr(auth, "TOKEN_PATH", tmp_path / "token")
    monkeypatch.setattr(auth, "_TOKEN", None)


def point(**changes):
    return dict(entity="NVDA", metric="revenue", period_start="2025-01-01", period_end="2025-03-31",
                frequency="quarterly", kind="actual", value=100, unit="currency", currency="USD", basis="US-GAAP",
                scope="consolidated", source_url="https://example.com/official", source_locator="financial results table",
                source_excerpt="Official consolidated financial results", published_at="2025-05-01", method="agent",
                source_id="official:test", definition_version="v1", observed_at="2025-05-01") | changes


def batch(*points):
    return ObservationBatch.model_validate({"observations": list(points)})


@pytest.mark.parametrize("changes", [
    {"value": float("nan")}, {"value": float("inf")}, {"unit": "millions"}, {"entity": "UNKNOWN"},
    {"source_url": "javascript:alert(1)"}, {"source_url": "https://user:password@example.com"},
    {"source_excerpt": ""}, {"currency": "TWD"}, {"published_at": "2099-01-01"},
    {"period_start": "2024-01-01"}, {"period_end": "2025-07-01"},
    {"metric": "dio", "unit": "days"},
    {"metric": "eps_consensus", "unit": "currency/share", "kind": "consensus", "basis": "unknown"},
])
def test_observation_rejects_ambiguous_or_impossible(changes):
    with pytest.raises(ValidationError):
        Observation.model_validate(point(**changes))


def test_dry_run_atomicity_and_idempotent_versions():
    p = point()
    assert store.import_batch(batch(p), dry_run=True)["dry_run"]
    assert store.observations() == []
    assert store.import_batch(batch(p))["inserted"] == 1
    assert store.import_batch(batch(p))["inserted"] == 0
    revision = point(value=120, published_at="2025-06-01")
    store.import_batch(batch(revision))
    assert store.observations()[0]["value"] == 120
    assert store.observations("2025-05-10")[0]["value"] == 100
    with pytest.raises(ValidationError):
        store.import_batch(batch(point(value=130), point(unit="bad")))
    assert store.observations()[0]["value"] == 120


def test_scopes_and_basis_are_not_overwritten():
    store.import_batch(batch(point(), point(scope="Data Center", value=90), point(basis="non-GAAP", value=105)))
    assert len(store.observations()) == 3


def test_long_rental_history_is_not_truncated_or_spliced_into_quotes():
    start = date(2023, 6, 13)
    points = [point(entity="SEMIANALYSIS_A100", metric="gpu_rental_composite", unit="USD/GPU-hour",
                    period_start=None, period_end=(start + timedelta(days=i)).isoformat(), frequency="daily",
                    basis="reported", value=2, published_at="2025-05-01") for i in range(650)]
    store.import_batch(batch(*points))
    d = analysis.overview(as_of="2025-05-01", months=60)
    p = next(p for p in d["panels"] if p["id"] == "rental")
    s = next(s for s in p["series"] if s["metric"] == "gpu_rental_composite")
    assert len(s["points"]) == 650 and s["points"][0]["period_end"] == "2023-06-13"
    assert len(p["charts"]) == 2
    assert p["charts"][0][1] == ["gpu_hour_price"]
    assert p["charts"][1][1] == ["gpu_rental_composite"]
    full = analysis.overview(as_of="2025-05-01")
    limited = analysis.overview(as_of="2025-05-01", months=12)
    full_rental = next(p for p in full["panels"] if p["id"] == "rental")
    recent_rental = next(p for p in limited["panels"] if p["id"] == "rental")
    assert len(full_rental["series"][0]["points"]) == 650
    assert len(recent_rental["series"][0]["points"]) < 650
    assert full["data_hash"] == limited["data_hash"]


def test_guidance_vintages_keep_same_target():
    original = point(metric="revenue_guidance", kind="guidance", period_start="2025-07-01", period_end="2025-09-30")
    store.import_batch(batch(original, original | {"published_at": "2025-06-01", "value": 95}))
    assert len(store.observations()) == 1
    assert [p["value"] for p in store.expectation_vintages()] == [100, 95]


def test_monthly_three_months_is_ratio_of_sums_and_no_gap_fill():
    values = [(2024, 1, 10), (2024, 2, 20), (2024, 3, 70), (2025, 1, 30), (2025, 2, 30), (2025, 3, 90)]
    points = [point(entity="TW6669", metric="monthly_revenue", currency="TWD", basis="TIFRS", value=v,
                    period_start=None, period_end=f"{y}-{m:02d}-28", frequency="monthly") for y, m, v in values]
    result = analysis.calculate(points)
    growth = [p for p in result if p["metric"] == "monthly_revenue_3m_yoy"]
    assert len(growth) == 1 and growth[0]["value"] == 50
    assert not [p for p in analysis.calculate(points[:-2] + points[-1:]) if p["metric"] == "monthly_revenue_3m_yoy"]


def test_manufacturing_order_history_keeps_missing_revenue_and_odm_monthly_views():
    history = Path(__file__).resolve().parents[2] / "data/ai_compute_evidence/2026-11-19-manufacturing-orders.json"
    store.import_batch(ObservationBatch.model_validate_json(history.read_text()))
    store.import_batch(batch(point(entity="TW6669", metric="monthly_revenue", frequency="monthly",
                                   currency="TWD", period_start=None, scope="consolidated")))
    panels = analysis.overview(as_of="2026-11-19")["panels"]
    manufacturing = next(p for p in panels if p["id"] == "manufacturing")
    assert manufacturing["entities"][0] == "DELL"
    assert manufacturing["charts"][0] == ("订单与排期", ["new_orders", "backlog", "ai_server_revenue"])
    series = {(s["entity"], s["metric"]): s for s in manufacturing["series"]}
    for metric, count, latest in [("new_orders", 11, 60.9e9), ("backlog", 12, 95e9), ("ai_server_revenue", 10, 16.4e9)]:
        rows = series["DELL", metric]["points"]
        assert len(rows) == count
        assert rows[-1]["period_end"] == "2026-07-31" and rows[-1]["value"] == latest
    assert series["DELL", "ai_server_revenue"]["points"][0]["period_end"] == "2024-05-03"
    assert len(series["HPE", "backlog"]["points"]) == len(series["HPE", "new_orders"]["points"]) == 8
    assert ("HPE", "ai_server_revenue") not in series
    assert ("TW6669", "monthly_revenue") in series and ("TW6669", "backlog") not in series


def test_turnover_uses_average_stock_and_same_period_cost():
    points = [point(metric="inventory_total", period_start=None, period_end="2024-12-31", value=100),
              point(metric="inventory_total", period_start=None, value=200),
              point(metric="cost_of_revenue", value=300), point(value=600)]
    dio = next(p for p in analysis.calculate(points) if p["metric"] == "dio")
    assert dio["value"] == 45  # average150 / cost300 * actual90 days, not revenue600
    assert not [p for p in analysis.calculate(points[1:]) if p["metric"] == "dio"]
    points[2]["value"] = 0
    assert not [p for p in analysis.calculate(points) if p["metric"] == "dio"]


def test_eps_nonpositive_base_not_percentage_and_scope_break():
    rows = [point(metric="eps", unit="currency/share", value=-1, period_start="2024-01-01", period_end="2024-03-31"),
            point(metric="eps", unit="currency/share", value=1)]
    assert not [p for p in analysis.calculate(rows) if p["metric"] == "eps_yoy"]
    rows[0]["value"] = 1
    rows[1]["definition_version"] = "reclassified"
    assert not [p for p in analysis.calculate(rows) if p["metric"] == "eps_yoy"]


def sec_payload(metric, facts):
    return {"facts": {"us-gaap": {metric: {"units": {"USD": facts}}}}}


def fact(value, start, end, **kw):
    return dict(val=value, start=start, end=end, filed="2025-11-01", form="10-Q", accn="0000") | kw


def test_sec_differences_ytd_flows_not_eps_or_stocks():
    facts = [fact(10, "2025-01-01", "2025-03-31"), fact(28, "2025-01-01", "2025-06-30"), fact(60, "2025-01-01", "2025-09-30")]
    rows = collect.sec_points("NVDA", sec_payload("PaymentsToAcquirePropertyPlantAndEquipment", facts), as_of="2025-11-02")
    assert [(p.period_end.isoformat(), p.value) for p in rows] == [("2025-03-31", 10), ("2025-06-30", 18), ("2025-09-30", 32)]
    facts.append(fact(34, "2025-07-01", "2025-09-30"))
    rows = collect.sec_points("NVDA", sec_payload("PaymentsToAcquirePropertyPlantAndEquipment", facts), as_of="2025-11-02")
    assert next(p.value for p in rows if p.period_end.month == 9) == 34
    payload = {"facts": {"us-gaap": {"EarningsPerShareDiluted": {"units": {"USD/shares": facts[:3]}}}}}
    assert len(collect.sec_points("NVDA", payload, as_of="2025-11-02")) == 1


def test_sec_future_filing_is_not_actual_and_original_currency_only():
    with pytest.raises(ValueError):
        collect.sec_points("NVDA", sec_payload("Revenues", [fact(10, "2025-01-01", "2025-03-31", filed="2025-12-01")]), as_of="2025-11-02")
    with pytest.raises(ValueError):
        collect.sec_points("TSM", sec_payload("Revenues", [fact(10, "2025-01-01", "2025-03-31")]), as_of="2025-11-02")


@pytest.mark.parametrize("issuer", ["AMZN", "NVDA"])
def test_cash_capex_uses_only_issuer_verified_productive_assets(issuer):
    ytd = [fact(-421, "2025-01-01", "2025-03-31"), fact(-963, "2025-01-01", "2025-06-30")]
    payload = sec_payload("PaymentsToAcquireProductiveAssets", ytd.copy())
    payload["facts"]["us-gaap"].update(sec_payload("NetIncomeLoss", ytd)["facts"]["us-gaap"])
    rows = collect.sec_points(issuer, payload, as_of="2025-11-02")
    capex = [p for p in rows if p.metric == "cash_capex"]
    assert [(p.period_end.month, p.value) for p in capex] == [(3, 421), (6, 542)]
    assert "PaymentsToAcquireProductiveAssets" in capex[-1].source_locator
    assert all(p.metric != "cash_capex" for p in collect.sec_points("META", payload, as_of="2025-11-02"))
    # A cumulative figure with a different tag does not provide a matching base.
    payload["facts"]["us-gaap"]["PaymentsToAcquireProductiveAssets"]["units"]["USD"].pop(0)
    payload["facts"]["us-gaap"].update(sec_payload("PaymentsToAcquirePropertyPlantAndEquipment", ytd[:1])["facts"]["us-gaap"])
    assert not any(p.metric == "cash_capex" and p.period_end.month == 6
                   for p in collect.sec_points(issuer, payload, as_of="2025-11-02"))


def test_eps_split_uses_filing_vintage_and_cutoff_not_period_or_retrieval_date():
    p = point(metric="eps", value=2.31, period_end="2021-01-31", period_start="2020-10-26",
              published_at="2021-02-24", observed_at="2026-11-23", unit="currency/share",
              source_id="issuer-printed-eps:NVDA")
    f = analysis._eps_share_basis
    assert f(p, "2021-07-19")["value"] == 2.31
    assert f(p, "2021-07-20")["value"] == 2.31 / 4
    assert f(p, "2024-06-10")["value"] == 2.31 / 40
    assert p["value"] == 2.31 and len(f(p, "2024-06-10")["source_urls"]) == 3
    comparative = dict(p, value=0.49, period_end="2024-01-28", published_at="2025-02-26",
                       source_id="official-quarter-backfill:NVDA", source_locator="split-adjusted comparison basis")
    assert f(comparative, "2026-11-23") is comparative
    unverified = f(dict(p, source_id="unverified-third-party"), "2026-11-23")
    assert unverified["eps_basis_unknown"] and unverified["value"] == p["value"]
    assert not [r for r in analysis.calculate([unverified, dict(unverified, period_end="2022-01-30")]) if r["metric"] == "eps_yoy"]
    for changes in [dict(entity="TSM", currency="TWD"), dict(scope="ADR"), dict(kind="consensus"),
                    dict(basis="non-GAAP"), dict(metric="revenue", unit="currency")]:
        other = dict(p, **changes)
        assert f(other, "2026-11-23") is other


def test_azure_restatement_merges_only_the_verified_reclassification_table():
    p = point(entity="MSFT", metric="cloud_revenue", basis="reported",
              scope="Azure product revenue; FY2027重述比较; 非Intelligent Cloud或Microsoft Cloud",
              source_url="https://www.sec.gov/Archives/edgar/data/789019/000119312526380280/d291965dex991.htm")
    october = dict(p, period_end="2026-09-30", source_url="https://www.microsoft.com", definition_version="FY2027-recast")
    other = dict(p, scope="Intelligent Cloud")
    series = analysis._dated_series([p, october, other], date(2026,11,23))
    labels = {(s["scope"],s["definition_version"]):len(s["points"]) for s in series if s["metric"]=="cloud_revenue"}
    assert labels == {(p["scope"],"FY2027-recast"):2,("Intelligent Cloud","v1"):1}


def test_tw_parser_requires_real_table_date_and_converts_thousands():
    page = '<html>114年3月份 出表日期：114/4/10<table><tr><td>6669</td><td>緯穎</td><td>1,234</td><td>0</td><td>0</td></tr></table></html>'
    rows = collect.parse_tw(page, 2025, 3, "https://mopsov.twse.com.tw/test")
    assert rows[0].value == 1234000 and rows[0].currency == "TWD"
    with pytest.raises(ValueError):
        collect.parse_tw(page.replace("出表日期：114/4/10", ""), 2025, 3, "https://mopsov.twse.com.tw/test")
    with pytest.raises(ValueError):
        collect.parse_tw("<h1>Verification required</h1>", 2025, 3, "https://mopsov.twse.com.tw/test")


def test_runpod_fixed_secure_quote_not_utilization(monkeypatch):
    monkeypatch.setattr(collect, "fetch", lambda *a, **kw: {"data": {"gpuTypes": [
        {"displayName": "H100 SXM", "secureCloud": True, "securePrice": 2.5, "id": "h100"},
        {"displayName": "H200 SXM", "secureCloud": False, "securePrice": 1.0, "id": "h200"}]}})
    rows = collect.collect_gpu()
    assert len(rows) == 1 and rows[0].entity == "RUNPOD_H100_SXM" and rows[0].value == 2.5
    assert rows[0].metric == "gpu_hour_price"


def test_azure_excludes_windows_spot_and_divides_gpu_count(monkeypatch):
    linux = dict(type="Consumption", unitOfMeasure="1 Hour", currencyCode="USD", isPrimaryMeterRegion=True,
                 productName="Virtual Machines ND H100 v5 Series Linux", skuName="ND96isr H100 v5", meterName="ND96isr H100 v5",
                 retailPrice=80, meterId="linux", effectiveStartDate="2025-01-01", armSkuName="Standard_ND96isr_H100_v5", armRegionName="eastus")
    monkeypatch.setattr(collect, "fetch", lambda *a, **kw: {"Items": [linux, linux | {"skuName": "Spot"}, linux | {"productName": "Windows"}]})
    assert collect.collect_azure()[0].value == 10



def make_report():
    from backend.app.schemas.compute import AgentReport
    return AgentReport(data_hash=analysis.overview()["data_hash"], as_of="2025-05-01", agent="Local Test Agent",
        overall="Evidence grounded conclusion written by the local Agent, not the web application.",
        summary=[{"id": k, "headline": "Evidence based headline", "text": "Evidence grounded conclusion"} for k in ["earnings", "outlook", "conditions"]],
        panels={k: {"headline": "Evidence based headline", "evidence": "Evidence grounded panel interpretation", "watch": "Next verification conditions"} for k in ["earnings", "demand", "manufacturing", "rental", "power", "quality"]},
        sources=[{"title": "Official quarterly results", "url": "https://example.com/official"}])


def test_read_only_web_and_no_automatic_conclusions():
    client = TestClient(app)
    store.import_batch(batch(point()))
    d = client.get("/api/v1/compute/overview").json()
    assert len(d["panels"]) == 6 and d["analysis"] is None
    assert "summary" not in d and all("interpretation" not in p for p in d["panels"])
    for path in ["collect", "analyze", "import", "prompt"]:
        assert client.post("/api/v1/compute/" + path, json={}).status_code in {404, 405}
    assert not hasattr(service, "analyze") and not hasattr(service, "call_chat")


def test_local_report_preview_publish_and_staleness():
    store.import_batch(batch(point()))
    report = make_report()
    assert service.publish(report)["dry_run"] and store.report() is None
    service.publish(report, dry_run=False)
    d = analysis.overview()
    assert d["analysis"]["payload"]["agent"] == "Local Test Agent" and not d["analysis"]["stale"]
    store.import_batch(batch(point(value=123, published_at="2025-06-01")))
    assert analysis.overview()["analysis"]["stale"]
    with pytest.raises(ValueError):
        service.publish(report, dry_run=False)


def test_old_hosted_model_reports_never_display():
    store.save_report("oldhash", "hosted-model", {"overall": "old machine text", "panels": {}})
    assert store.report() is None and analysis.overview()["analysis"] is None


def test_report_must_include_three_distinct_judgments_and_all_sections():
    report = make_report().model_dump()
    from backend.app.schemas.compute import AgentReport
    report["summary"][0]["id"] = "outlook"
    with pytest.raises(ValidationError):
        AgentReport.model_validate(report)
    report = make_report().model_dump()
    report["panels"].pop("rental")
    with pytest.raises(ValidationError):
        AgentReport.model_validate(report)


def test_report_requires_named_sources_and_structured_agent_interpretation():
    from backend.app.schemas.compute import AgentReport
    for changes in [
        {"sources": ["https://example.com/unnamed"]},
        {"sources": [{"title": "Named source", "url": "http://example.com"}]},
        {"panels": make_report().model_dump()["panels"] | {"power": "Unstructured old text"}},
    ]:
        with pytest.raises(ValidationError):
            AgentReport.model_validate(make_report().model_dump() | changes)


def test_rental_history_keeps_weekly_observations_and_licensing():
    payload = {"meta": {"license": "CC-BY-4.0", "slug": "nvidia-h100", "last_snapshot": "2025-05-01",
                        "provisional_week": "2025-04-28"},
               "data": [{"date": d, "billing_type": "ON_DEMAND", "reservation_months": None,
                         "median_price": p, "provider_count": 8, "offering_count": 20}
                        for d, p in [("2025-04-21", 2.5), ("2025-04-28", 2.6)]]}
    payload["data"].append(payload["data"][0] | {"billing_type": "SPOT", "median_price": .5})
    rows = collect.rental_history_points("GETDEPLOYING_H100", "nvidia-h100", payload)
    assert len(rows) == 2 and all(p.frequency == "weekly" for p in rows)
    assert rows[0].value == 2.5 and "provisional=True" in rows[1].source_excerpt
    payload["meta"]["license"] = "all rights reserved"
    with pytest.raises(ValueError):
        collect.rental_history_points("GETDEPLOYING_H100", "nvidia-h100", payload)


def test_guidance_cannot_be_mislabeled_actual():
    with pytest.raises(ValidationError):
        Observation.model_validate(point(metric="revenue_guidance"))


def test_rebuild_hash_excludes_ingest_metadata_but_includes_earlier_revisions(monkeypatch, tmp_path):
    old, new = point(), point(value=110, published_at="2025-06-01")
    store.import_batch(batch(old, new))
    digest, count = store.fact_identity()
    assert count == 2
    monkeypatch.setattr(store, "DB_PATH", tmp_path / "replay.db")
    store.import_batch(batch(*(p | {"observed_at": "2025-06-03"} for p in (new, old))))
    assert store.fact_identity() == (digest, count)
    store.import_batch(batch(old | {"value": 99, "published_at": "2025-05-05"}))
    assert store.observations()[0]["value"] == 110
    assert store.fact_identity()[0] != digest


def test_legacy_report_requires_exact_match_and_is_point_in_time(monkeypatch):
    store.import_batch(batch(point()))
    raw = store.observations(legacy_order=True)
    original = hashlib.sha256(json.dumps(raw, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    payload = make_report().model_dump(mode="json")
    payload.pop("hash_version")
    monkeypatch.setattr(store, "now", lambda: "2025-05-02T16:01:00Z")  # May 3 locally
    store.save_report(original, "local", payload)
    assert analysis.overview("2025-05-02", compact=True)["analysis"] is None
    result = analysis.overview("2025-05-03", compact=True)
    assert not result["analysis"]["stale"] and original != result["data_hash"]
    store.import_batch(batch(point(value=99, published_at="2025-05-03T16:20:00Z")))
    assert not analysis.overview("2025-05-03", compact=True)["analysis"]["stale"]
    assert analysis.overview("2025-05-04", compact=True)["analysis"]["stale"]
    with pytest.raises(ValueError, match="数据已变化"):
        service.publish(make_report(), dry_run=False)  # today's digest with a May 1 report
    store.save_report("future", "local", payload | {"as_of": "2025-06-01"})
    assert store.report("2025-05-20")["data_hash"] == original


def test_lazy_http_contract_and_provenance():
    store.import_batch(batch(point()))
    client = TestClient(app)
    prefix = "/api/v1/compute"
    home = client.get(prefix + "/overview").json()
    assert all(set(p) == {"title", "id"} for p in home["panels"])
    assert "expectation_vintages" not in home
    query = {"as_of": "2025-05-01", "version": home["data_hash"]}
    url = prefix + "/panels/earnings"
    panel = client.get(url, params=query).json()
    s = panel["series"][0]
    assert s["points"] == [{"period_end": "2025-03-31", "value": 100}] and not s["stale"]
    source_path = url + "/series/" + s["id"]
    evidence = client.get(source_path, params=query).json()["points"]
    assert evidence[0]["source_excerpt"] == point()["source_excerpt"]
    assert client.get(source_path, params={"as_of": "2025-04-30"}).status_code == 404
    assert client.get(prefix + "/overview?full=true").json()["panels"][0]["series"][0]["points"] == evidence
    store.import_batch(batch(point(value=200, published_at="2025-06-01")))
    assert client.get(url, params={"version": query["version"]}).status_code == 409
    assert client.get(url, params=query).status_code == 200


def test_fixed_quarter_eps_only_compares_homogeneous_vintages(monkeypatch):
    import backend.app.schemas.compute as schema
    monkeypatch.setattr(schema, "today", lambda: date(2026, 11, 21))
    def snap(e, day, value, **extra):
        _, start, end = analysis.EPS_TARGETS[e]
        return point(entity=e, period_start=start, period_end=end, metric="eps_consensus", kind="consensus",
                     unit="currency/share", published_at=day, value=value) | extra
    store.import_batch(batch(
        snap("NVDA", "2026-11-18", 1.2), snap("NVDA", "2026-11-18T04:00:00Z", 1.4),
        snap("NVDA", "2026-11-20", 1.25), snap("NVDA", "2026-11-20", 8, source_id="someone-else"),
        snap("NVDA", "2026-11-18", 17, basis="non-GAAP"), snap("AMD", "2026-11-20", 0.9),
        snap("AMD", "2026-11-19", 7, definition_version="another"),
        snap("AMD", "2026-11-17", 2), snap("AMD", "2026-11-17", 8),
        snap("AMD", "2026-11-18", 9, period_start="2026-06-28", period_end="2026-09-26")))
    vintages = store.expectation_vintages("2026-11-21")
    pilot = analysis.eps_pilot(vintages, "2026-11-21")
    cohort = next(c for c in pilot["NVDA"]["cohorts"] if c["count"] == 2)
    assert cohort["delta"] == -.15 and cohort["previous"]["value"] == 1.4
    assert sum(c["delta"] is not None for c in pilot["NVDA"]["cohorts"]) == 1
    assert all(c["delta"] is None for c in pilot["AMD"]["cohorts"])
    assert analysis.eps_pilot(vintages, "2026-11-20") == {}
    assert analysis.eps_pilot([], "2026-11-21")["AMD"]["cohorts"] == []


def test_amazon_ttm_is_not_a_fiscal_year_or_a_quarter():
    facts = [fact(120, "2024-10-01", "2025-09-30"), fact(88, "2024-01-01", "2024-12-31")]
    rows = collect.sec_points("AMZN", sec_payload("PaymentsToAcquireProductiveAssets", facts), as_of="2025-11-02")
    assert {p.period_end.isoformat(): p.frequency for p in rows} == {"2025-09-30": "ttm", "2024-12-31": "annual"}
    # A pre-fix archive can still be replayed; correct in the read model.
    store.import_batch(batch(*(p.model_dump(mode="json") | {"frequency": "annual"} for p in rows)))
    visible = [s for s in analysis.panel_view("demand")["series"] if s["metric"] == "cash_capex"]
    assert [(s["frequency"], [p["period_end"] for p in s["points"]]) for s in visible] == [("annual", ["2024-12-31"])]


def test_sec_rpo_extracts_point_in_time_only():
    facts = [
        {"end": "2025-03-31", "val": 315e9, "filed": "2025-04-30", "form": "10-Q", "accn": "1"},
        {"start": "2025-01-01", "end": "2025-03-31", "val": 99e9, "filed": "2025-04-30", "form": "10-Q", "accn": "2"},
    ]
    rows = collect.sec_points("MSFT", sec_payload("RevenueRemainingPerformanceObligation", facts), as_of="2025-05-05")
    assert len(rows) == 1 and rows[0].metric == "rpo" and rows[0].value == 315e9 and rows[0].period_start is None


def test_calculate_fcf_and_capex_intensity():
    pos = analysis.calculate([
        point(entity="MSFT", metric="operating_cash_flow", value=300),
        point(entity="MSFT", metric="cash_capex", value=120),
    ])
    fcf = next(p for p in pos if p["metric"] == "free_cash_flow")
    ratio = next(p for p in pos if p["metric"] == "capex_to_ocf")
    assert fcf["value"] == 180 and ratio["value"] == 40
    neg = analysis.calculate([
        point(entity="MSFT", metric="operating_cash_flow", value=80),
        point(entity="MSFT", metric="cash_capex", value=120),
    ])
    assert next(p for p in neg if p["metric"] == "free_cash_flow")["value"] == -40
    zero_ocf = analysis.calculate([
        point(entity="MSFT", metric="operating_cash_flow", value=-10),
        point(entity="MSFT", metric="cash_capex", value=50),
    ])
    assert next(p for p in zero_ocf if p["metric"] == "free_cash_flow")["value"] == -60
    assert not any(p["metric"] == "capex_to_ocf" for p in zero_ocf)


def test_collect_valuation_respects_currency_and_feeds_panel_and_pulse(monkeypatch):
    import backend.app.schemas.compute as schema
    for mod in (schema, collect, store):
        monkeypatch.setattr(mod, "today", lambda: date(2026, 11, 21))
    sample = {
        "NVDA": {"forwardPE": 28.5, "trailingPE": 42.1, "enterpriseToEbitda": 33.2, "marketCap": 3.4e12},
        "TSM": {"forwardPE": 21.0, "trailingPE": 26.4, "enterpriseToEbitda": 14.5, "marketCap": 9.8e11},
    }
    monkeypatch.setattr(collect, "_fetch_yf_info", lambda entity, day, force=False: sample.get(entity, {}))
    monkeypatch.setattr(collect, "_fetch_finnhub_metrics", lambda *a, **kw: {})
    rows = collect.collect_valuation()
    assert not any(r.entity == "TSM" and r.metric == "market_cap" for r in rows)
    tsm_pe = next(r for r in rows if r.entity == "TSM" and r.metric == "forward_pe")
    nvda_mc = next(r for r in rows if r.entity == "NVDA" and r.metric == "market_cap")
    assert tsm_pe.currency is None and nvda_mc.currency == "USD"
    store.import_batch(ObservationBatch(observations=rows))
    panel = analysis.panel_view("earnings", as_of="2026-11-21")
    assert panel["valuation"]["NVDA"]["forward_pe"] == 28.5
    assert "market_cap" not in panel["valuation"]["TSM"]
    home = analysis.overview(as_of="2026-11-21", compact=True)
    nvda_pulse = next(r for r in home["pulse"]["earnings_leaders"] if r["entity"] == "NVDA")
    assert nvda_pulse["forward_pe"]["value"] == 28.5
