"""CRCL monitor collectors.

Each source is isolated: failures are logged to collect_log and never raised,
so one dead source does not block the others. No fabricated data — a failed
source simply produces no points and an error log row.

Sources (all free, no API key):
- DefiLlama   stablecoins.llama.fi        USDC 流通量历史 + 稳定币总盘历史
- Treasury    home.treasury.gov CSV       3M/6M/1Y 美债收益率曲线（日频）
- AKShare     stock_us_daily('CRCL')      CRCL 日线 OHLCV
- yfinance    Ticker('CRCL').info         市值 / TTM P/E / 前瞻 P/E / P/S 快照

Two concurrency guarantees (F6), both enforced in ``collect_all``:
* SINGLE-FLIGHT — an OS ``flock`` on ``data/.crcl_collect.lock`` (a different
  file from the macro refresh lock). N clicks used to start N concurrent full
  collections all writing crcl_monitor.db; now the loser returns "busy"
  immediately and the startup collection can never stampede a user-triggered one.
* ENFORCEABLE TIMEOUT — the httpx sources already pass ``timeout=30``, but
  ``ak.stock_us_daily`` goes through akshare's internal *bare* ``requests.get``
  (no timeout) and yfinance is equally uncontrolled, so a black-holed host used
  to pin the calling thread forever. Those three calls now run behind
  ``_call_with_timeout``.
"""

import logging
import math
import os
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import httpx

from backend.app.core import crcl_db
from backend.app.core.locking import crcl_collect_lock

logger = logging.getLogger(__name__)

DEFILLAMA_TIMEOUT = 30
TREASURY_YEARS = 2  # 当年 + 上一年，用于回填与跨年连续

# Wall-clock ceiling for ONE uncontrollable third-party blocking call
# (akshare / yfinance). Env-overridable, same pattern as REFRESH_TIMEOUT_S.
THIRD_PARTY_TIMEOUT_S = int(os.getenv("CRCL_STEP_TIMEOUT_S", "60"))


def _call_with_timeout(fn, timeout: int | None = None):
    """Call ``fn()`` with an enforceable wall-clock ceiling.

    Python cannot interrupt a thread blocked in a socket read, so the ceiling is
    enforced by *waiting* on a DAEMON worker and giving up on it: on timeout a
    ``TimeoutError`` is raised to the caller (which logs it as a failed source
    and moves on) while the hung thread is ABANDONED. That leak is deliberate
    and bounded — it is one daemon thread per hung call, it holds no lock and no
    DB connection, it dies with the process, and being daemon it never delays
    interpreter shutdown. The alternative (a subprocess per call) buys real
    cancellation at the cost of re-importing akshare/yfinance every time.
    """
    box: dict = {}
    limit = THIRD_PARTY_TIMEOUT_S if timeout is None else timeout

    def _run():
        try:
            box["value"] = fn()
        except BaseException as e:  # noqa: BLE001 — re-raised in the caller
            box["error"] = e

    t = threading.Thread(target=_run, daemon=True, name="crcl-thirdparty")
    t.start()
    t.join(limit)
    if t.is_alive():
        raise TimeoutError(f"第三方调用超时（>{limit} 秒）")
    if "error" in box:
        raise box["error"]
    return box["value"]


METRIC_LABELS = {
    "usdc_circ": ("USDC 流通量", "美元", "DefiLlama /stablecoin/2", "日"),
    "usdt_circ": ("USDT 流通量", "美元", "DefiLlama /stablecoin/1", "日"),
    "stablecoin_total": ("稳定币总盘历史", "美元", "DefiLlama /stablecoincharts/all", "日"),
    "treasury_3m": ("美债收益率 3M", "%", "Treasury.gov 年度 CSV", "日"),
    "treasury_6m": ("美债收益率 6M", "%", "Treasury.gov 年度 CSV", "日"),
    "treasury_1y": ("美债收益率 1Y", "%", "Treasury.gov 年度 CSV", "日"),
    "crcl_close": ("CRCL 收盘价", "美元", "AKShare stock_us_daily", "日"),
    "btc_close": ("BTC 收盘价", "美元", "yfinance BTC-USD", "日"),
    "eurc_circ": ("EURC 流通量", "欧元", "DefiLlama /stablecoincharts/all?stablecoin=50", "日"),
    "crcl_volume": ("CRCL 成交量", "股", "AKShare stock_us_daily", "日"),
    "arc_tvl": ("Arc DeFi 锁仓量", "美元", "DefiLlama /v2/historicalChainTvl/Arc", "日"),
    "arc_stablecoins": ("Arc 稳定币市值", "美元", "DefiLlama /stablecoincharts/Arc", "日"),
    "arc_dex_volume": ("Arc DEX 成交量", "美元", "DefiLlama /overview/dexs/Arc", "日"),
}

ARC_MAINNET = "2026-09-16"
_ARC_URLS = {
    "arc_tvl": "https://api.llama.fi/v2/historicalChainTvl/Arc",
    "arc_stablecoins": "https://stablecoins.llama.fi/stablecoincharts/Arc",
    "arc_dex_volume": "https://api.llama.fi/overview/dexs/Arc?excludeTotalDataChartBreakdown=true",
}

def _log(run_id: str, source: str, status: str, message: str, started: float) -> None:
    crcl_db.add_log(run_id, source, status, message, int((time.time() - started) * 1000))


def _iso_from_ts(ts) -> str:
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")


def _write_points(run_id, metric, points, started, source=None):
    changes = crcl_db.upsert_points(metric, points)
    if changes is None:
        raise ValueError(f"{metric}: 无有效数据点")
    if changes.previous_end is None:
        outcome = "首次入库"
    elif changes.appended:
        outcome = "末期推进"
    elif changes.backfilled or changes.revised:
        outcome = "仅补修历史"
    else:
        outcome = "返回值相同"
    end = max(changes.previous_end or "", changes.source_end)
    message = (f"{metric} · {outcome}；库末期 {changes.previous_end or '无'} → {end}；"
               f"本次来源至 {changes.source_end}，核对 {changes.checked} 期：新增末期 {changes.appended}，"
               f"补历史缺口 {changes.backfilled}，修订已有值 {changes.revised}")
    if changes.source_end < end:
        message += "；来源未覆盖库末期"
    _log(run_id, source or metric, "ok", message, started)
    return changes.checked  # success includes a recheck with zero changes


def collect_usdc_circ(run_id: str) -> int:
    """USDC 流通量历史（DefiLlama 聚合端点，stablecoin=2，已去跨链桥重复）。"""
    t0 = time.time()
    try:
        r = httpx.get(
            "https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=2",
            timeout=DEFILLAMA_TIMEOUT,
            follow_redirects=True,
        )
        r.raise_for_status()
        points = []
        for row in r.json():
            v = (row.get("totalCirculatingUSD") or {}).get("peggedUSD")
            if v is not None:
                points.append((_iso_from_ts(row["date"]), float(v)))
        return _write_points(run_id, "usdc_circ", points, t0, "defillama_usdc")
    except Exception as e:  # noqa: BLE001 — collector must never raise
        _log(run_id, "defillama_usdc", "error", f"{type(e).__name__}: {e}", t0)
        return 0


def collect_usdt_circ(run_id: str) -> int:
    """USDT 流通量历史（DefiLlama 聚合端点，stablecoin=1，竞争份额对照）。"""
    t0 = time.time()
    try:
        r = httpx.get(
            "https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=1",
            timeout=DEFILLAMA_TIMEOUT,
            follow_redirects=True,
        )
        r.raise_for_status()
        points = []
        for row in r.json():
            v = (row.get("totalCirculatingUSD") or {}).get("peggedUSD")
            if v is not None:
                points.append((_iso_from_ts(row["date"]), float(v)))
        return _write_points(run_id, "usdt_circ", points, t0, "defillama_usdt")
    except Exception as e:  # noqa: BLE001
        _log(run_id, "defillama_usdt", "error", f"{type(e).__name__}: {e}", t0)
        return 0


def collect_btc_close(run_id: str) -> int:
    """BTC-USD 日线收盘价（yfinance，加密市场周期水位对照）。"""
    t0 = time.time()
    try:
        import yfinance as yf

        h = _call_with_timeout(lambda: yf.Ticker("BTC-USD").history(period="5y", auto_adjust=False))
        if h is None or h.empty or "Close" not in h:
            raise ValueError("BTC-USD 未返回可用日线")
        points = [
            (d.strftime("%Y-%m-%d"), float(v))
            for d, v in zip(h.index, h["Close"])
            if v is not None and math.isfinite(float(v)) and float(v) > 0
        ]
        return _write_points(run_id, "btc_close", points, t0, "yfinance_btc")
    except Exception as e:  # noqa: BLE001
        _log(run_id, "yfinance_btc", "error", f"{type(e).__name__}: {e}", t0)
        return 0


def collect_eurc_circ(run_id: str) -> int:
    """EURC 流通量历史（DefiLlama 聚合端点，stablecoin=50，欧元计价）。"""
    t0 = time.time()
    try:
        r = httpx.get(
            "https://stablecoins.llama.fi/stablecoincharts/all?stablecoin=50",
            timeout=DEFILLAMA_TIMEOUT,
            follow_redirects=True,
        )
        r.raise_for_status()
        points = []
        for row in r.json():
            v = (row.get("totalCirculating") or {}).get("peggedEUR")
            if v is not None:
                points.append((_iso_from_ts(row["date"]), float(v)))
        return _write_points(run_id, "eurc_circ", points, t0, "defillama_eurc")
    except Exception as e:  # noqa: BLE001
        _log(run_id, "defillama_eurc", "error", f"{type(e).__name__}: {e}", t0)
        return 0


def collect_stablecoin_total(run_id: str) -> int:
    """稳定币总盘历史（DefiLlama charts/all，全链合计）。"""
    t0 = time.time()
    try:
        r = httpx.get(
            "https://stablecoins.llama.fi/stablecoincharts/all",
            timeout=DEFILLAMA_TIMEOUT,
            follow_redirects=True,
        )
        r.raise_for_status()
        points = []
        for row in r.json():
            v = (row.get("totalCirculatingUSD") or {}).get("peggedUSD")
            if v is not None:
                points.append((_iso_from_ts(row["date"]), float(v)))
        return _write_points(run_id, "stablecoin_total", points, t0, "defillama_total")
    except Exception as e:  # noqa: BLE001
        _log(run_id, "defillama_total", "error", f"{type(e).__name__}: {e}", t0)
        return 0


def collect_arc(run_id: str) -> int:
    """Mainnet daily history. DEX uses completed UTC days, not a rolling 24h quote."""
    today = datetime.now(timezone.utc).date().isoformat()

    def fetch(item):
        metric, url = item
        started = time.time()
        try:
            response = httpx.get(url, timeout=DEFILLAMA_TIMEOUT, follow_redirects=True)
            response.raise_for_status()
            data = response.json()
            if metric == "arc_tvl":
                observations = ((r["date"], r.get("tvl")) for r in data)
            elif metric == "arc_stablecoins":
                observations = ((r["date"], (r.get("totalCirculatingUSD") or {}).get("peggedUSD")) for r in data)
            else:
                observations = iter(data["totalDataChart"])
            points = []
            for ts, raw_value in observations:
                day = _iso_from_ts(ts)
                if raw_value is None or not ARC_MAINNET <= day <= today:
                    continue
                if metric == "arc_dex_volume" and day == today:
                    continue
                value = float(raw_value)
                if math.isfinite(value) and value >= 0:
                    points.append((day, value))
            return _write_points(run_id, metric, points, started)
        except Exception as e:  # same isolation as the other CRCL steps
            _log(run_id, metric, "error", f"{type(e).__name__}: {e}", started)
            return 0

    with ThreadPoolExecutor(max_workers=len(_ARC_URLS)) as executor:
        return sum(executor.map(fetch, _ARC_URLS.items()))


def collect_treasury(run_id: str) -> int:
    """短端美债收益率（Treasury.gov 年度 CSV，取 3M/6M/1Y 三列）。"""
    t0 = time.time()
    import io

    import pandas as pd

    year_now = datetime.now(timezone.utc).year
    cols = {"3 Mo": "treasury_3m", "6 Mo": "treasury_6m", "1 Yr": "treasury_1y"}
    total = 0
    periods = {metric: [] for metric in cols.values()}
    missing = {metric: [] for metric in cols.values()}
    for year in range(year_now, year_now - TREASURY_YEARS, -1):
        try:
            url = (
                "https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
                f"daily-treasury-rates.csv/{year}/all?type=daily_treasury_yield_curve"
                f"&field_tdr_date_value={year}&page&_format=csv"
            )
            r = httpx.get(url, timeout=DEFILLAMA_TIMEOUT, follow_redirects=True)
            r.raise_for_status()
            df = pd.read_csv(io.StringIO(r.text))
            df["date"] = pd.to_datetime(df["Date"], format="%m/%d/%Y").dt.strftime("%Y-%m-%d")
            for src, metric in cols.items():
                values = pd.to_numeric(df[src], errors="coerce") if src in df else []
                points = [(d, float(v)) for d, v in zip(df["date"], values) if pd.notna(d) and math.isfinite(v)]
                if points:
                    periods[metric].extend(points)
                else:
                    missing[metric].append(year)
        except Exception as e:  # noqa: BLE001
            for metric in cols.values():
                missing[metric].append(year)
            logger.warning("[crcl] Treasury %s: %s", year, e)
    for metric, points in periods.items():
        try:
            total += _write_points(run_id, metric, points, t0)
        except Exception as e:  # the other tenors still get their independent readback
            _log(run_id, metric, "error", f"未核实：{e}", t0)
            if not missing[metric]:
                missing[metric].extend(range(year_now, year_now - TREASURY_YEARS, -1))
    gaps = [f"{metric}：{','.join(map(str, years))}" for metric, years in missing.items() if years]
    if gaps:
        _log(run_id, "treasury_csv", "partial" if total else "error",
             "以下序列、年份未核实：" + "；".join(gaps), t0)
    else:
        _log(run_id, "treasury_csv", "ok", f"核对 {TREASURY_YEARS} 年返回范围；变更见各期限日志", t0)
    return total


def collect_crcl_stock(run_id: str) -> int:
    """CRCL 日线。主源 AKShare（新浪端点偶发不可达），备用 yfinance。"""
    t0 = time.time()
    verified = {}

    def write_columns(source, started, dates, frame, columns):
        for metric, col in columns.items():
            if metric in verified or col not in frame:
                continue
            points = [(d.strftime("%Y-%m-%d"), float(v)) for d, v in zip(dates, frame[col]) if v is not None]
            verified[metric] = _write_points(run_id, metric, points, started, source)
        if len(verified) < 2:
            raise ValueError("缺少收盘价或成交量")

    try:
        import akshare as ak

        # akshare's stock_us_daily uses a BARE requests.get (no timeout) → an
        # unreachable Sina endpoint would block this thread forever.
        df = _call_with_timeout(lambda: ak.stock_us_daily(symbol="CRCL"))
        write_columns("akshare_crcl", t0, df["date"], df, {"crcl_close": "close", "crcl_volume": "volume"})
        return sum(verified.values())
    except Exception as e:  # noqa: BLE001
        _log(run_id, "akshare_crcl", "error", f"主源失败，转备用源 {type(e).__name__}", t0)
    # 备用源：yfinance
    t1 = time.time()
    try:
        import yfinance as yf

        h = _call_with_timeout(lambda: yf.Ticker("CRCL").history(period="max", auto_adjust=False))
        write_columns("yfinance_crcl", t1, h.index, h, {"crcl_close": "Close", "crcl_volume": "Volume"})
    except Exception as e:  # noqa: BLE001
        missing = ", ".join(sorted({"crcl_close", "crcl_volume"} - verified.keys()))
        _log(run_id, "yfinance_crcl", "partial" if verified else "error", f"{missing} 未核实：{type(e).__name__}: {e}", t1)
    return sum(verified.values())


def collect_valuation_snapshot(run_id: str) -> bool:
    """CRCL 估值快照（yfinance：市值/TTM P/E/前瞻 P/E/P-S/52 周区间）。"""
    t0 = time.time()
    try:
        import yfinance as yf

        info = _call_with_timeout(lambda: yf.Ticker("CRCL").info)
        snap = {
            "price": info.get("currentPrice"),
            "market_cap": info.get("marketCap"),
            "trailing_pe": info.get("trailingPE"),
            "forward_pe": info.get("forwardPE"),
            "ps_ttm": info.get("priceToSalesTrailing12Months"),
            "week52_low": info.get("fiftyTwoWeekLow"),
            "week52_high": info.get("fiftyTwoWeekHigh"),
            "pe_note": "Yahoo Finance 口径；trailingPE 受一次性项目影响，与 WSJ 等口径存在差异",
        }
        if not any(isinstance(snap[k], (int, float)) and math.isfinite(snap[k])
                   for k in ("price", "market_cap", "trailing_pe", "forward_pe", "ps_ttm")):
            raise ValueError("估值接口未返回可用核心字段")
        crcl_db.set_snapshot("valuation", snap)
        _log(run_id, "yfinance_valuation", "ok", "已读取估值快照（非历史序列）", t0)
        return True
    except Exception as e:  # noqa: BLE001
        _log(run_id, "yfinance_valuation", "error", f"{type(e).__name__}: {e}", t0)
        return False


def update_circ_snapshot(run_id: str) -> None:
    """把流通量/总盘最新值与 USDC 市占率写入 snapshot，供 KPI 区直接读取。"""
    t0 = time.time()
    try:
        snap = {}
        usdc = crcl_db.get_series("usdc_circ")
        if usdc:
            snap["usdc_circ"] = usdc[-1]["value"]
            snap["usdc_circ_date"] = usdc[-1]["date"]
        usdt = crcl_db.get_series("usdt_circ")
        if usdt:
            snap["usdt_circ"] = usdt[-1]["value"]
            snap["usdt_circ_date"] = usdt[-1]["date"]
        total = crcl_db.get_series("stablecoin_total")
        if total:
            snap["stablecoin_total"] = total[-1]["value"]
            snap["stablecoin_total_date"] = total[-1]["date"]
        if usdc and total:
            tot_by_date = {p["date"]: p["value"] for p in total if p["value"] > 0}
            common = next(((p["value"], tot_by_date[p["date"]]) for p in reversed(usdc) if p["date"] in tot_by_date), None)
            if common:
                snap["usdc_share_pct"] = round(common[0] / common[1] * 100, 2)
        eurc = crcl_db.get_series("eurc_circ")
        if eurc:
            snap["eurc_circ"] = eurc[-1]["value"]
            snap["eurc_circ_date"] = eurc[-1]["date"]
        if snap:
            crcl_db.set_snapshot("stablecoins", snap)
            _log(run_id, "snapshot_stablecoins", "ok", "按库内各序列末期生成展示快照，非再次核验来源", t0)
    except Exception as e:  # noqa: BLE001
        _log(run_id, "snapshot_stablecoins", "error", f"{type(e).__name__}: {e}", t0)


def collect_all(progress_cb=None, stop_event=None) -> dict:
    """Run all collectors + alert evaluation. Returns a summary dict.

    SINGLE-FLIGHT (F6): the whole collection is wrapped in an OS ``flock`` on
    ``data/.crcl_collect.lock``, so a second caller — another click, another tab,
    or the startup collection racing a user-triggered one — returns
    ``status="busy"`` INSTEAD of starting a second full network collection
    against the same DB. Acquisition is atomic and non-blocking (no
    check-then-act window), and the kernel drops the lock if the process dies.
    ``stop_event`` (threading.Event) is checked between steps for cooperative
    cancellation when the SSE client disconnects.
    """
    try:
        with crcl_collect_lock():
            return _collect_all_locked(progress_cb, stop_event)
    except BlockingIOError:
        logger.info("[crcl] 采集已在进行中，本次请求返回 busy")
        return {"status": "busy", "msg": "已有采集在进行中，请稍候…",
                "run_id": None, "steps": [], "alerts_changed": []}


def _collect_all_locked(progress_cb, stop_event) -> dict:
    """Body of collect_all, executed while holding the CRCL collect lock."""
    from backend.app.core import crcl_alerts

    crcl_db.ensure_schema()
    run_id = uuid.uuid4().hex[:8]
    steps = [
        ("USDC 流通量历史", collect_usdc_circ),
        ("USDT 流通量历史", collect_usdt_circ),
        ("稳定币总盘历史", collect_stablecoin_total),
        ("EURC 流通量历史", collect_eurc_circ),
        ("美债收益率", collect_treasury),
        ("CRCL 日线", collect_crcl_stock),
        ("BTC 日线", collect_btc_close),
        ("Arc 主网", collect_arc),
    ]
    steps.append(("估值快照", collect_valuation_snapshot))
    failed = []
    for i, (name, fn) in enumerate(steps):
        # Cancellation is BETWEEN steps: a thread blocked in a socket read cannot
        # be interrupted (the per-call ceiling in _call_with_timeout bounds it).
        if stop_event is not None and stop_event.is_set():
            remaining = [label for label, _ in steps[i:]]
            _log(run_id, "collection", "cancelled", "取消，以下未尝试：" + "、".join(remaining), time.time())
            return {"status": "cancelled", "msg": "采集已取消（客户端断开）",
                    "run_id": run_id, "steps": crcl_db.get_logs(run_id=run_id), "not_attempted": remaining,
                    "alerts_changed": []}
        if not fn(run_id):
            failed.append(name)
        if progress_cb:
            progress_cb((i + 1) / (len(steps) + 1))
    successful = len(steps) - len(failed)
    logs = crcl_db.get_logs(run_id=run_id)
    if any(l["source"] == "treasury_csv" and l["status"] == "partial" for l in logs):
        failed.append("美债部分年份")
    if any(l["source"] == "yfinance_crcl" and l["status"] == "partial" for l in logs):
        failed.append("CRCL 部分日线")
    if "Arc 主网" not in failed:
        failed.extend(METRIC_LABELS[l["source"]][0] for l in logs
                      if l["source"] in _ARC_URLS and l["status"] == "error")
    changed = []
    if successful:
        update_circ_snapshot(run_id)
        changed = crcl_alerts.evaluate(run_id)
    summary = {"status": "ok" if successful else "error", "run_id": run_id,
               "alerts_changed": changed}
    summary["msg"] = f"CRCL 有 {successful} 项采集返回数据；各序列变更见日志" if successful else "CRCL 未取得可用数据"
    if failed:
        summary["msg"] += f" ｜ 未完整更新：{'、'.join(failed)}"
    summary["scope_note"] = "仅核对自动来源返回的范围；估值为快照，人工财报、Arc 月度手续费与 RWA 样本、里程碑不在本轮验收范围。"
    summary["steps"] = [
        {"source": l["source"], "status": l["status"], "message": l["message"]}
        for l in logs
    ]
    if progress_cb:
        progress_cb(1.0)
    return summary


def schedule_startup_collection() -> None:
    """Non-blocking startup hook (called from FastAPI lifespan).

    Cannot stampede a user-triggered collect: it goes through the SAME
    single-flight lock, so whichever starts second simply returns "busy"
    (and this thread exits) instead of running a duplicate collection.
    Skippable via CRCL_STARTUP_COLLECT=0 (used by tests).
    """
    if os.getenv("CRCL_STARTUP_COLLECT", "1") == "0":
        return

    def _bg():
        try:
            result = collect_all()
            if result.get("status") == "busy":
                logger.info("[crcl] 启动采集跳过：已有采集在进行中")
        except Exception:  # noqa: BLE001 — startup must never crash
            logger.exception("[crcl] 启动采集异常")

    threading.Thread(target=_bg, daemon=True, name="crcl-startup").start()
