"""Offline, read-only replay. Usage: python scripts/experiments/compare_activity.py"""
import argparse
import sqlite3
import sys
import tempfile
from contextlib import closing
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from analysis.cycle_credit import classify_credit
from analysis.cycle_debt import classify_debt
from analysis.cycle_inventory import classify_inventory
from analysis.cycle_merrill import classify_merrill
from analysis.macro_score_v2 import SCORE_VERSION, compute_macro_score

HERE = ROOT / "docs/experiments/current-activity"
INPUTS = ["industry", "services", "retail", "unemployment"]
MODELS = ["activity", "v2", "v2_no_gdp"]


def activity_ranks(observations, window=36):
    """Midrank against past calendar months only. Missing parts never redistribute weight."""
    inputs = observations[INPUTS].copy().sort_index()
    inputs["unemployment"] *= -1
    ranks = []
    for month, row in inputs.iterrows():
        history = inputs.loc[month-window:month-1]
        n = history.count()
        ranks.append((100 * (history.lt(row).sum() + .5 * history.eq(row).sum()) / n)
                     .where(row.notna() & (n >= 12)))
    parts = pd.DataFrame(ranks, index=inputs.index).add_suffix("_rank")
    parts["activity"] = parts.mean(axis=1, skipna=False)
    return parts


def replay_v2(path, periods):
    if SCORE_VERSION != "macro-expansion-v2":
        raise ValueError("Frozen experiment requires macro-expansion-v2")
    results = {}
    # Never point a production scorer/writer at the live DB. SQLite backup
    # also includes committed WAL pages. Descending cuts only touch this copy.
    with tempfile.TemporaryDirectory() as temp:
        db_path = str(Path(temp) / "replay.db")
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as src, closing(sqlite3.connect(db_path)) as db:
            src.backup(db)
            db.execute("PRAGMA journal_mode=DELETE")
            tables = [name for name, in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
                      if "date" in {r[1] for r in db.execute(f'PRAGMA table_info([{name}])')}]
            for m in sorted(periods, reverse=True):
                end = str((m+1).start_time.date())
                for t in tables:
                    db.execute(f'DELETE FROM [{t}] WHERE date >= ?', (end,))
                db.commit()
                frames = [f(db_path) for f in (classify_merrill, classify_credit, classify_inventory, classify_debt)]
                b = compute_macro_score(db_path, *frames)
                blind = compute_macro_score(db_path, frames[0].iloc[:0], *frames[1:])
                def usable(s):
                    return s["score"] if s["as_of"] and s["as_of"][:7] == str(m) else None
                results[m] = dict(v2=usable(b), v2_no_gdp=usable(blind), v2_label=b["label"],
                                  v2_coverage=b["coverage"], **{"v2_"+k:v["score"] for k,v in b["components"].items()})
    return pd.DataFrame.from_dict(results, orient="index").sort_index()


def bands(values, width=5):
    return pd.Series(np.select([values < 50-width, values > 50+width], ["偏弱", "偏强"], default="中性"),
                     index=values.index).where(values.notna())


def quarter_panel(months):
    ends = months[months.index.month % 3 == 0].copy()
    ends.index = ends.index.asfreq("Q")
    # diff/shift must never jump over a missing quarter.
    q = ends.reindex(pd.period_range(ends.index.min(), ends.index.max(), freq="Q"))
    q["gdp_change"] = q.gdp_yoy.diff().round(4)
    q["persistence"] = q.gdp_change.shift(1)
    q["gdp_gap"] = q.gdp_yoy - q.gdp_yoy.shift(1).rolling(12, min_periods=8).median()
    early = months.reindex(q.index.asfreq("M", how="end") - 1)
    early.index = q.index
    earlier = pd.to_datetime(early.released) < pd.to_datetime(q.released)
    q["early_month"] = pd.Series((q.index.asfreq("M", how="end")-1).astype(str), index=q.index).where(earlier)
    for name in MODELS + ["activity60"]:
        q[name+"_change"] = q[name].diff().round(5)
        q[name+"_early_change"] = (early[name].where(earlier)-q[name].shift(1)).round(5)
    return q


def accuracy_table(q):
    result = []
    for window, subset in [("全部", q), ("2023年前", q[q.index.year < 2023]), ("2023年起", q[q.index.year >= 2023])]:
        for timing, suffix in [("季末同期", "_change"), ("季中早测", "_early_change")]:
            signals = [m + suffix for m in MODELS + ["activity60"]]
            common = subset.dropna(subset=["gdp_change", "persistence", *signals])
            common = common[common.gdp_change != 0]
            hits = pd.DataFrame({k: np.sign(common[k]) == np.sign(common.gdp_change) for k in [*signals, "persistence"]})
            result.append({"window": window, "timing": timing, "n": len(common),
                           **{k: int(hits[k+suffix].sum()) for k in MODELS + ["activity60"]},
                           "persistence": int(hits.persistence.sum()),
                           "only_activity_vs_blind": int((hits[signals[0]] & ~hits[signals[2]]).sum()),
                           "only_blind_vs_activity": int((~hits[signals[0]] & hits[signals[2]]).sum())})
    return pd.DataFrame(result)


def run(db_path, evidence, output):
    observations = pd.read_csv(evidence, dtype={"month": str})
    observations.index = pd.PeriodIndex(observations.pop("month"), freq="M")
    if observations.index.has_duplicates or not observations.index.is_monotonic_increasing:
        raise ValueError("duplicate or unsorted release months")
    months = observations.reindex(pd.period_range(observations.index.min(), observations.index.max(), freq="M"))
    m = months.join(activity_ranks(months)).join(activity_ranks(months, 60).activity.rename("activity60"))
    m = m.join(replay_v2(db_path, m.index))
    for name in MODELS:
        m[name+"_band"] = bands(m[name])
    q = quarter_panel(m)
    accuracy = accuracy_table(q)
    output.mkdir(parents=True, exist_ok=True)
    for name, frame, label in [("monthly",m,"month"), ("quarterly",q,"quarter")]:
        frame.to_csv(output/(name+".csv"), index_label=label, float_format="%.4f")
    accuracy.to_csv(output/"direction.csv", index=False)
    paired = m.dropna(subset=MODELS)
    # Calendar cells encode state, not change. Distinguish neutral from unknown.
    def cell(period):
        if period not in paired.index:
            return "—"
        row = paired.loc[period]
        return "/".join(b.removeprefix("偏")[0] for b in (row.activity_band, row.v2_band))
    calendar = ["# 当期活动 / v2：月度状态对照", "",
                "每格按 A1 / 原版 v2 排列，强、中、弱为两者共同的 45–55 中性带，不是增长率或升降方向。— 表示缺少可比读数（含预热及 1–2 月合报）。", "",
                "| 年 | " + " | ".join(f"{i} 月" for i in range(1,13)) + " |",
                "|" + "---|"*13]
    for y in sorted(set(paired.index.year)):
        calendar.append(f"| {y} | " + " | ".join(cell(pd.Period(f"{y}-{i:02d}",freq="M")) for i in range(1,13)) + " |")
    (output/"calendar.md").write_text("\n".join(calendar)+"\n", encoding="utf-8")
    print(accuracy.to_string(index=False))
    for width in [5, 1]:
        print(f"monthly pairs: {len(paired)}; different (±{width}):",
              (bands(paired.activity,width)!=bands(paired.v2,width)).sum())
    strength = []
    for name, sub in [("全部", q), ("2023年起", q[q.index.year>=2023])]:
        d = sub.dropna(subset=["gdp_gap", *MODELS, "activity60"])
        ranks = d[[*MODELS, "activity60", "gdp_gap"]].rank().corr()["gdp_gap"]
        strength.append({"window":name, "n":len(d), **ranks.drop("gdp_gap").to_dict()})
    strength = pd.DataFrame(strength)
    strength.to_csv(output/"levels.csv", index=False, float_format="%.4f")
    print("Spearman vs GDP growth gap:\n"+strength.round(3).to_string(index=False))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=ROOT / "data/macro_data.db")
    parser.add_argument("--evidence", type=Path, default=HERE/"nbs-releases.csv")
    parser.add_argument("--output", type=Path, required=True, help="separate experiment results directory")
    args = parser.parse_args()
    run(args.db, args.evidence, args.output)
