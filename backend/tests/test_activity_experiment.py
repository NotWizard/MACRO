import hashlib
import shutil
import sqlite3
from pathlib import Path

import pandas as pd
import pytest
from lxml import html

from scripts.experiments.activity_releases import extract
from scripts.experiments.compare_activity import HERE, INPUTS, activity_ranks, accuracy_table, bands, quarter_panel, replay_v2


def test_midrank_past_only_strict_coverage_and_employment_direction():
    idx = pd.period_range("2018-01", periods=16, freq="M")
    data = pd.DataFrame(5., columns=INPUTS, index=idx)
    data.loc[idx[13],"unemployment"] = 9
    data.loc[idx[14],"retail"] = None
    data.loc[idx[15],"retail"] = 100
    a = activity_ranks(data)
    assert a.iloc[:12].activity.isna().all()
    assert a.iloc[12].activity == 50
    assert a.iloc[13].unemployment_rank == 0 and a.iloc[13].activity == 37.5
    assert pd.isna(a.iloc[14].activity)
    pd.testing.assert_frame_equal(a.iloc[:-1],activity_ranks(data.iloc[:-1]))
    sparse = data.iloc[:12].copy()
    sparse.loc[idx[0]+60] = 1
    assert pd.isna(activity_ranks(sparse).iloc[-1].activity)


def test_quarter_comparison_requires_adjacent_quarters_and_early_release():
    dates = pd.period_range("2019-03", "2021-12", freq="M")
    m = pd.DataFrame({"gdp_yoy":range(len(dates)), "released":[str((d+1).start_time.date()) for d in dates]},index=dates)
    for c in ["v2","activity","v2_no_gdp","activity60"]:
        m[c] = m.gdp_yoy * 2
    m.loc["2021-05","released"] = "2021-07-01"  # same release day as end-June
    m = m.drop(pd.Period("2020-06",freq="M"))
    q = quarter_panel(m)
    assert pd.isna(q.loc["2020Q3","gdp_change"])
    assert pd.isna(q.loc["2021Q2","activity_early_change"])
    assert q.loc["2021Q3","activity_early_change"] == 4
    s = accuracy_table(q).iloc[0]
    assert s.n and s.activity == s.v2 == s.n


@pytest.mark.parametrize("month,expected", [("2022/07/15 10:00", 0.4), ("2022/08/15 10:00", None)])
def test_original_release_selects_single_quarter_not_cumulative(month, expected):
    obs = 6 if expected else 7
    doc = html.fromstring(f"""<div><div class="detail-title-des">{month}</div><div class="txt-content"><table>
    <tr><td>指标</td><td>{obs}月</td><td>1-{obs}月</td></tr><tr><td>绝对量</td><td>同比增长（%）</td></tr>
    <tr><td>一、国内生产总值（亿元）</td><td>12</td><td>0.4（二季度）</td><td>40</td><td>2.5</td></tr>
    <tr><td>二、服务业生产指数</td><td>…</td><td>2.7</td><td>…</td><td>6.7</td></tr></table></div></div>""")
    row = extract(doc,"fixture")
    assert row["services"] == 2.7 and row.get("gdp_yoy") == expected
    assert list(bands(pd.Series([44,45,55,56]))) == ["偏弱","中性","中性","偏强"]


def test_replay_is_read_only_and_blinded_score_excludes_gdp(tmp_path):
    fixture = Path(__file__).parent/"fixtures/macro_data.db"
    db = tmp_path/"work.db"
    shutil.copyfile(fixture, db)
    digest = lambda: hashlib.sha256(db.read_bytes()).digest()
    before = digest()
    periods = pd.period_range("2024-11","2025-12",freq="M")[[0,-1]]
    original = replay_v2(db, periods)
    assert digest() == before
    with sqlite3.connect(db) as con:
        con.execute("UPDATE derived_quarterly SET gdp_yoy=gdp_yoy+20 WHERE date>='2025-01'")
    altered = replay_v2(db, periods)
    assert original.iloc[0].v2 == altered.iloc[0].v2
    assert original.iloc[-1].v2 != altered.iloc[-1].v2
    pd.testing.assert_series_equal(original.v2_no_gdp, altered.v2_no_gdp)


def test_frozen_evidence_and_scorecards_agree():
    releases = pd.read_csv(HERE/"nbs-releases.csv")
    months = pd.PeriodIndex(releases.month, freq="M")
    expected = pd.period_range("2018-03", "2026-10", freq="M")
    assert list(months) == list(expected[expected.month >= 3])
    assert releases[INPUTS].notna().all().all()
    assert (pd.DatetimeIndex(pd.to_datetime(releases.released)).to_period("M") == months+1).all()
    assert list(releases.gdp_yoy.notna()) == list(months.month % 3 == 0)
    assert releases.url.str.startswith("https://").all()
    m = pd.read_csv(HERE/"monthly.csv")
    m.index = pd.PeriodIndex(m.pop("month"), freq="M")
    a = activity_ranks(releases.set_index(months).reindex(expected)).activity
    pd.testing.assert_series_equal(m.activity, a, check_names=False, check_freq=False, atol=.00005)
    pd.testing.assert_frame_equal(accuracy_table(quarter_panel(m)),pd.read_csv(HERE/"direction.csv"))
