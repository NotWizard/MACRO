"""Real read-before-write verification on a temporary Circle DB; no external I/O."""
import threading
import time
import sys
from types import SimpleNamespace

import pytest

from backend.app.core import crcl_collect as collect, crcl_db


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(crcl_db, "CRCL_DB_PATH", tmp_path / "circle.db")
    crcl_db.ensure_schema()


def test_audit_labels_only_genuine_changes(db):
    def check(points):
        n = collect._write_points("fixture", "usdc_circ", points, time.time())
        return n, crcl_db.get_logs(limit=1)[0]["message"]

    n, msg = check([("2026-10-01", 3), ("2026-10-03", 5)])
    assert n == 2 and "首次入库" in msg and "无 → 2026-10-03" in msg
    n, msg = check([("2026-10-03", 99), ("2026-10-03", 5), ("2026-10-04", float("nan"))])
    assert n == 1 and "返回值相同" in msg and "新增末期 0" in msg
    n, msg = check([("2026-10-01", 0), ("2026-10-02", 4)])
    assert "仅补修历史" in msg and "补历史缺口 1，修订已有值 1" in msg
    assert "本次来源至 2026-10-02" in msg and "2026-10-03 → 2026-10-03" in msg
    assert "来源未覆盖库末期" in msg
    n, msg = check([("2026-10-02", 6), ("2026-10-04", 0)])
    assert "末期推进" in msg and "新增末期 1，补历史缺口 0，修订已有值 1" in msg
    assert [p["value"] for p in crcl_db.get_series("usdc_circ")] == [0, 6, 5, 0]
    with pytest.raises(ValueError):
        check([])


def test_treasury_logs_each_tenor_and_unverified_years(db, monkeypatch):
    year = collect.datetime.now(collect.timezone.utc).year
    crcl_db.upsert_points("treasury_3m", [(f"{year}-01-02", 3)])
    crcl_db.upsert_points("treasury_6m", [(f"{year}-01-02", 9)])

    def fake_get(url, **_):
        if f"/{year}/" not in url:
            raise ValueError("fixture history unavailable")
        return SimpleNamespace(raise_for_status=lambda: None, text=f"Date,3 Mo,6 Mo\n01/02/{year},3,4\n")

    monkeypatch.setattr(collect.httpx, "get", fake_get)
    assert collect.collect_treasury("fixture") == 2
    logs = {r["source"]: r for r in crcl_db.get_logs(run_id="fixture")}
    assert "返回值相同" in logs["treasury_3m"]["message"]
    assert "仅补修历史" in logs["treasury_6m"]["message"]
    assert logs["treasury_1y"]["status"] == "error"
    assert logs["treasury_csv"]["status"] == "partial"
    assert str(year - 1) in logs["treasury_csv"]["message"]


def test_interrupted_run_preserves_completed_readbacks_and_names_unattempted(db, monkeypatch):
    stop = threading.Event()

    def first(run_id):
        stop.set()
        return collect._write_points(run_id, "usdc_circ", [("2026-10-01", 2)], time.time())

    monkeypatch.setattr(collect, "collect_usdc_circ", first)
    result = collect._collect_all_locked(None, stop)
    assert result["status"] == "cancelled"
    assert "美债收益率" in result["not_attempted"] and "USDC 流通量历史" not in result["not_attempted"]
    assert any("首次入库" in row["message"] for row in result["steps"])


def test_stock_fallback_only_verifies_missing_column(db, monkeypatch):
    import pandas as pd
    day = pd.to_datetime(["2026-10-01"])
    main = pd.DataFrame({"date": day, "close": [10.0]})
    alternative = pd.DataFrame({"Close": [99.0], "Volume": [25.0]}, index=day)
    monkeypatch.setitem(sys.modules, "akshare", SimpleNamespace(stock_us_daily=lambda **kw: main))
    ticker = SimpleNamespace(history=lambda **kw: alternative)
    monkeypatch.setitem(sys.modules, "yfinance", SimpleNamespace(Ticker=lambda name: ticker))
    assert collect.collect_crcl_stock("fixture") == 2
    assert crcl_db.get_series("crcl_close")[0]["value"] == 10
    logs = [r for r in crcl_db.get_logs(run_id="fixture") if r["status"] == "ok"]
    assert [(r["source"], r["message"].split()[0]) for r in logs] == [
        ("yfinance_crcl", "crcl_volume"), ("akshare_crcl", "crcl_close")]
