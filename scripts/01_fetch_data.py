#!/usr/bin/env python3
"""
中国宏观经济数据采集脚本
从 AKShare 拉取所有宏观指标数据，清洗后存入 SQLite
"""

import argparse
import json
import logging
import sqlite3
import os
import sys
import threading
import time
import warnings
from datetime import date, datetime
from logging.handlers import RotatingFileHandler

import akshare as ak
import pandas as pd
import numpy as np
import requests

warnings.filterwarnings("ignore")

# allow `import _pipeline` whether run as a script or imported
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _pipeline import (  # noqa: E402
    DB_PATH as _LIVE_DB,
    STAGING_PATH as _STAGING,
    MANIFEST_PATH,
    TABLE_SPECS,
    iso_ts,
    backup_db,
    open_staging,
    commit_staging,
    discard_staging,
    write_manifest,
    run_derived,
    enforce_indexes,
    observation_changes,
    spec_key,
    table_distinct_keys,
    validate,
)
from release_calendar import TABLE_CALENDAR, should_fetch  # noqa: E402
import dual_sources  # noqa: E402
from signal_history import append_signal_history  # noqa: E402
from nifd_leverage import nifd_supplement_df  # noqa: E402
from pbc_shrzgm import pbc_shrzgm_supplement_df  # noqa: E402 — 单一真相源（01+04 共用）
from nbs_release import (  # noqa: E402
    fetch_employment_history as _fetch_employment_history,
    fetch_pmi_details as _fetch_nbs_pmi_details,
    fetch_ppi_headlines as _fetch_nbs_ppi_headlines,
    fetch_ppi_history as _fetch_ppi_history,
    fetch_real_estate_activity as _fetch_nbs_real_estate_activity,
)
from _specs import DATE_PARSERS, FETCH_SPECS, pick_curve_table, to_num  # noqa: E402

DB_PATH = os.path.join(os.path.dirname(__file__), "..", "data", "macro_data.db")


def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}")


# Structured run logger, separate from the human-facing stdout `log()` above
# (which the refresh driver parses for ✅ progress). Emits to stderr so a failed
# run leaves a record even when stdout is discarded; a partial failure logs an
# ERROR line. Messages stay plain ASCII so they never trip the driver's stdout
# parsing (no ✅, no "计划抓取 N/").
logger = logging.getLogger("fetch_data")
if not logger.handlers:
    logger.setLevel(logging.INFO)
    _sh = logging.StreamHandler(sys.stderr)
    _sh.setFormatter(logging.Formatter("%(asctime)s %(name)s %(levelname)s %(message)s"))
    logger.addHandler(_sh)
    logger.propagate = False


def _attach_file_log():
    """Best-effort: also persist run logs to data/logs/fetch.log (rotating) so a
    scheduled run whose stderr is discarded still leaves a durable record. A
    logging-setup failure must never abort a data run."""
    try:
        log_dir = os.path.join(os.path.dirname(__file__), "..", "data", "logs")
        os.makedirs(log_dir, exist_ok=True)
        fh = RotatingFileHandler(os.path.join(log_dir, "fetch.log"),
                                 maxBytes=1_000_000, backupCount=3, encoding="utf-8")
        fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        logger.addHandler(fh)
    except Exception:
        pass


# Per-run audit manifest, populated by save_to_db and flushed by main().
_MANIFEST = {"ts": None, "akshare": None, "tables": {}, "sources": []}


def _read_prev_manifest():
    """读上次 data/last_run.json（任何读取失败视为空），用于沿用 sources 的
    consecutive_failures / last_success。模式同 core/refresh.read_manifest_summary。"""
    try:
        m = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
        return m if isinstance(m, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save_to_db(df, table_name, conn, if_exists="replace"):
    """Validation-gated write to the STAGING connection.

    A fetched df must clear validate() (non-empty, min_rows, required cols not
    all-NaN, unique grain key, no series loss, no grain-key erosion) before it
    may replace the table. On any failure the previously-good staging table is
    kept and the outcome recorded in _MANIFEST — bad data never overwrites good
    data.

    After a successful load the table's grain is re-materialised as a UNIQUE
    index: ``to_sql(if_exists="replace")`` drops the table (and therefore every
    index on it), which is why the live DB had 0 indexes and no uniqueness
    constraint at all. The index is created BEFORE the manifest says "updated"
    so a constraint failure is reported as a fetch failure, never as success.
    """
    prev = table_distinct_keys(conn, table_name)
    ok, reason = validate(df, table_name, prev)
    if ok and prev:
        old_columns = {r[1] for r in conn.execute(f"PRAGMA table_info([{table_name}])")}
        for col in TABLE_SPECS.get(table_name, {}).get("required", []):
            if col == "date" or col not in old_columns:
                continue
            last = conn.execute(
                f"SELECT MAX(date) FROM [{table_name}] WHERE [{col}] IS NOT NULL"
            ).fetchone()[0]
            newest = df.loc[df[col].notna(), "date"].max()
            if last and pd.Timestamp(newest) < pd.Timestamp(last):
                ok, reason = False, f"{col}: period regressed ({str(newest)[:10]} < {str(last)[:10]})"
                break
    if not ok:
        _MANIFEST["tables"][table_name] = {
            "status": "kept_previous",
            "reason": reason,
            "prev_distinct_dates": prev,
        }
        log(f"  ⏭️  {table_name}: kept previous (prev {prev} keys) — {reason}")
        return
    old = pd.read_sql_query(f"SELECT * FROM [{table_name}]", conn) if prev else pd.DataFrame()
    changes = observation_changes(old, df, spec_key(table_name))
    df.to_sql(table_name, conn, if_exists=if_exists, index=False)
    index = enforce_indexes(conn, table_name)
    _MANIFEST["tables"][table_name] = {
        "status": "updated",
        "new_rows": int(len(df)),
        "prev_distinct_dates": prev,
        "unique_index": index,
        "checks": "pass",
        "changes": changes,
    }
    log(f"  ✅ {table_name}: {len(df)} rows → staging (prev {prev} keys)")


# ─────────────────────────────────────────────
# 0. 墙钟护栏（P-H1：每表硬超时 + 有界重试 + 整轮截止）
# ─────────────────────────────────────────────
# 为什么必须由调用方设界：ak.macro_china_* / ak.stock_us_daily 内部是裸
# requests.get(url)，没有任何 timeout 参数可传，一个被黑洞的主机能让整轮采集
# 永久挂住（launchd 因此不再启动下一次实例 → 调度静默死亡）。
# 单位秒；可用环境变量按机器/网络调整（默认值按现网单表耗时留足余量）。
FETCH_TIMEOUT_S = float(os.getenv("FETCH_TIMEOUT_S", "120"))
# 单表覆盖：内部还要串/并发多次 HTTP 的表给更宽预算
# （bond_yield 21 年×每年 30s、house_price 10 城、demographics 4 次 World Bank×60s）
TABLE_TIMEOUT_S = {
    "bond_yield": 240.0,
    "house_price": 240.0,
    "demographics": 300.0,
    "fiscal": 180.0,
    "household_income": 180.0,
    "external_demand": 180.0,
    "pmi_detail": 180.0,
    "real_estate_activity": 300.0,
    "domestic_demand": 180.0,
}
# 取数阶段总预算（子进程也受 API 硬超时约束；留时间校验与提交）
FETCH_RUN_BUDGET_S = float(os.getenv("FETCH_RUN_BUDGET_S", "1500"))
FETCH_ATTEMPTS = 2          # 首次 + 1 次重试（瞬时网络抖动/WAF 偶发 403）
FETCH_BACKOFF_S = 5.0       # 指数退避基数：5s → 10s → …
FETCH_GAP_S = 1.5           # 表间小停顿，避免连续 16 次请求触发 WAF 限流


class FetchTimeout(Exception):
    """A fetcher outlived its per-table wall-clock budget."""


def plan_timeout(name, remaining_s, default_s=None, overrides=None):
    """Per-table wall-clock budget, clamped by what is left of the run budget.
    Returns <= 0 when the overall deadline is already blown (caller must then
    record the table as failed instead of starting it)."""
    default_s = FETCH_TIMEOUT_S if default_s is None else default_s
    overrides = TABLE_TIMEOUT_S if overrides is None else overrides
    return min(overrides.get(name, default_s), max(0.0, remaining_s))


def _call_with_timeout(fn, timeout_s, name="fetch"):
    """Run fn() in a DAEMON thread and enforce a hard wall-clock ceiling.

    Why a thread: akshare exposes no timeout parameter, so "stop waiting for it"
    is the only bound a caller can enforce.

    Why a raw daemon thread and NOT ThreadPoolExecutor: the executor registers
    an atexit hook that JOINS its workers at interpreter shutdown, so a single
    hung fetcher would block process exit forever — re-creating the exact
    "process never ends, schedule dies" bug this guard exists to remove. Daemon
    threads are killed when the process exits.

    Documented ceiling: CPython cannot kill a thread. A hung fetcher keeps
    running (blocked in socket recv) until the process exits, holding one socket
    and its frame; the run does NOT wait for it. Its only dangerous side effect
    is a late write into the staging DB, which the caller disarms by interrupting
    and closing the sqlite handle it was given (see _close_conn).
    """
    box = {}

    def _target():
        try:
            box["value"] = fn()
        except BaseException as e:      # noqa: BLE001 — re-raised in the caller
            box["error"] = e

    th = threading.Thread(target=_target, name=f"fetch-{name}", daemon=True)
    th.start()
    th.join(timeout_s)
    if th.is_alive():
        raise FetchTimeout(f"exceeded {timeout_s:.0f}s wall clock (thread abandoned)")
    if "error" in box:
        raise box["error"]
    return box.get("value")


def _close_conn(conn, abandoned=False):
    """Close a per-table staging connection; never raise.

    When the fetcher was ABANDONED on timeout its thread may still be alive and
    still holding this handle. interrupt() (documented as safe to call from
    another thread) aborts any in-flight statement and close() invalidates the
    handle, so the zombie's later to_sql raises inside the dead thread instead of
    writing to the DB — which matters because after commit_staging() the staging
    path and the LIVE DB are the same inode.
    """
    try:
        conn.interrupt() if abandoned else conn.commit()
    except Exception:
        pass
    try:
        conn.close()
    except Exception:
        pass


def _soft_empty(name):
    """True when the gate rejected this table because the fetcher handed it an
    EMPTY frame — i.e. the fetcher swallowed its own network error and raised
    nothing. That is the dominant transient failure (SSL / WAF / geo-block), so
    it is worth one retry. Deterministic rejections (min_rows / ranges / shrink /
    duplicate keys) are NOT retried: identical input fails identically."""
    entry = _MANIFEST.get("tables", {}).get(name) or {}
    return entry.get("status") == "kept_previous" and entry.get("reason") == "empty result"


def run_fetcher(name, f, conn_factory, timeout_s, attempts=FETCH_ATTEMPTS,
                backoff_s=FETCH_BACKOFF_S, sleep=time.sleep, deadline=None):
    """Run one fetcher under a hard timeout with bounded exponential backoff.

    Returns (ok, err) with the pre-existing meaning of ok: "no exception and no
    timeout reached the driver" (gate rejections stay ok=True and are reported
    through _MANIFEST['tables'][name], which the backend turns into a warning).

    Every attempt gets a FRESH sqlite connection so a timed-out attempt's
    abandoned thread can have its handle disarmed independently of the next one.
    """
    err = None
    for attempt in range(1, attempts + 1):
        budget = timeout_s if deadline is None else min(timeout_s, deadline - time.monotonic())
        if budget <= 0:
            return False, "run budget exhausted"
        conn = conn_factory()
        abandoned = False
        try:
            _call_with_timeout(lambda: f(conn), budget, name)
        except FetchTimeout as e:
            abandoned, err = True, f"FetchTimeout: {e}"
            logger.error("table %s attempt %d/%d timed out (%.0fs budget)",
                         name, attempt, attempts, budget)
        except Exception as e:
            err = f"{type(e).__name__}: {e}"
            logger.warning("table %s attempt %d/%d failed: %s", name, attempt, attempts, err)
        else:
            if not _soft_empty(name):
                return True, None
            err = "gate: empty result (fetcher swallowed its own error)"
            logger.warning("table %s attempt %d/%d: %s", name, attempt, attempts, err)
        finally:
            _close_conn(conn, abandoned=abandoned)
        if attempt < attempts:
            wait = backoff_s * (2 ** (attempt - 1))
            if deadline is not None and time.monotonic() + wait >= deadline:
                break
            log(f"  ⏳ {name}: 第 {attempt} 次失败，{wait:.0f}s 后重试 ({err})")
            sleep(wait)
    # last attempt was a soft gate rejection → keep the legacy ok=True contract
    # (the kept_previous entry already drives the exit code and the health lamp)
    return (True, None) if err and err.startswith("gate:") else (False, err)


# ─────────────────────────────────────────────
# 声明式采集器（P-M9）: 1.货币供应量 2.GDP 9.工业增加值 12.新增人民币贷款
# ─────────────────────────────────────────────
# 这四张表的抓取体此前逐字重复（call ak → 中文列名 rename + to_numeric coerce →
# 解析日期 → dropna/sort/reset → save_to_db）。现由 scripts/_specs.py 的
# FETCH_SPECS 声明式描述 + 下面这一个通用循环驱动；生成出的 fetch_* 仍是模块级
# 函数（__name__ 保持 fetch_<table>），故 main() 的 fetchers 列表与测试对它们的
# 引用/替身完全不变。真正不规则的采集器（cpi/ppi/pmi/bond/leverage/lpr/
# social_finance/household_income/demographics/fiscal/external_demand）仍各自成
# 函数，只复用 DATE_PARSERS / to_num。
def _build_spec_frame(df, spec):
    """Raw akshare frame → standardized (date + English numeric cols) frame.

    Reproduces the old inline bodies exactly: date via the named DATE_PARSERS
    entry, every value column via to_num, optional columns via ``df.get`` (a
    missing optional column raises the same length-mismatch the old
    ``df.get(src, pd.Series())`` idiom did), then dropna(date)/sort/reset."""
    date_col, parser_key = spec["date"]
    parser = DATE_PARSERS[parser_key]
    data = {"date": [parser(x) for x in df[date_col]]}
    for dest, src, optional in spec["cols"]:
        series = df.get(src, pd.Series(dtype="float64")) if optional else df[src]
        data[dest] = to_num(series)
    out = pd.DataFrame(data)
    return out.dropna(subset=["date"]).sort_values("date").reset_index(drop=True)


def _run_spec(conn, name):
    """Generic fetch/rename/coerce/persist for one FETCH_SPECS table."""
    spec = FETCH_SPECS[name]
    log(f"采集: {spec['label']} ...")
    fn = getattr(ak, spec["api"])
    if spec.get("swallow_errors"):
        # 保持 fetch_new_credit 历史行为：网络异常吞成空表 → 闸门记 kept_previous
        # （可重试），而非把异常上抛给 run_fetcher。
        try:
            result = _build_spec_frame(fn(), spec)
        except Exception as e:
            log(f"  ⚠️ {spec.get('fail_log', spec['label'] + '采集失败')}: {e}")
            result = pd.DataFrame()
    else:
        result = _build_spec_frame(fn(), spec)
    save_to_db(result, name, conn)
    return result


def _make_spec_fetcher(name):
    """Build a module-level ``fetch_<name>(conn)`` that runs the declarative spec.
    The returned function keeps the ``fetch_<name>`` identity main()/tests rely on."""
    def _f(conn):
        return _run_spec(conn, name)
    _f.__name__ = _f.__qualname__ = f"fetch_{name}"
    _f.__doc__ = f"Declarative fetcher for {name!r} (see scripts/_specs.py FETCH_SPECS)."
    return _f


fetch_money_supply = _make_spec_fetcher("money_supply")   # 1. 货币供应量 (M0/M1/M2)
fetch_gdp = _make_spec_fetcher("gdp")                      # 2. GDP (绝对值 + 同比增速)
fetch_industrial = _make_spec_fetcher("industrial")       # 9. 工业增加值
fetch_new_credit = _make_spec_fetcher("new_credit")       # 12. 新增人民币贷款


# ─────────────────────────────────────────────
# 3. CPI 年率 + 月率 (东方财富)
# ─────────────────────────────────────────────
def _fetch_eastmoney(report_name: str, col_map: dict) -> pd.DataFrame:
    """Paginated fetch from eastmoney datacenter API."""
    url = "https://datacenter-web.eastmoney.com/api/data/v1/get"
    headers = {"User-Agent": "Mozilla/5.0"}
    cols = ",".join(col_map.keys())
    page, frames = 1, []
    while True:
        params = {
            "reportName": report_name,
            "columns": cols,
            "pageNumber": str(page),
            "pageSize": "500",
            "sortColumns": "REPORT_DATE",
            "sortTypes": "-1",
            "source": "WEB",
            "client": "WEB",
        }
        r = requests.get(url, params=params, headers=headers, timeout=15)
        body = r.json()
        rows = (body.get("result") or {}).get("data")
        if not rows:
            break
        frames.append(pd.DataFrame(rows))
        if len(rows) < 500:
            break
        page += 1
    if not frames:
        return pd.DataFrame()
    df = pd.concat(frames, ignore_index=True)
    return df.rename(columns=col_map)


def fetch_cpi(conn):
    log("采集: CPI 年率 + 月率 ...")
    em = _fetch_eastmoney("RPT_ECONOMY_CPI", {
        "REPORT_DATE": "date",
        "NATIONAL_SAME": "cpi_yoy",
        "NATIONAL_SEQUENTIAL": "cpi_mom",
    })
    if em.empty:
        log("  ⚠️ 东方财富 CPI 无数据，保留旧表")
        save_to_db(pd.DataFrame(), "cpi", conn)  # 记 kept_previous → 计入退出码/健康灯
        return pd.DataFrame()
    em["date"] = pd.to_datetime(em["date"]).dt.strftime("%Y-%m-01")
    em["cpi_yoy"] = to_num(em["cpi_yoy"])
    em["cpi_mom"] = to_num(em["cpi_mom"])
    em = em.dropna(subset=["cpi_yoy"])

    # Keep old data for dates before eastmoney coverage
    em_min = em["date"].min()
    try:
        old = pd.read_sql(f"SELECT date, cpi_yoy, cpi_mom FROM cpi WHERE date < '{em_min}'", conn)
    except Exception:
        old = pd.DataFrame()

    result = pd.concat([old, em], ignore_index=True)
    result = result.drop_duplicates(subset=["date"], keep="last")
    result = result.sort_values("date").reset_index(drop=True)
    save_to_db(result, "cpi", conn)
    return result


# ─────────────────────────────────────────────
# 4. PPI 年率 (东方财富)
# ─────────────────────────────────────────────
def fetch_ppi(conn):
    log("采集: PPI（东财同比历史 + NBS 公布同比与环比） ...")
    columns = ["date", "ppi_yoy", "ppi_mom", "ppi_mom_source"]
    try:
        previous = pd.read_sql("SELECT * FROM ppi", conn).reindex(columns=columns)
    except pd.errors.DatabaseError:
        previous = pd.DataFrame(columns=columns)
    # Legacy PPI MoM is mathematically unidentified from YoY alone. Do not
    # carry it into the official series when rewriting this table.
    previous["ppi_mom"] = previous["ppi_mom"].where(previous["ppi_mom_source"].notna())
    try:
        em = _fetch_eastmoney("RPT_ECONOMY_PPI", {"REPORT_DATE": "date", "BASE_SAME": "ppi_yoy"})
        if not em.empty:
            em["date"] = pd.to_datetime(em["date"]).dt.strftime("%Y-%m-01")
            em["ppi_yoy"] = to_num(em["ppi_yoy"])
            em = em.dropna(subset=["date", "ppi_yoy"]).drop_duplicates("date", keep="last")
    except Exception as e:
        log(f"  ⚠️ PPI 东财同比不可用: {e}")
        em = pd.DataFrame()
    try:
        official = _fetch_nbs_ppi_headlines()
    except Exception as e:
        log(f"  ⚠️ PPI NBS 发布不可用: {e}")
        official = pd.DataFrame()
    history = pd.DataFrame()
    if previous["ppi_mom"].count() < 100:
        try:
            history = _fetch_ppi_history()
            log(f"  PPI 公布环比历史归档: {len(history)} 期")
        except Exception as e:
            log(f"  ⚠️ PPI 环比归档不可用: {e}")
    if em.empty and official.empty and history.empty:
        save_to_db(pd.DataFrame(), "ppi", conn)
        return pd.DataFrame()
    result = previous.set_index("date")
    if not history.empty:
        result = result.combine_first(history.set_index("date"))
    for frame in (em, official):
        if not frame.empty:
            result = frame.set_index("date").combine_first(result)
    result = result.reset_index().sort_values("date").reset_index(drop=True)
    save_to_db(result, "ppi", conn)
    return result


# ─────────────────────────────────────────────
# 5. PMI (官方 + 财新 + 非制造业)
# ─────────────────────────────────────────────
def _pmi_monthly(release_dates, values, col):
    """One row per month for one PMI source, keeping the LAST release in that month.

    每个源都是「发布日一行」：同一个月内可能有初值+终值两次发布（财新/Markit
    flash & final），%Y-%m-01 把它们压成同一个 date。直接 outer merge 会做笛卡尔
    积——现网 pmi 表 321 行 / 248 个月（2012-05 两行、caixin 49.3 与 48.7），读侧
    只能靠顺序相关的 drop_duplicates 兜。按真实发布日排序后取当月最后一次发布
    （终值/修订值）为权威值，结果与源顺序无关。
    """
    release = pd.to_datetime(release_dates)
    out = pd.DataFrame({
        "date": release.dt.strftime("%Y-%m-01"),
        "_release": release,
        col: to_num(values),
    }).dropna(subset=[col])
    return (out.sort_values("_release")
               .drop_duplicates(subset=["date"], keep="last")
               .drop(columns=["_release"])
               .sort_values("date").reset_index(drop=True))


def fetch_pmi(conn):
    log("采集: PMI (官方/非制造业=东财, 财新/财新服务=akshare) ...")
    def latest_ak_months(api, col):
        try:
            df = getattr(ak, api)()
            return _pmi_monthly(df["日期"], df["今值"], col)
        except Exception as e:
            log(f"  ⚠️ PMI {col} 采集失败: {e}")
            return pd.DataFrame(columns=["date", col])

    # 官方 + 非制造业 PMI: 东财 RPT_ECONOMY_PMI（当前；akshare macro_china_pmi_yearly
    # 滞后约一年，同杠杆率同款"源滞后"）。东财无数据时回退 akshare。
    try:
        em = _fetch_eastmoney("RPT_ECONOMY_PMI", {
            "REPORT_DATE": "date", "MAKE_INDEX": "pmi_official", "NMAKE_INDEX": "pmi_non_mfg",
        })
    except Exception as e:
        log(f"  ⚠️ 东财 PMI 不可用: {e}")
        em = pd.DataFrame()

    # akshare 官方/非制造业 = 全历史(2005+)底；东财(2008+ 更当前) 覆盖近期，
    # 合并避免切源丢掉 2008 前历史（审查发现的回归）。
    off_ak = latest_ak_months("macro_china_pmi_yearly", "pmi_official")
    non_ak = latest_ak_months("macro_china_non_man_pmi", "pmi_non_mfg")

    if em.empty:
        log("  ⚠️ 东财 PMI 无数据，官方/非制造业仅用 akshare")
        off, non = off_ak, non_ak
    else:
        em2 = em.assign(pmi_official=to_num(em["pmi_official"])) \
                .dropna(subset=["pmi_official"])
        em_off = _pmi_monthly(em2["date"], em2["pmi_official"], "pmi_official")
        em_non = _pmi_monthly(em2["date"], em2["pmi_non_mfg"], "pmi_non_mfg")
        # 东财优先(更当前), akshare 补东财没有的早期月份
        off = em_off.merge(off_ak, on="date", how="outer", suffixes=("_em", "_ak"))
        off["pmi_official"] = off["pmi_official_em"].combine_first(off["pmi_official_ak"])
        off = off[["date", "pmi_official"]].dropna(subset=["pmi_official"])
        non = em_non.merge(non_ak, on="date", how="outer", suffixes=("_em", "_ak"))
        non["pmi_non_mfg"] = non["pmi_non_mfg_em"].combine_first(non["pmi_non_mfg_ak"])
        non = non[["date", "pmi_non_mfg"]].dropna(subset=["pmi_non_mfg"])

    cx = latest_ak_months("macro_china_cx_pmi_yearly", "pmi_caixin")
    svc = latest_ak_months("macro_china_cx_services_pmi_yearly", "pmi_caixin_svc")

    result = off.merge(cx, on="date", how="outer") \
                .merge(non, on="date", how="outer") \
                .merge(svc, on="date", how="outer") \
                .sort_values("date").reset_index(drop=True)

    # 旧 AKShare/Jin10 系列停在 2025-09。逐月披露来源见
    # docs/data-sources-guide.md（2026-10 为交叉核验的实绩转录）。
    _RATINGDOG_SUPPLEMENT = {
        "2025-10-01": (50.6, 52.6),
        "2025-11-01": (49.9, 52.1),
        "2025-12-01": (50.1, 52.0),
        "2026-01-01": (50.3, 52.3),
        "2026-02-01": (52.1, 56.7),
        "2026-03-01": (50.8, 52.1),
        "2026-04-01": (52.2, 52.6),
        "2026-05-01": (51.8, 54.4),
        "2026-06-01": (51.7, 54.1),
        "2026-07-01": (50.9, 50.4),
        "2026-08-01": (51.5, 51.4),
        "2026-09-01": (52.1, 51.6),
        "2026-10-01": (52.0, 50.8),
    }
    have = set(result["date"])
    for d, (manufacturing, services) in _RATINGDOG_SUPPLEMENT.items():
        if d in have:
            result.loc[result["date"] == d, "pmi_caixin"] = manufacturing
            result.loc[result["date"] == d, "pmi_caixin_svc"] = services
        else:
            result = pd.concat([
                result,
                pd.DataFrame([{
                    "date": d,
                    "pmi_caixin": manufacturing,
                    "pmi_caixin_svc": services,
                }]),
            ], ignore_index=True)
    result = result.sort_values("date").reset_index(drop=True)
    result = _retain_release_history(conn, "pmi", result, reference="pmi_official")
    save_to_db(result, "pmi", conn)
    return result


# ─────────────────────────────────────────────
# 6. 宏观杠杆率 (CNBS)
# ─────────────────────────────────────────────
# NIFD 季度杠杆率补充值（官方发布、非自算）已抽到 scripts/nifd_leverage.py 作为
# 单一真相源（此前 01 与 03 各存一份、易漂移，即 P-M8）。macro_cnbs 滞后时补齐。


def fetch_leverage(conn):
    log("采集: 宏观杠杆率 ...")
    df = ak.macro_cnbs()

    # 解析季度日期: "1992-12" → "1992-12-01" (Q4), "1993-03" → "1993-03-01" (Q1)
    parse_cnbs_date = DATE_PARSERS["cnbs_dash"]

    result = pd.DataFrame({
        "date": [parse_cnbs_date(x) for x in df["年份"]],
        "household": to_num(df["居民部门"]),
        "non_fin_corp": to_num(df["非金融企业部门"]),
        "gov_total": to_num(df["政府部门"]),
        "gov_central": to_num(df["中央政府"]),
        "gov_local": to_num(df["地方政府"]),
        "real_economy": to_num(df["实体经济部门"]),
        "fin_asset": to_num(df["金融部门资产方"]),
        "fin_liability": to_num(df["金融部门负债方"]),
    })
    result = result.dropna(subset=["date"]).sort_values("date").reset_index(drop=True)

    # Fold NIFD official quarterly leverage (report-extracted, not self-computed)
    # for dates newer than what ak.macro_cnbs() provides; goes through the same
    # gated save_to_db. date>cnbs_max filter means once AKShare catches up, the
    # NIFD rows for those dates drop out and fresher CNBS data supersedes them.
    cnbs_max = result["date"].max()
    nifd_new = nifd_supplement_df()
    nifd_new = nifd_new[nifd_new["date"] > cnbs_max]
    if not nifd_new.empty:
        result = pd.concat([result, nifd_new], ignore_index=True)
        log(f"  ℹ️  leverage: +{len(nifd_new)} NIFD rows after CNBS max ({cnbs_max})")
    result = result.sort_values("date").drop_duplicates(subset=["date"], keep="last").reset_index(drop=True)

    save_to_db(result, "leverage", conn)
    return result


# ─────────────────────────────────────────────
# 7. 社会融资规模增量
#    （PBoC XLSX 备用源已抽到 scripts/pbc_shrzgm.py 单一真相源，
#     04_supplement_social_finance.py 亦复用之——脱离主管线级联单独补齐）
# ─────────────────────────────────────────────
def fetch_social_finance(conn):
    log("采集: 社会融资规模增量 ...")
    try:
        df = ak.macro_china_shrzgm()
        result = pd.DataFrame({
            "date": [f"{str(x)[:4]}-{str(x)[4:6]}-01" for x in df["月份"]],
            "total": to_num(df["社会融资规模增量"]),
            "rmb_loan": to_num(df["其中-人民币贷款"]),
            "entrusted_loan": to_num(df["其中-委托贷款"]),
            "trust_loan": to_num(df["其中-信托贷款"]),
            "acceptance_bill": to_num(df["其中-未贴现银行承兑汇票"]),
            "corp_bond": to_num(df["其中-企业债券"]),
            "equity": to_num(df["其中-非金融企业境内股票融资"]),
        })
        result = result.dropna(subset=["total"]).sort_values("date").reset_index(drop=True)
    except Exception as e:
        log(f"  ⚠️ 社融主源不可用: {e}")
        result = pd.DataFrame()
    has_primary = not result.empty
    primary_max = result["date"].max() if has_primary else None

    # Python 3.14 removed ssl.PROTOCOL_TLSv1_2, which the legacy AKShare
    # adapter still references.  When the primary source fails, retain the
    # previously-good history from staging before applying the PBoC delta.
    try:
        previous = pd.read_sql("SELECT * FROM social_finance", conn)
    except Exception:
        previous = pd.DataFrame()
    if not previous.empty:
        if has_primary:
            result = result.set_index("date").combine_first(previous.set_index("date")).reset_index()
        else:
            result = previous

    # PBoC 官方 XLSX 备用源: 仅追加比主源更新的月份(如主源滞后时的 2026-05/06)
    sup = pbc_shrzgm_supplement_df()
    has_supplement = False
    if not sup.empty:
        base_max = result["date"].max() if not result.empty else None
        if base_max is not None:
            sup = sup[sup["date"] > base_max]
        sup = sup.dropna(subset=["total"])   # 不追加未发布月份(NaN)
        if not sup.empty:
            has_supplement = True
            result = pd.concat([result, sup], ignore_index=True).sort_values("date").reset_index(drop=True)
            log(f"  ℹ️ 社融 PBoC 补充 {len(sup)} 行 (>{base_max})")

    if not has_supplement and (not has_primary or
            (not previous.empty and primary_max < previous.loc[previous["total"].notna(), "date"].max())):
        save_to_db(pd.DataFrame(), "social_finance", conn)
    else:
        save_to_db(result, "social_finance", conn)
    return result


# ─────────────────────────────────────────────
# 8. LPR 利率
# ─────────────────────────────────────────────
def fetch_lpr(conn):
    log("采集: LPR 利率 ...")
    try:
        df = ak.macro_china_lpr()
        trade_date = pd.to_datetime(df["TRADE_DATE"])
        result = pd.DataFrame({
            "trade_date": trade_date,
            "date": trade_date.dt.strftime("%Y-%m-01"),
            "lpr_1y": to_num(df["LPR1Y"]),
            "lpr_5y": to_num(df["LPR5Y"]),
        })
        # 只保留有 LPR 数据的行 (2019年8月起)
        result = result.dropna(subset=["lpr_1y"])
        # 源是「每个报价日一行」，%Y-%m-01 会把同月多个报价日压成同一个 date：
        # 旧代码因此写出 1536 行 / 154 个月（2019-08 一个月 13 行），读侧只能靠
        # 顺序相关的 drop_duplicates(keep="last") 兜，且会挑中改革前的 4.31 而不是
        # 8/20 新报价 4.25。按真实报价日排序后取当月最后一次报价（月末实际生效值）
        # 才是权威值，且结果与源顺序无关。
        result = (result.sort_values("trade_date")
                        .drop_duplicates(subset=["date"], keep="last")
                        .drop(columns=["trade_date"])
                        .sort_values("date").reset_index(drop=True))
    except Exception as e:
        log(f"  ⚠️ LPR 数据采集失败 (SSL问题): {e}")
        result = pd.DataFrame()

    save_to_db(result, "lpr", conn)
    return result


# ─────────────────────────────────────────────
# 9. 工业增加值 → 声明式 fetch_industrial（见上方 P-M9 块 + scripts/_specs.py）
# ─────────────────────────────────────────────


# ─────────────────────────────────────────────
# 10. 房价指数 (多城市)
# ─────────────────────────────────────────────
def fetch_house_price(conn):
    log("采集: 房价指数 (多城市) ...")
    cities = [
        ("北京", "上海"), ("广州", "深圳"),
        ("杭州", "成都"), ("南京", "武汉"),
        ("重庆", "天津"),
    ]
    all_dfs = []
    for c1, c2 in cities:
        try:
            df = ak.macro_china_new_house_price(city_first=c1, city_second=c2)
            all_dfs.append(df)
        except Exception as e:
            log(f"  ⚠️ {c1}/{c2} 失败: {e}")

    if all_dfs:
        combined = pd.concat(all_dfs, ignore_index=True)
        result = pd.DataFrame({
            "date": pd.to_datetime(combined["日期"]).dt.strftime("%Y-%m-01"),
            "city": combined["城市"],
            "new_yoy": to_num(combined["新建商品住宅价格指数-同比"]),
            "new_mom": to_num(combined["新建商品住宅价格指数-环比"]),
            "new_base": to_num(combined["新建商品住宅价格指数-定基"]),
            "used_yoy": to_num(combined["二手住宅价格指数-同比"]),
            "used_mom": to_num(combined["二手住宅价格指数-环比"]),
            "used_base": to_num(combined["二手住宅价格指数-定基"]),
        })
        result = result.sort_values(["date", "city"]).reset_index(drop=True)
    else:
        result = pd.DataFrame()

    save_to_db(result, "house_price", conn)
    return result


# ─────────────────────────────────────────────
# 11. 居民人均可支配收入 / 人口（用于计算居民真实杠杆率）
# ─────────────────────────────────────────────
def fetch_household_income(conn):
    """Fetch national household disposable income (per capita) and population.

    Computes aggregate household disposable income (亿元) from NBS data.
    Falls back to an empty DataFrame if NBS is unreachable (common in some
    network environments due to SSL/geo-blocking).
    """
    log("采集: 居民可支配收入与人口 ...")

    _parse_year_col = DATE_PARSERS["cn_year"]

    income_df = pd.DataFrame()
    pop_df = pd.DataFrame()

    # 1) 居民人均可支配收入（元/人）
    try:
        df = ak.macro_china_nbs_nation(
            kind="年度数据",
            # NBS 目录树改版：收入指标收入「全国居民人均收入情况」三级分类下（原二级节点已不存在）
            path="人民生活 > 全国居民人均收入情况",
            period="LAST30",
        )
        # Find absolute-value per-capita row（排除中位数/增速/累计变体，新路径一次返回 12 个指标行）
        idx = [i for i in df.index if "居民人均可支配收入" in str(i) and "中位数" not in str(i) and "增长" not in str(i) and "累计" not in str(i)]
        if idx:
            row = df.loc[idx[0]]
            records = []
            for col, val in row.items():
                d = _parse_year_col(col)
                if d:
                    records.append({"date": d, "income_per_capita": to_num(val)})
            income_df = pd.DataFrame(records).dropna().sort_values("date").reset_index(drop=True)
            log(f"  ✅ 人均可支配收入: {len(income_df)} 年")
        else:
            log("  ⚠️ 未找到居民人均可支配收入指标行")
    except Exception as e:
        log(f"  ⚠️ 人均可支配收入采集失败: {e}")

    # 2) 总人口（万人）
    try:
        df = ak.macro_china_nbs_nation(
            kind="年度数据",
            path="人口 > 总人口",
            period="LAST30",
        )
        idx = [i for i in df.index if "总人口" in str(i)]
        if idx:
            row = df.loc[idx[0]]
            records = []
            for col, val in row.items():
                d = _parse_year_col(col)
                if d:
                    records.append({"date": d, "population_10k": to_num(val)})
            pop_df = pd.DataFrame(records).dropna().sort_values("date").reset_index(drop=True)
            log(f"  ✅ 总人口: {len(pop_df)} 年")
        else:
            log("  ⚠️ 未找到总人口指标行")
    except Exception as e:
        log(f"  ⚠️ 总人口采集失败: {e}")

    # 3) Merge and compute aggregate income (亿元).
    # Merge only when both sub-fetches returned data — a schema-less empty
    # DataFrame has no columns, so operating on it would raise KeyError. Empty
    # either way still flows through save_to_db, where the gate records it.
    merged = pd.DataFrame()
    if not income_df.empty and not pop_df.empty:
        merged = income_df.merge(pop_df, on="date", how="outer").sort_values("date")
        # income_per_capita(元) * population_10k(万人) / 10000 = 亿元
        merged["income_abs"] = merged["income_per_capita"] * merged["population_10k"] / 10000.0
        merged = merged.dropna(subset=["income_abs"]).reset_index(drop=True)
        # 可得日期（防前视）：date 是「参考年」，但参考年 Y 的年度居民收入/人口要到
        # 次年 1 月《国民经济运行情况》才发布。若下游按 date 做 backward merge_asof，
        # 会把还没发布的值回填进参考年当年各季度（约 12 个月前视，直接污染
        # hh_debt_to_income / hh_income_share）。这里显式标注最早可得日 = Y+1-01-01
        # （季度锚点最早为 Y+1-03-01，故按月初标注已足够消除前视）。
        merged["available_from"] = (merged["date"].str[:4].astype(int) + 1).astype(str) + "-01-01"
    save_to_db(merged, "household_income", conn)
    return merged


# ─────────────────────────────────────────────
# 12. 新增人民币贷款 → 声明式 fetch_new_credit（见上方 P-M9 块 + scripts/_specs.py）
# ─────────────────────────────────────────────


# ─────────────────────────────────────────────
# 13. 10 年期国债收益率（中债信息网，并行年频采集 → 月频重采样）
# ─────────────────────────────────────────────
def fetch_bond_yield(conn):
    log("采集: 10 年期国债收益率 ...")
    from concurrent.futures import ThreadPoolExecutor
    from io import StringIO

    _CB_URL = "https://yield.chinabond.com.cn/cbweb-pbc-web/pbc/historyQuery"
    _CB_HEADERS = {"User-Agent": "Mozilla/5.0"}

    def _fetch_year(year):
        params = {
            "startDate": f"{year}-01-01",
            "endDate": f"{year}-12-31",
            "gjqx": "0",
            "qxId": "ycqx",
            "locale": "cn_ZH",
        }
        try:
            r = requests.get(_CB_URL, params=params, headers=_CB_HEADERS,
                             timeout=30)
            text = r.text.replace("&nbsp", "")
            dfs = pd.read_html(StringIO(text), header=0)
            df = pick_curve_table(dfs)
            gz = df[df["曲线名称"] == "中债国债收益率曲线"][["日期", "10年"]].copy()
            gz["10年"] = to_num(gz["10年"])
            return gz.dropna(subset=["10年"])
        except Exception as e:
            # 逐年失败不中断整轮（老年份本就可能无数据），但必须留痕：改前这里
            # 是裸 `except: return 空表`，把「TLS 拒绝」「页面改版取错表」一起
            # 伪装成「本年无数据」，直到全部年份都空才报一条笼统告警。
            log(f"  ⚠️ 国债收益率 {year} 年采集失败: {type(e).__name__}: {e}")
            return pd.DataFrame()

    from datetime import datetime
    current_year = datetime.now().year

    # 增量模式：staging 里已继承 live 的历史月频表（闸门管道保证完整），
    # 只重抓 去年+今年 吸收近期修订/新值；首装无旧表 → 2006 起全量。
    # 中债年度页 1 请求/年：增量把 20+ 次请求降到 ~2 次。
    prev = pd.DataFrame()
    try:
        prev = pd.read_sql("SELECT date, y_10y FROM bond_yield", conn)
    except Exception:
        prev = pd.DataFrame()
    if not prev.empty:
        max_year = int(pd.to_datetime(prev["date"]).dt.year.max())
        start_year = max(2006, max_year - 1)
        years = list(range(start_year, current_year + 1))
        log(f"  增量: 重抓 {start_year}–{current_year}（旧表至 {max_year} 年）")
    else:
        years = list(range(2006, current_year + 1))
        log("  全量: 无旧表，2006 年起全抓")

    with ThreadPoolExecutor(max_workers=6) as ex:
        frames = list(ex.map(_fetch_year, years))

    all_daily = pd.concat(frames, ignore_index=True)
    if all_daily.empty:
        log("  ⚠️ 国债收益率采集失败: 无数据")
        save_to_db(pd.DataFrame(), "bond_yield", conn)
        return pd.DataFrame()

    all_daily["date"] = pd.to_datetime(all_daily["日期"])
    all_daily["y_10y"] = all_daily["10年"]
    monthly = (
        all_daily.set_index("date")["y_10y"]
        .resample("ME").last().dropna()
        .reset_index()
    )
    monthly["date"] = monthly["date"].dt.strftime("%Y-%m-01")
    result = monthly[["date", "y_10y"]].sort_values("date").reset_index(drop=True)

    if not prev.empty:
        # 拼接：旧表 cutoff 之前的历史 + 新抓的近两年（重叠段以新值为准）
        cutoff = result["date"].min()
        result = (
            pd.concat([prev[prev["date"] < cutoff], result], ignore_index=True)
            .drop_duplicates(subset=["date"], keep="last")
            .sort_values("date")
            .reset_index(drop=True)
        )

    save_to_db(result, "bond_yield", conn)
    return result


# ─────────────────────────────────────────────
# 14. 人口与城镇化（NBS 年度数据）
# ─────────────────────────────────────────────
def _nbs_population() -> "pd.DataFrame | None":
    """NBS 官方总人口/城镇化率。返回表以指标名为行(年末总人口/城镇人口/…)、年份为列。失败返回 None。"""
    try:
        d = ak.macro_china_nbs_nation(kind="年度数据", path="人口 > 总人口", period="LAST30")
        def row_of(key):
            for idx in d.index:
                if key in str(idx):
                    return d.loc[idx]
            return None
        total_r, urban_r = row_of("年末总人口"), row_of("城镇人口")
        if total_r is None or urban_r is None:
            return None
        years = [c for c in d.columns if "年" in str(c)]
        rows = []
        for y in years:
            t, u = float(total_r[y]), float(urban_r[y])
            rows.append({"date": f"{str(y).replace('年', '')}-01-01",
                         "population": t, "urbanization_rate": u / t * 100})
        return pd.DataFrame(rows).sort_values("date").reset_index(drop=True)
    except Exception as e:
        log(f"  ⚠️ NBS 人口失败, 回退 World Bank: {type(e).__name__}")
        return None


def fetch_demographics(conn):
    """Annual population, urbanisation, ageing and dependency indicators.

    人口/城镇化率优先 NBS 官方（与统计局公报一致），World Bank 回退；
    出生率/死亡率、65 岁以上占比和抚养比用 World Bank。
    """
    log("采集: 人口与城镇化（NBS 优先, World Bank 回退） ...")

    def _fetch_wb(indicator_code, col_name):
        try:
            url = f"https://api.worldbank.org/v2/country/CHN/indicator/{indicator_code}"
            r = requests.get(url, params={"format": "json", "per_page": 100}, timeout=60)
            r.raise_for_status()
            rows = [{"date": f"{rec['date']}-01-01", col_name: float(rec["value"])}
                    for rec in r.json()[1] if rec["value"] is not None]
            out = pd.DataFrame(rows).sort_values("date").reset_index(drop=True)
            log(f"  ✅ {col_name}: {len(out)} 年")
            return out
        except Exception as e:
            log(f"  ⚠️ {col_name} 采集失败: {e}")
            return pd.DataFrame()

    wp = _fetch_wb("SP.POP.TOTL", "population")
    wu = _fetch_wb("SP.URB.TOTL.IN.ZS", "urbanization_rate")
    base = wp.merge(wu, on="date", how="outer")
    base["population"] = base["population"] / 10000  # 人 → 万人
    nbs = _nbs_population()
    if nbs is not None:
        # NBS 官方值覆盖近年, WB 补长历史 → 年份数不缩水(过闸门)且近年值准确
        pop_urb = nbs.set_index("date").combine_first(base.set_index("date")).reset_index()
        log(f"  ✅ population/urbanization: NBS 覆盖近年 + WB 长历史, {len(pop_urb)} 年")
    else:
        pop_urb = base

    birth = _fetch_wb("SP.DYN.CBRT.IN", "birth_rate")
    death = _fetch_wb("SP.DYN.CDRT.IN", "death_rate")
    ageing = _fetch_wb("SP.POP.65UP.TO.ZS", "age_65plus_pct")
    dependency = _fetch_wb("SP.POP.DPND", "dependency_ratio")
    merged = pop_urb
    for d in (birth, death, ageing, dependency):
        if not d.empty:
            merged = merged.merge(d, on="date", how="left")
    if "birth_rate" in merged.columns and "death_rate" in merged.columns:
        merged["natural_growth_rate"] = merged["birth_rate"] - merged["death_rate"]
        merged = merged.drop(columns=["death_rate"])

    # NBS 统计公报官方出生率/自然增长率（NBS API 被 WAF 封禁、akshare 无可用 path，手工补官方值）。
    # 来源：《中华人民共和国2025年国民经济和社会发展统计公报》(2026-02-28)。
    _NBS_BIRTH_NATURAL = {
        "2025-01-01": (5.63, -2.41),
    }
    for d, (b, n) in _NBS_BIRTH_NATURAL.items():
        m = merged["date"] == d
        if m.any():
            merged.loc[m, "birth_rate"] = b
            merged.loc[m, "natural_growth_rate"] = n

    # A single timed-out WDI series must not erase previously published
    # values when the other series still pass the row-count gate.
    merged = _retain_release_history(conn, "demographics", merged)
    if merged.empty:
        log("  ⚠️ 人口数据全部不可用，跳过保存")
    save_to_db(merged, "demographics", conn)
    return merged


# ─────────────────────────────────────────────
# 15. 财政收支（NBS 月度预算收入/支出，2015- 起）
# ─────────────────────────────────────────────
def _parse_nbs_month(s):
    # NBS 月份标签（"2026年5月"）解析，与 industrial/new_credit 同款
    return DATE_PARSERS["cn_month"](s)


def _nbs_long(df):
    """NBS 指标×月份宽表（指标为行、月份为列）→ (date, indicator, value) 长表。"""
    records = []
    for ind in df.index:
        for col, val in df.loc[ind].items():
            d = _parse_nbs_month(col)
            if d:
                records.append({"date": d, "indicator": str(ind),
                                "value": to_num(val)})
    return pd.DataFrame(records)


def _nbs_cum_yoy(df, cum_col, yoy_col):
    """NBS 两指标行（…累计值 / …累计增长）→ date×两列。指标名按子串匹配（容忍单位后缀）。"""
    long = _nbs_long(df)
    out = pd.DataFrame({"date": sorted(set(long["date"]))})
    for kw, col in [("累计值", cum_col), ("增长", yoy_col)]:
        sub = long[long["indicator"].str.contains(kw)].groupby("date")["value"].last().reset_index()
        if not sub.empty:
            out = out.merge(sub.rename(columns={"value": col}), on="date", how="left")
    return out


def fetch_fiscal(conn):
    """National fiscal revenue/expenditure with free fallbacks.

    NBS remains the preferred history source.  When its WAF blocks the current
    release, Eastmoney supplies the official revenue series and the MOF release
    supplies the missing expenditure print.  Existing rows are merged first, so
    a partial fallback can never truncate the history.
    """
    log("采集: 财政收支（NBS 优先，东财/财政部补齐） ...")
    wides = []
    for path, cum_col, yoy_col in [
        ("财政 > 国家财政预算收入", "revenue_cum", "revenue_cum_yoy"),
        ("财政 > 国家财政预算支出", "expenditure_cum", "expenditure_cum_yoy"),
    ]:
        try:
            df = ak.macro_china_nbs_nation(kind="月度数据", path=path, period="2015-")
            wides.append(_nbs_cum_yoy(df, cum_col, yoy_col))
        except Exception as e:
            log(f"  ⚠️ {path} 采集失败: {e}")

    nbs = pd.DataFrame()
    if wides:
        nbs = wides[0]
        for wide in wides[1:]:
            nbs = nbs.merge(wide, on="date", how="outer")

    try:
        old = pd.read_sql("SELECT * FROM fiscal", conn)
    except Exception:
        old = pd.DataFrame()

    def merge_missing(preferred: pd.DataFrame, fallback: pd.DataFrame) -> pd.DataFrame:
        """Merge on date while preserving a non-null preferred value."""
        if preferred.empty:
            return fallback.copy()
        if fallback.empty:
            return preferred.copy()
        out = preferred.merge(fallback, on="date", how="outer", suffixes=("", "_alt"))
        for col in [c for c in fallback.columns if c != "date"]:
            alt = f"{col}_alt"
            if alt not in out.columns:
                continue
            if col in out.columns:
                out[col] = out[col].combine_first(out[alt])
            else:
                out[col] = out[alt]
            out = out.drop(columns=[alt])
        return out

    # The Eastmoney endpoint mirrors the same MOF release and has a stable,
    # longer history than ad-hoc page parsing.
    em = _fetch_eastmoney("RPT_ECONOMY_INCOME", {
        "REPORT_DATE": "date",
        "BASE_ACCUMULATE": "revenue_cum",
        "ACCUMULATE_SAME": "revenue_cum_yoy",
    })
    if not em.empty:
        em["date"] = pd.to_datetime(em["date"], errors="coerce").dt.strftime("%Y-%m-%d")
        em["revenue_cum"] = to_num(em["revenue_cum"])
        em["revenue_cum_yoy"] = to_num(em["revenue_cum_yoy"])
        em = em.dropna(subset=["date", "revenue_cum"])
    else:
        em = pd.DataFrame()
        log("  ⚠️ 东财财政收入无数据")

    # MOF publishes the expenditure release a little later than Eastmoney's
    # revenue mirror.  Values are cumulative Jan–Sep 2026 in 亿元 and %.
    _MOF_SUPPLEMENT = pd.DataFrame([{
        "date": "2026-09-01",
        "revenue_cum": 172292.0,
        "revenue_cum_yoy": 5.1,
        "expenditure_cum": 210199.0,
        "expenditure_cum_yoy": 1.0,
    }])

    result = merge_missing(nbs, old)
    result = merge_missing(result, em)
    result = merge_missing(result, _MOF_SUPPLEMENT)
    if result.empty:
        save_to_db(pd.DataFrame(), "fiscal", conn)
        return pd.DataFrame()
    result = result.sort_values("date").reset_index(drop=True)
    save_to_db(result, "fiscal", conn)
    return result


# ─────────────────────────────────────────────
# 16. 外需（NBS 货物进出口美元口径 + 美国 ISM 制造业 PMI）
# ─────────────────────────────────────────────
def fetch_external_demand(conn):
    """NBS「对外经济 > 货物进出口总额」（千美元 → fetcher 内 ÷1e5 亿美元）+
    ISM PMI（外需景气代理，Jin10 源冻结于 2025-08 数据月，近期自然为 NaN）。"""
    log("采集: 外需（NBS 货物进出口 + 美国 ISM PMI） ...")
    # NBS 指标名带单位后缀（千美元)/(%)）→ 按前缀匹配
    trade_map = {
        "出口总值_当期值": ("exports", 1e5),
        "出口总值_同比增长": ("exports_yoy", 1),
        "进口总值_当期值": ("imports", 1e5),
        "进口总值_同比增长": ("imports_yoy", 1),
        "进出口总值_同比增长": ("trade_total_yoy", 1),
        "进出口差额_当期值": ("trade_balance", 1e5),
    }
    try:
        df = ak.macro_china_nbs_nation(kind="月度数据", path="对外经济 > 货物进出口总额", period="2015-")
        long = _nbs_long(df)
    except Exception as e:
        log(f"  ⚠️ NBS 货物进出口采集失败: {e}")
        long = pd.DataFrame()

    if long.empty:
        result = pd.DataFrame(columns=["date"])
    else:
        result = pd.DataFrame({"date": sorted(set(long["date"]))})
        for kw, (col, scale) in trade_map.items():
            sub = (long[long["indicator"].str.startswith(kw)]
                   .groupby("date")["value"].last().reset_index())
            if not sub.empty:
                sub["value"] = (sub["value"] / scale).round(2)
                result = result.merge(
                    sub.rename(columns={"value": col}), on="date", how="left")

    # NBS's data API is intermittently WAF-protected.  Eastmoney publishes the
    # same customs releases with current monthly values, so use it only to fill
    # missing NBS cells.  Existing official NBS values always win.
    try:
        raw = ak.macro_china_hgjck()
        fallback = pd.DataFrame({
            "date": [DATE_PARSERS["cn_month"](value) for value in raw["月份"]],
            "exports": to_num(raw["当月出口额-金额"]) / 1e5,
            "exports_yoy": to_num(raw["当月出口额-同比增长"]),
            "imports": to_num(raw["当月进口额-金额"]) / 1e5,
            "imports_yoy": to_num(raw["当月进口额-同比增长"]),
        })
        fallback = fallback.dropna(subset=["date"]).sort_values("date")
        fallback["trade_balance"] = (
            fallback["exports"] - fallback["imports"]
        ).round(2)
        total = fallback["exports"] + fallback["imports"]
        fallback["trade_total_yoy"] = (
            total / total.shift(12) - 1.0
        ).mul(100.0).round(2)
        fallback[["exports", "imports"]] = fallback[
            ["exports", "imports"]
        ].round(3)

        merged = result.merge(fallback, on="date", how="outer", suffixes=("", "_em"))
        for col in fallback.columns:
            if col == "date":
                continue
            alt = f"{col}_em"
            if col in merged.columns and alt in merged.columns:
                merged[col] = merged[col].combine_first(merged[alt])
                merged = merged.drop(columns=[alt])
        result = merged
    except Exception as e:
        log(f"  ⚠️ 东财海关进出口兜底失败: {e}")

    if result.empty:
        save_to_db(pd.DataFrame(), "external_demand", conn)
        return pd.DataFrame()

    trade_dates = (
        result.loc[result["exports"].notna(), "date"]
        if "exports" in result.columns else pd.Series(dtype=str)
    )
    trade_start = trade_dates.min() if not trade_dates.empty else None

    # ISM 失败仅丢该列，不影响贸易块。ISM 日期恒为发布日（含 1 日）→ 数据月
    # 永远是上月（_norm_ism_date）；若误用 day==1 保留规则会把「8月1日发布」
    # 留在 8 月并与「9月2日发布→8月」撞成重复日期
    try:
        df_ism = ak.macro_usa_ism_pmi()
        ism = pd.DataFrame({
            "date": [dual_sources._norm_ism_date(x) for x in df_ism["日期"]],
            "us_ism_pmi": to_num(df_ism["今值"]),
        }).dropna(subset=["us_ism_pmi"])
        ism = ism.drop_duplicates(subset=["date"], keep="last")
        result = result.merge(ism, on="date", how="outer")
    except Exception as e:
        log(f"  ⚠️ 美国 ISM PMI 采集失败: {e}")

    # ISM 官方补充：akshare 的 Jin10 源冻结于 2025-08；以下为 ISM 官方
    # （PR Newswire 月度发布）值，手工/Agent 按月维护（见 data-supplement-runbook）。
    _ISM_SUPPLEMENT = {
        "2025-09-01": 49.1, "2025-10-01": 48.7, "2025-11-01": 48.2, "2025-12-01": 47.9,
        "2026-01-01": 52.6, "2026-02-01": 52.4, "2026-03-01": 52.7, "2026-04-01": 52.7,
        "2026-05-01": 54.0, "2026-06-01": 53.3, "2026-07-01": 55.6, "2026-08-01": 54.6,
        "2026-09-01": 54.5,
        "2026-10-01": 55.5,  # ISM 2026-11-02: https://www.ismworld.org/supply-management-news-and-reports/reports/ism-pmi-reports/pmi/october/
    }
    have = set(result["date"])
    for d, v in _ISM_SUPPLEMENT.items():
        if d in have:
            result.loc[result["date"] == d, "us_ism_pmi"] = v
        else:
            result = pd.concat([result, pd.DataFrame([{"date": d, "us_ism_pmi": v}])],
                               ignore_index=True)

    result = result.sort_values("date").reset_index(drop=True)
    # ISM 外连接带入 1970 起全史（~540 行冗余）→ 裁到贸易日期域，
    # ISM 保留与贸易重叠段（2015+），外需页语境足够
    if trade_start:
        result = result[result["date"] >= trade_start].reset_index(drop=True)
    save_to_db(result, "external_demand", conn)
    return result


# ─────────────────────────────────────────────
# 17. 实体需求（社零 / 固投 / 城镇调查失业率）
# ─────────────────────────────────────────────
def fetch_domestic_demand(conn):
    """Consumption, fixed-asset investment and the employment backdrop.

    Retail sales come from Eastmoney's NBS mirror.  Fixed-asset investment uses
    Eastmoney's ``RPT_ECONOMY_ASSET_INVEST`` report (monthly current / YTD /
    year-on-year). Published NBS releases and a public historical mirror
    fill missing unemployment observations when the NBS API is unavailable.
    """
    log("采集: 实体需求（社零 / 固定资产投资 / 失业率） ...")
    retail = ak.macro_china_consumer_goods_retail()
    retail_m = pd.DataFrame({
        "date": [DATE_PARSERS["cn_month"](value) for value in retail["月份"]],
        "retail_current": to_num(retail["当月"]),
        "retail_yoy": to_num(retail["同比增长"]),
        "retail_mom": to_num(retail["环比增长"]),
        "retail_cum": to_num(retail["累计"]),
        "retail_cum_yoy": to_num(retail["累计-同比增长"]),
    }).dropna(subset=["date"])

    fai = _fetch_eastmoney("RPT_ECONOMY_ASSET_INVEST", {
        "REPORT_DATE": "date",
        "BASE": "fai_current",
        "BASE_SAME": "fai_yoy",
        "BASE_ACCUMULATE": "fai_cum",
    })
    if not fai.empty:
        fai["date"] = pd.to_datetime(
            fai["date"], errors="coerce").dt.strftime("%Y-%m-%d")
        for col in ("fai_current", "fai_yoy", "fai_cum"):
            fai[col] = to_num(fai[col])
        fai = fai.dropna(subset=["date"])

    unemployment = pd.DataFrame()
    try:
        raw = ak.macro_china_urban_unemployment()
        if not raw.empty:
            raw["date"] = pd.to_datetime(
                raw["date"].astype(str), format="%Y%m", errors="coerce"
            ).dt.strftime("%Y-%m-01")
            item_map = {
                "全国城镇调查失业率": "unemployment_rate",
                "31个大城市城镇调查失业率": "unemployment_31_city",
                "本地户籍人口城镇调查失业率": "unemployment_local",
                "外来农业户籍人口城镇调查失业率": "unemployment_migrant",
            }
            raw["item"] = raw["item"].map(item_map)
            unemployment = (
                raw.dropna(subset=["date", "item"])
                .pivot_table(index="date", columns="item", values="value", aggfunc="last")
                .reset_index()
            )
    except Exception as e:
        log(f"  ⚠️ NBS 城镇调查失业率接口不可用: {e}")

    _UNEMPLOYMENT_SUPPLEMENT = pd.DataFrame([
        # NBS 2022H1: https://www.stats.gov.cn/xxgk/sjfb/zxfb2020/202207/t20220715_1886444.html
        {"date": "2022-06-01", "unemployment_rate": 5.5, "unemployment_31_city": 5.8},
        # NBS 2023Q1 national; 31 cities cross-checked with the January
        # same-month comparison in the 2024Q1 release directly below.
        # https://www.stats.gov.cn/sj/sjjd/202304/t20230419_1938809.html
        {"date": "2023-01-01", "unemployment_rate": 5.5, "unemployment_31_city": 5.8},
        # NBS Q1 employment releases: January levels and same-month changes.
        # https://www.stats.gov.cn/xxgk/jd/sjjd2020/202404/t20240417_1948601.html
        {"date": "2024-01-01", "unemployment_rate": 5.2, "unemployment_31_city": 4.9},
        # https://www.stats.gov.cn/sj/sjjd/202604/t20260417_1963340.html
        {"date": "2025-01-01", "unemployment_rate": 5.2, "unemployment_31_city": 5.1},
        {"date": "2026-01-01", "unemployment_rate": 5.2, "unemployment_31_city": 5.0},
        {"date": "2026-07-01", "unemployment_rate": 5.2,
         "unemployment_31_city": 5.2},
        {"date": "2026-08-01", "unemployment_rate": 5.3,
         "unemployment_31_city": 5.3},
        {"date": "2026-09-01", "unemployment_rate": 5.2,
         "unemployment_31_city": 5.2},
        # NBS 2026-11-16: https://www.stats.gov.cn/sj/zxfb/202611/t20261116_1965844.html
        {"date": "2026-10-01", "unemployment_rate": 5.1,
         "unemployment_31_city": 5.1},
    ])
    if unemployment.empty:
        unemployment = _UNEMPLOYMENT_SUPPLEMENT
    else:
        unemployment = unemployment.merge(
            _UNEMPLOYMENT_SUPPLEMENT, on="date", how="outer", suffixes=("", "_official"))
        for col in ("unemployment_rate", "unemployment_31_city"):
            alt = f"{col}_official"
            if alt in unemployment.columns:
                unemployment[col] = unemployment[col].combine_first(
                    unemployment[alt])
                unemployment = unemployment.drop(columns=[alt])

    try:
        previous = pd.read_sql("SELECT * FROM domestic_demand", conn).set_index("date")
    except pd.errors.DatabaseError:
        previous = pd.DataFrame()
    employment = unemployment.set_index("date").combine_first(previous.filter(regex="^unemployment_"))
    fields = ["unemployment_rate", "unemployment_31_city"]
    # On routine refreshes look for new releases; only scan the full public
    # archive while an existing installation still lacks historical coverage.
    history_limit = 70 if employment.reindex(columns=fields).count().min() < 98 else 4
    try:
        history = _fetch_employment_history(limit=history_limit)
        if not history.empty:
            employment = employment.combine_first(history.set_index("date"))
            log(f"  失业率公开归档: {len(history)} 期")
    except Exception as e:
        log(f"  ⚠️ 失业率公开归档不可用: {e}")

    result = retail_m
    for frame in (fai, employment.rename_axis("date").reset_index()):
        if not frame.empty:
            result = result.merge(frame, on="date", how="outer")
    result = result.sort_values("date").reset_index(drop=True)
    save_to_db(result, "domestic_demand", conn)
    return result


# ─────────────────────────────────────────────
# 18. 制造业 PMI 分项（NBS 发布页，13 个滚动月）
# ─────────────────────────────────────────────
def fetch_pmi_detail(conn):
    log("采集: 制造业 PMI 分项（NBS 发布页） ...")
    try:
        result = _fetch_nbs_pmi_details()
        result = _retain_release_history(conn, "pmi_detail", result)
    except Exception as e:
        log(f"  ⚠️ NBS PMI 分项采集失败: {e}")
        result = pd.DataFrame()
    save_to_db(result, "pmi_detail", conn)
    return result


# ─────────────────────────────────────────────
# 19. 房地产开发与销售活动（NBS 月度发布页）
# ─────────────────────────────────────────────
def fetch_real_estate_activity(conn):
    log("采集: 房地产开发与销售活动（NBS 发布页） ...")
    try:
        result = _fetch_nbs_real_estate_activity(limit=15)
        result = _retain_release_history(conn, "real_estate_activity", result)
    except Exception as e:
        log(f"  ⚠️ NBS 房地产活动数据采集失败: {e}")
        result = pd.DataFrame()
    save_to_db(result, "real_estate_activity", conn)
    return result


def _retain_release_history(conn, table, recent, *, reference=None):
    # NBS pages only expose a rolling window per fetch. Retain older releases
    # and accept same-month revisions; do not turn a failed fetch into success.
    if recent.empty:
        return recent
    try:
        previous = pd.read_sql(f"SELECT * FROM [{table}]", conn)
    except pd.errors.DatabaseError:
        return recent
    new_dates, old_dates = recent["date"], previous["date"]
    if reference:
        new_dates = new_dates[recent[reference].notna()]
        old_dates = old_dates[previous[reference].notna()]
    if new_dates.empty or (not old_dates.empty and new_dates.max() < old_dates.max()):
        return recent  # stale candidate must go to the regression gate
    return recent.set_index("date").combine_first(previous.set_index("date")).reset_index()


# ─────────────────────────────────────────────
# 退出码汇总
# ─────────────────────────────────────────────
def compute_exit_code(manifest: dict) -> int:
    """Aggregate the process exit code from the run manifest.

    A table appears in ``manifest['tables']`` ONLY if it was actually attempted
    this run — written by ``save_to_db`` (updated / kept_previous) or by main()'s
    fetcher-exception handler (kept_previous). A table skipped because it's
    outside its release window is never added there; it is only carried over in
    ``manifest['sources']``. Therefore a ``kept_previous`` entry in
    ``manifest['tables']`` is unambiguously a REAL fetch/validate failure this
    run — never an in-window skip.

    Returns 3 when the derived recompute failed (the run was DISCARDED — the live
    DB still holds the previous consistent snapshot, so nothing landed at all),
    2 (partial failure) when any attempted table ended ``kept_previous``,
    else 0 (fully clean)."""
    derived = manifest.get("derived")
    if isinstance(derived, str) and derived.startswith("failed"):
        return 3
    tables = manifest.get("tables", {}) or {}
    failed = [t for t, v in tables.items()
              if isinstance(v, dict) and v.get("status") == "kept_previous"]
    return 2 if failed else 0


# ─────────────────────────────────────────────
# 主流程
# ─────────────────────────────────────────────
def main():
    global _MANIFEST
    fetchers = [
        fetch_money_supply,
        fetch_gdp,
        fetch_cpi,
        fetch_ppi,
        fetch_pmi,
        fetch_pmi_detail,
        fetch_leverage,
        fetch_social_finance,
        fetch_lpr,
        fetch_industrial,
        fetch_domestic_demand,
        fetch_house_price,
        fetch_real_estate_activity,
        fetch_household_income,
        fetch_new_credit,
        fetch_bond_yield,
        fetch_demographics,
        fetch_fiscal,
        fetch_external_demand,
    ]
    by_table = {f.__name__.removeprefix("fetch_"): f for f in fetchers}
    parser = argparse.ArgumentParser(description="中国宏观经济数据采集")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--full", action="store_true", help="跳过发布日历，抓取全部表")
    mode.add_argument("--tables", nargs="+", choices=by_table, help="跳过发布日历，只抓指定表")
    args = parser.parse_args()

    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    _attach_file_log()
    log("中国宏观经济数据采集开始 (staged + atomic)")

    # 抓取计划：release 型表只在发布窗口内抓，market/未知表恒抓（见 release_calendar）
    today = date.today()
    selected = [(name, f) for name, f in by_table.items()
                if (name in args.tables if args.tables else should_fetch(name, today, args.full))]
    scope = "指定表" if args.tables else "全量" if args.full else "增量"
    log(f"📋 计划抓取 {len(selected)}/{len(fetchers)} 表（{scope}）")
    if not selected:
        log("窗口内无表，跳过")
        return 0

    # 上次运行的 sources（窗口外跳过的表整条沿用：不增不减，last_success 保持真实）
    prev_sources = {s.get("table"): s for s in _read_prev_manifest().get("sources", [])
                     if isinstance(s, dict)}

    # ① backup the live DB (recoverable)
    backup_db()
    # ② copy live → staging (old good data already present inside staging)
    staging = open_staging()

    def _staging_conn():
        # check_same_thread=False: the fetcher body runs inside the per-table
        # timeout worker thread (see _call_with_timeout). Each attempt gets its
        # OWN handle so an abandoned attempt can be disarmed independently.
        return sqlite3.connect(staging, check_same_thread=False)

    ts = iso_ts()
    _MANIFEST = {"ts": ts, "akshare": getattr(ak, "__version__", "?"), "tables": {}, "sources": []}

    run_deadline = time.monotonic() + FETCH_RUN_BUDGET_S
    for i, (name, f) in enumerate(selected):
        t0 = time.monotonic()
        budget = plan_timeout(name, run_deadline - t0)
        if budget <= 0:
            # 整轮墙钟耗尽：剩余表记为失败并停止，进程一定结束，且退出码反映缺口
            ok, err = False, f"run budget {FETCH_RUN_BUDGET_S:.0f}s exhausted before start"
            log(f"  ⛔ {name}: {err}")
            logger.error("run budget exhausted, skipping table %s", name)
        else:
            ok, err = run_fetcher(name, f, _staging_conn, budget, deadline=run_deadline)
        if not ok:
            log(f"  ❌ fetch_{name} 失败: {err}")
        entry = _MANIFEST["tables"].setdefault(name, {
            "status": "kept_previous", "reason": err or "fetcher produced no validated table"})
        # Transport success is not data success when the gate rejects the result.
        ok = entry["status"] == "updated"
        err = None if ok else err or entry["reason"]
        prev = prev_sources.get(name, {})
        _MANIFEST["sources"].append({
            "table": name,
            "channel": TABLE_CALENDAR.get(name, {}).get("channel", ""),
            "ok": ok,
            "elapsed_s": round(time.monotonic() - t0, 2),
            "error": err[:200] if err else None,  # 截断防膨胀
            "consecutive_failures": 0 if ok else prev.get("consecutive_failures", 0) + 1,
            "last_success": ts if ok else prev.get("last_success"),
        })
        log(f"REFRESH_STEP {i + 1}/{len(selected) + 1}")
        # 表间小停顿：连续 16 次抓取容易触发源站 WAF 限流（最后一张表不必等）
        if i < len(selected) - 1:
            time.sleep(max(0.0, min(FETCH_GAP_S, run_deadline - time.monotonic())))

    if not any(s["ok"] for s in _MANIFEST["sources"]):
        discard_staging()
        _MANIFEST["derived"] = "not_run"
        _MANIFEST["committed"] = False
        _MANIFEST["sources"] = list((prev_sources | {s["table"]: s for s in _MANIFEST["sources"]}).values())
        write_manifest(_MANIFEST)
        return compute_exit_code(_MANIFEST)

    conn = sqlite3.connect(staging)

    # sources 最终按 fetchers 顺序：本次抓取的 + 窗口外沿用上次整条的
    fetched = {s["table"]: s for s in _MANIFEST["sources"]}
    ordered = []
    for f in fetchers:
        entry = fetched.get(f.__name__.replace("fetch_", "")) or prev_sources.get(f.__name__.replace("fetch_", ""))
        if entry:
            ordered.append(entry)
    _MANIFEST["sources"] = ordered

    # 双源比对：只对本次抓取成功（primary 有更新）的表跑；只读 staging，
    # 永不覆盖 primary；结果并入 sources[].dual（divergence 由后端转黄灯）
    try:
        fetched_ok = {t for t, s in fetched.items() if s.get("ok")}
        duals = dual_sources.run_checks(conn, fetched_ok)
        for s in _MANIFEST["sources"]:
            if s["table"] in duals:
                s["dual"] = duals[s["table"]]
    except Exception as e:
        log(f"  ⚠️ 双源比对失败（不影响数据）: {e}")

    # ③ recompute derived tables ON staging (raw + derived atomic together)
    try:
        run_derived(conn)
        _MANIFEST["derived"] = "recomputed"
    except Exception as e:
        # 衍生失败绝不能提交：raw 已更新而 derived 仍是旧的 → 库内自相矛盾的快照，
        # 而信号/相位正是从 derived 算出来的。丢弃 staging，保留上一份一致快照。
        log(f"  ❌ 衍生计算失败，丢弃本轮 staging（保留上一份一致快照）: {e}")
        logger.error("derived recompute failed, staging DISCARDED (live DB unchanged): %s", e)
        _MANIFEST["derived"] = f"failed: {e}"
        _MANIFEST["committed"] = False
        conn.close()
        discard_staging()
        write_manifest(_MANIFEST)     # 审计留痕：本轮为何没有落库
        log("=" * 50)
        log("采集中止 (staging discarded): live DB 未改动")
        log("=" * 50)
        return compute_exit_code(_MANIFEST)

    conn.commit()
    conn.close()

    # ④ atomic promote staging → live (production DB touched exactly once);
    # commit 前把旧 live 复制为 vintage（审计快照，供 diff_vintage 比对）
    vintage = commit_staging()
    _MANIFEST["committed"] = True
    if vintage:
        _MANIFEST["vintage"] = f"data/vintages/{vintage.name}"
    # ⑤ audit trail
    write_manifest(_MANIFEST)

    # ⑥ 信号历史快照：commit 后追加，失败仅告警不影响已提交数据
    # （日志行不含 ✅——refresh.py 进度计数依赖 ✅ 行数）
    try:
        append_signal_history(DB_PATH, ts)
        log("📈 signal_history: +1 行（composite+四相位）")
    except Exception as e:
        log(f"  ⚠️ signal_history 写入失败（不影响数据）: {e}")

    log("=" * 50)
    log("采集完成 (atomic commit): " + os.path.abspath(DB_PATH))
    updated = [t for t, v in _MANIFEST["tables"].items() if v.get("status") == "updated"]
    kept = [t for t, v in _MANIFEST["tables"].items() if v.get("status") == "kept_previous"]
    log(f"  updated {len(updated)}: {', '.join(updated) or '-'}")
    log(f"  kept_previous {len(kept)}: {', '.join(kept) or '-'}")
    log("=" * 50)

    # Aggregate exit code: any kept_previous table this run = real fetch/validate
    # failure → nonzero, so run_refresh / cron / launchd actually see the failure
    # (previously main() always fell through to exit 0, hiding partial failures).
    code = compute_exit_code(_MANIFEST)
    if code:
        logger.error("partial failure: %d table(s) kept previous due to "
                     "fetch/validate failure: %s", len(kept), ", ".join(kept) or "-")
    else:
        logger.info("clean run: %d table(s) updated, no real failures", len(updated))
    return code


if __name__ == "__main__":
    # Share the SAME flock as the API refresh driver so a manual run and an
    # API-triggered refresh can never race on the shared staging DB.
    # When run_refresh spawns this script it already holds the lock in the parent
    # and sets REFRESH_LOCK_HELD=1, so we skip re-acquiring (would self-conflict);
    # a standalone `python scripts/01_fetch_data.py` acquires it here and exits
    # non-zero if another refresh already holds it.
    from contextlib import nullcontext

    if os.getenv("REFRESH_LOCK_HELD") == "1":
        _guard = nullcontext()
    else:
        sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        from backend.app.core.locking import refresh_lock
        _guard = refresh_lock()

    try:
        with _guard:
            sys.exit(main())
    except BlockingIOError:
        log("⛔ 已有刷新在进行中（另一进程持有刷新锁），本次退出")
        sys.exit(1)
