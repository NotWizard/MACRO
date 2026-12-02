"""Offline regressions for as-filed book value and exchange-published ordinary-share P/B."""
from datetime import date, datetime, time, timedelta, timezone

import pytest

from backend.app.core import compute_pb as pb


def fact(end, filed, value, accession="a", start=None):
    r=dict(end=end,filed=filed,val=value,accn=accession,form="10-Q")
    if start:r["start"]=start
    return r


def raw_facts(eq,shares=None,income=None):
    return {"facts":{"us-gaap":{
        "StockholdersEquity":{"units":{"USD":eq}},
        "CommonStockSharesOutstanding":{"units":{"shares":shares or []}},
        "NetIncomeLoss":{"units":{"USD":income or []}},
    }}}


def chart(dates,closes,splits=None):
    times=[int(datetime.combine(date.fromisoformat(d),time(15),timezone.utc).timestamp()) for d in dates]
    return {"chart":{"result":[{"meta":{"symbol":"MU","currency":"USD"},"timestamp":times,
        "indicators":{"quote":[{"close":closes}]}, "events":{"splits":splits or {}}}]}}


def test_no_future_filing_no_cover_share_or_mixed_accession():
    data=raw_facts([fact("2024-12-31","2025-02-10",100),
                    fact("2025-03-31","2025-04-25",200,"b"),
                    fact("2025-03-31","2025-04-26",400,"amend")],
                   [fact("2024-12-31","2025-02-10",10),
                    fact("2025-03-31","2025-04-25",10,"b"),
                    fact("2025-03-31","2025-04-26",50,"different accession")])
    q=chart(["2025-02-10","2025-02-11","2025-04-25","2025-04-28"],[30]*4)
    vals=pb.mu_pb(data,q,date(2025,4,28))
    assert [(str(d),v) for d,v,_ in vals]==[("2025-02-11",3),("2025-04-25",3),("2025-04-28",1.5)]


def test_split_requires_price_share_basis_review():
    q=chart(["2025-02-11"],[30],{"s":{"date":1739286000,"numerator":2,"denominator":1}})
    with pytest.raises(ValueError,match="拆并股"):pb.mu_pb(raw_facts([],[]),q,date(2025,3,1))


def test_twse_parses_named_columns_blank_not_zero_and_validates_issuer_period():
    raw=dict(stat="OK",title="115年11月 台積電 個股日本益比",fields=["日期","股價淨值比","本益比"],
             data=[["115年11月25日","7.97","21.88"],["115/11/26","--","22.6"]])
    assert [(str(d),v) for d,v,_ in pb.tw_rows(raw,"202611")]==[("2026-11-25",7.97)]
    with pytest.raises(ValueError):pb.tw_rows(raw,"202610")
    with pytest.raises(ValueError):pb.tw_rows({**raw,"title":"其他"},"202611")


def test_window_counts_only_observations_and_rejects_missing_month():
    start=date(2019,1,1)
    arr=[(start+timedelta(days=i),2,"") for i in range(2200) if (start+timedelta(days=i)).weekday()<5]
    stats=list(pb.window_stats(arr))
    assert stats[0] is None and stats[-1][1:]==(2,2,2,100)
    # Future observations do not affect the prior session's band.
    assert stats[-2]==list(pb.window_stats(arr[:-1]))[-1]
    short=arr[:1000]+arr[1025:]
    assert list(pb.window_stats(short))[-1] is None


def test_market_holiday_at_window_start_is_not_a_lost_five_years_of_history():
    day=date(2026,2,5); start=pb.years_before(day,5)
    d=start-timedelta(days=30); points=[]
    while d<=day:
        if d.weekday()<5 and not start<=d<=start+timedelta(days=11):
            points.append((d,4,""))
        d+=timedelta(days=1)
    assert list(pb.window_stats(points))[-1] is not None
    assert list(pb.window_stats([r for r in points if r[0]>start]))[-1] is None


def test_ttm_roe_uses_annual_plus_ytd_minus_last_ytd_not_annualized_quarter():
    eq=[fact(end,pub,val) for end,pub,val in [
        ("2023-06-30","2023-08-10",100),("2023-12-31","2024-02-10",140),("2024-06-30","2024-08-10",200)]]
    income=[fact(e,p,v,start=s) for s,e,p,v in [
        ("2023-01-01","2023-06-30","2023-08-10",4),
        ("2023-01-01","2023-12-31","2024-02-10",15),
        ("2024-01-01","2024-06-30","2024-08-10",16),
        ("2024-04-01","2024-06-30","2024-08-10",12)]]
    a=pb.roe_points("MU",raw_facts(eq,income=income),date(2024,8,10))
    assert len(a)==1 and a[0].value==18 and a[0].published_at=="2024-08-10"
    assert pb.roe_points("MU",raw_facts(eq,income=income),date(2024,8,9))==[]


def test_tsm_uses_reviewed_taiwan_reports_not_iasb_annual_or_adr_currency():
    from backend.app.schemas.compute import ObservationBatch
    evidence=pb.store.ROOT/"data/ai_compute_evidence"
    roe=ObservationBatch.model_validate_json((evidence/"2026-11-26-tsm-tifrs-roe.json").read_bytes()).observations
    last=roe[-1]
    # Q3 available from the Nov 13 SEC exhibit. All five inputs are in NT$ thousands.
    assert last.basis=="TIFRS" and last.published_at=="2026-11-13"
    assert last.value==pytest.approx(200*(1717882627+2042106112-1212138637)/(4998306972+6997901424))
    ops=ObservationBatch.model_validate_json((evidence/"2026-11-26-tsm-asset-cycle.json").read_bytes()).observations
    assert all(o.entity=="TSM" and o.basis=="TIFRS" and o.currency=="TWD" and o.frequency=="quarterly" for o in ops)
    q3={o.metric:o.value for o in ops if str(o.period_end)=="2026-09-30"}
    assert q3=={"cash_capex":(1289970777-846764746)*1000,"depreciation":(577300259-359541458)*1000}


def test_depreciation_and_amortization_do_not_invent_quarterly_pure_depreciation():
    from backend.app.core.compute_collect import sec_points
    raw=raw_facts([])
    raw["facts"]["us-gaap"].update({
        "Depreciation":{"units":{"USD":[fact("2024-12-31","2025-02-10",95,start="2024-01-01")]}},
        "DepreciationDepletionAndAmortization":{"units":{"USD":[
            fact("2024-09-30","2024-11-05",70,start="2024-01-01"),
            fact("2024-12-31","2025-02-10",100,start="2024-01-01")]}}
    })
    q=[o for o in sec_points("MU",raw,as_of="2025-03-01") if o.frequency=="quarterly"]
    assert [(o.metric,o.value) for o in q]==[("depreciation_amortization",30)]
