"""Offline, deterministic verification of the staged ingestion pipeline.

No network, no real DB touched — everything runs in a temp dir. Proves the root
cure: bad/empty/partial/eroded fetches never overwrite good data, the live DB is
mutated only by an atomic rename, and a mid-run crash leaves production intact.

Run:  .venv312/bin/python scripts/_pipeline_test.py
"""

import importlib.util
import os
import sqlite3
import sys
import tempfile

import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import _pipeline as P  # noqa: E402

_failures = []


def check(name, cond, detail=""):
    print(f"  [{'PASS' if cond else 'FAIL'}] {name}" + (f"  ({detail})" if detail and not cond else ""))
    if not cond:
        _failures.append(name)


# ──────────────────────────────────────────────────────────────────────────────
# 1) validate() unit cases
# ──────────────────────────────────────────────────────────────────────────────
def good_money(n=500):
    return pd.DataFrame({"date": pd.date_range(end="2024-12-01", periods=n, freq="MS").strftime("%Y-%m-%d"),
                         "m2_yoy": [8.0 + i * 0.01 for i in range(n)]})


print("\n=== 1. validate() gate cases ===")
check("good 500-row money_supply passes", P.validate(good_money(), "money_supply")[0])
check("empty rejected", not P.validate(pd.DataFrame(), "money_supply")[0])
check("below min_rows rejected", not P.validate(good_money(100), "money_supply")[0])
check("missing required col rejected", not P.validate(good_money().drop(columns=["m2_yoy"]), "money_supply")[0])
nan_col = good_money(); nan_col["m2_yoy"] = float("nan")
check("all-NaN required col rejected", not P.validate(nan_col, "money_supply")[0])
check("distinct-date erosion rejected (500→50)", not P.validate(good_money(50), "money_supply", prev_distinct_dates=500)[0])
# the lpr grain-fairness case: 152 distinct vs prev 152 → must NOT false-reject
_lpr = pd.DataFrame({"date": pd.date_range("2013-10-01", periods=152, freq="MS").strftime("%Y-%m-%d"),
                     "lpr_1y": [3.0] * 152})
check("lpr no false-reject at equal distinct dates", P.validate(_lpr, "lpr", prev_distinct_dates=152)[0])
check("household_income small annual ok", P.validate(good_money(10).rename(columns={"m2_yoy": "income_abs"})[["date", "income_abs"]], "household_income")[0])

# value-range gate: >10% of non-null values outside the calibrated domain → reject
def _cpi_with_outliers(n_bad, n=200):
    return pd.DataFrame({"date": pd.date_range("2010-01-01", periods=n, freq="MS").strftime("%Y-%m-%d"),
                         "cpi_yoy": [99.0] * n_bad + [2.0] * (n - n_bad)})

ok, _ = P.validate(_cpi_with_outliers(10), "cpi")          # 5% outside → pass
check("ranges: 5% outliers pass", ok)
ok, reason = P.validate(_cpi_with_outliers(30), "cpi")     # 15% outside → reject
check("ranges: 15% outliers rejected", not ok)
check("ranges: reason names col + bounds", "cpi_yoy" in reason and "[-5, 30]" in reason)
ok, reason = P.validate(_cpi_with_outliers(0).assign(cpi_yoy=2000.0), "cpi")
check("ranges: whole-table ×1000 unit error rejected", not ok)


# dtype gate (P-M7): a required numeric col that arrived as strings → reject
def _ppi(newest="2026-07-01", n=220):
    dates = pd.date_range(end=pd.Timestamp(newest), periods=n, freq="MS").strftime("%Y-%m-01")
    return pd.DataFrame({"date": dates, "ppi_yoy": [1.0 + (i % 20) * 0.1 for i in range(n)]})

_TODAY = pd.Timestamp("2026-08-23")
_str = _ppi(); _str["ppi_yoy"] = _str["ppi_yoy"].astype(str)
ok, reason = P.validate(_str, "ppi", today=_TODAY)
check("dtype: required string col rejected", not ok)
check("dtype: reason names col + not numeric", "ppi_yoy" in reason and "numeric" in reason)

# freshness gate (P-M7): newest date too far behind today → reject frozen source
check("freshness: recent monthly ppi passes", P.validate(_ppi("2026-07-01"), "ppi", today=_TODAY)[0])
ok, reason = P.validate(_ppi("2025-06-01"), "ppi", today=_TODAY)   # ~14 months stale
check("freshness: stale (frozen) ppi rejected", not ok)
check("freshness: reason names max_date_lag", "max_date_lag" in reason and "stale" in reason)
ok, reason = P.validate(_ppi("2030-01-01"), "ppi", today=_TODAY)
check("freshness: future newest cannot mask stale actuals", not ok and "future date" in reason)
check("freshness: table without max_date_lag is exempt (old money_supply ok)",
      P.validate(good_money(500), "money_supply", today=_TODAY)[0])


# ──────────────────────────────────────────────────────────────────────────────
# 2) Full staged flow: good + bad + partial fetchers, atomic commit
# ──────────────────────────────────────────────────────────────────────────────
print("\n=== 2. staged flow (good + empty + partial + crash) ===")
with tempfile.TemporaryDirectory() as d:
    live = os.path.join(d, "macro_data.db")
    staging = os.path.join(d, "macro_data.db.staging")
    backup_dir = os.path.join(d, "backups")

    # seed a "live" production DB with a good money_supply (581 rows)
    c0 = sqlite3.connect(live)
    good_money(581).to_sql("money_supply", c0, if_exists="replace", index=False)
    c0.commit(); c0.close()
    live_hash_before = pd.io.sql.read_sql("SELECT * FROM money_supply", sqlite3.connect(live)).to_csv()

    # ① backup
    bk = P.backup_db(live, backup_dir)
    check("backup created", bk and os.path.exists(bk))
    check("backup is a copy of live", pd.io.sql.read_sql("SELECT * FROM money_supply", sqlite3.connect(bk)).shape[0] == 581)

    # ② open staging (copies live → staging; old good data now inside staging)
    P.open_staging(live, staging)
    check("staging file exists", os.path.exists(staging))
    check("staging inherits good table", P.table_distinct_dates(sqlite3.connect(staging), "money_supply") == 581)

    # load the REAL gated save_to_db from 01_fetch_data (digit name → importlib)
    spec = importlib.util.spec_from_file_location("_fetch_mod", os.path.join(HERE, "01_fetch_data.py"))
    fmod = importlib.util.module_from_spec(spec); spec.loader.exec_module(fmod)

    conn = sqlite3.connect(staging)
    fmod._MANIFEST.clear(); fmod._MANIFEST.update({"ts": "t", "akshare": "test", "tables": {}})

    # good fetch → should update
    fmod.save_to_db(good_money(581), "money_supply", conn)
    change = fmod._MANIFEST["tables"]["money_supply"]["changes"]["m2_yoy"]
    check("accepted refetch has a real receipt, not a new period", not change["advanced"] and not change["revised"])
    # empty fetch → must keep previous
    fmod.save_to_db(pd.DataFrame(), "money_supply", conn)
    # partial fetch (1 row) → must keep previous
    fmod.save_to_db(good_money(1), "money_supply", conn)
    conn.commit(); conn.close()

    check("manifest recorded good+empty+partial", len(fmod._MANIFEST["tables"]) >= 1)
    check("staging still has 581 good rows (bad fetches rejected)",
          P.table_distinct_dates(sqlite3.connect(staging), "money_supply") == 581)

    # ③ crash simulation: do NOT commit → live must be byte-identical to before
    live_hash_mid = pd.io.sql.read_sql("SELECT * FROM money_supply", sqlite3.connect(live)).to_csv()
    check("live UNTOUCHED before commit (crash-safe)", live_hash_mid == live_hash_before)

    # ④ commit (atomic) → live now reflects staging; pre-commit live lands in vintage
    vintage_dir = os.path.join(d, "vintages")
    vintage = P.commit_staging(staging, live, vintage_dir)
    check("staging removed after commit", not os.path.exists(staging))
    check("live updated to good data after commit",
          P.table_distinct_dates(sqlite3.connect(live), "money_supply") == 581)
    check("commit returns vintage snapshot of pre-commit live",
          vintage is not None and os.path.exists(vintage)
          and pd.io.sql.read_sql("SELECT * FROM money_supply", sqlite3.connect(vintage)).shape[0] == 581)

# ──────────────────────────────────────────────────────────────────────────────
# 3) Vintage snapshot rotation + edge cases
# ──────────────────────────────────────────────────────────────────────────────
print("\n=== 3. vintage snapshot / rotation ===")
with tempfile.TemporaryDirectory() as d:
    live = os.path.join(d, "macro_data.db")
    vintage_dir = os.path.join(d, "vintages")
    check("snapshot None when live absent", P.snapshot_vintage(live, vintage_dir) is None)

    c0 = sqlite3.connect(live)
    good_money(500).to_sql("money_supply", c0, if_exists="replace", index=False)
    c0.commit(); c0.close()

    # pre-seed 12 older vintages; the next snapshot is #13 → oldest must be pruned
    os.makedirs(vintage_dir)
    for i in range(12):
        open(os.path.join(vintage_dir, f"macro_data_202001{i:02d}_000000.db"), "w").close()
    oldest = os.path.join(vintage_dir, "macro_data_20200100_000000.db")
    v = P.snapshot_vintage(live, vintage_dir)
    check("snapshot created", v is not None and os.path.exists(v))
    remaining = sorted(os.listdir(vintage_dir))
    check("rotation keeps exactly MAX_VINTAGES", len(remaining) == P.MAX_VINTAGES)
    check("oldest pruned", not os.path.exists(oldest))
    check("newest kept", os.path.basename(str(v)) == remaining[-1])


# ──────────────────────────────────────────────────────────────────────────────
# 4) live 直写表（commentary/signal_history）在 commit 前并入 staging
#    回归场景：抓取窗口内写入 live 的 AI 评论批次不得被原子替换静默回滚
# ──────────────────────────────────────────────────────────────────────────────
print("\n=== 4. live-only tables preserved across commit ===")
with tempfile.TemporaryDirectory() as d:
    live = os.path.join(d, "macro_data.db")
    staging = os.path.join(d, "macro_data.db.staging")
    vintage_dir = os.path.join(d, "vintages")

    c0 = sqlite3.connect(live)
    good_money(500).to_sql("money_supply", c0, if_exists="replace", index=False)
    c0.execute("CREATE TABLE commentary (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, text TEXT NOT NULL)")
    c0.execute("INSERT INTO commentary (ts, text) VALUES ('2026-08-01T00:00:00', 'old batch')")
    c0.commit(); c0.close()

    P.open_staging(live, staging)
    # 抓取窗口开始 → staging 已有旧评论；此时 live 又写入新批次（模拟生成完成于窗口内）
    c1 = sqlite3.connect(live)
    c1.execute("INSERT INTO commentary (ts, text) VALUES ('2026-08-17T00:00:00.123', 'fresh batch mid-fetch')")
    c1.commit(); c1.close()
    # staging 侧照常替换闸管表（模拟本轮抓到的 money_supply 更新）
    c2 = sqlite3.connect(staging)
    good_money(520).to_sql("money_supply", c2, if_exists="replace", index=False)
    c2.commit(); c2.close()

    P.commit_staging(staging, live, vintage_dir)

    c3 = sqlite3.connect(live)
    texts = [r[0] for r in c3.execute("SELECT text FROM commentary ORDER BY id")]
    ids = [r[0] for r in c3.execute("SELECT id FROM commentary ORDER BY id")]
    n_money = P.table_distinct_dates(c3, "money_supply")
    pk_ok = c3.execute("INSERT INTO commentary (ts, text) VALUES ('2099-01-01T00:00:00','post-commit')").rowcount == 1
    c3.commit(); c3.close()

    check("mid-fetch commentary batch survives atomic commit", texts == ["old batch", "fresh batch mid-fetch"])
    check("commentary PK/ids preserved (autoincrement semantics intact)", ids == [1, 2] and pk_ok)
    check("gated table still updated by commit", n_money == 520)

    # live 无 commentary 表（fresh install）→ commit 不炸
    with tempfile.TemporaryDirectory() as d2:
        live2 = os.path.join(d2, "macro_data.db")
        staging2 = os.path.join(d2, "macro_data.db.staging")
        c = sqlite3.connect(live2)
        good_money(500).to_sql("money_supply", c, if_exists="replace", index=False)
        c.commit(); c.close()
        P.open_staging(live2, staging2)
        P.commit_staging(staging2, live2, os.path.join(d2, "vintages"))
        check("commit fine when live lacks preserve-tables", not os.path.exists(staging2))


# ──────────────────────────────────────────────────────────────────────────────
print("\n=== RESULT ===")
if _failures:
    print(f"❌ {len(_failures)} FAILED: {_failures}")
    sys.exit(1)
print("✅ ALL CHECKS PASSED — bad data can never overwrite good data")
