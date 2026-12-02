"""Point-in-time P/B for MU common stock and TWSE:2330, never the TSM ADR.

Use the standalone CLI or collect_pb() under the compute collector's write lock.
Raw publisher responses are local cache artifacts, not a redistributable price feed.
"""
from __future__ import annotations

import argparse
from bisect import bisect_left, bisect_right, insort
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time, timedelta, timezone
import json
import math
import os
from pathlib import Path
import re
from zoneinfo import ZoneInfo

import requests

from backend.app.core import compute_store as store
from backend.app.schemas.compute import Observation, ObservationBatch, today


MU_FACTS = "https://data.sec.gov/api/xbrl/companyfacts/CIK0000723125.json"
FINMIND = "https://api.finmindtrade.com/api/v4/data"
MU_QUOTES = "https://query1.finance.yahoo.com/v8/finance/chart/MU"
TWSE = "https://wwwc.twse.com.tw/rwd/zh/afterTrading/BWIBBU"
TWSE_DAILY = "https://openapi.twse.com.tw/v1/exchangeReport/BWIBBU_ALL"
FILING_FORMS = {"10-Q", "10-K", "10-Q/A", "10-K/A", "20-F", "20-F/A", "6-K"}
MU_SCOPE = "MU 普通股 · SEC 已披露归母权益及期末流通股数；美元"
TW_SCOPE = "TWSE:2330 台湾普通股 · 交易所每日股价净值比；非 ADR"
YEARS = 5
CACHE = store.ROOT / "data/ai_compute_cache/pb"


def years_before(day, years):
    try:
        return day.replace(year=day.year-years)
    except ValueError:  # Feb 29
        return day.replace(year=day.year-years, day=28)


def _raw(session, url, params, key, validator, *, refresh=False, offline=False):
    path = CACHE / (key + ".json")
    if path.is_file() and (offline or not refresh):
        data = json.loads(path.read_bytes())
        validator(data)
        return data
    if offline:
        raise ValueError(f"没有已核实的本地缓存：{key}")
    response = session.get(url, params=params, timeout=(8, 22))
    response.raise_for_status()
    data = response.json()
    validator(data)
    CACHE.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    tmp.replace(path)
    return data


def _facts(payload, taxonomy, tag, unit):
    return [r for r in payload["facts"].get(taxonomy, {}).get(tag, {}).get("units", {}).get(unit, [])
            if r.get("form") in FILING_FORMS and r.get("filed") and r.get("end")
            and r["end"] <= r["filed"] and math.isfinite(r["val"])]


def _balances(facts):
    def index(tag, unit):
        return {(r["filed"], r["accn"], r["end"]): r["val"]
                for r in _facts(facts, "us-gaap", tag, unit) if not r.get("start")}
    equity, shares = index("StockholdersEquity", "USD"), index("CommonStockSharesOutstanding", "shares")
    # Never substitute weighted-average diluted shares or cover-page shares.
    return sorted((filing, end, accession, equity[key], shares[key])
                  for key in equity.keys() & shares.keys() for filing, accession, end in [key])


def mu_prices(chart):
    obj = chart["chart"]["result"][0]
    if obj["meta"].get("symbol") != "MU" or obj["meta"].get("currency") != "USD":
        raise ValueError("不是 MU 美元普通股行情")
    zone = ZoneInfo("America/New_York")
    bars = obj["indicators"]["quote"][0]["close"]
    if not bars or len(bars) != len(obj["timestamp"]):
        raise ValueError("MU 日线缺失或错位")
    splits = sorted(datetime.fromtimestamp(v["date"], zone).date()
                    for v in obj.get("events", {}).get("splits", {}).values())
    return sorted((datetime.fromtimestamp(t, zone).date(), float(p))
                  for t, p in zip(obj["timestamp"], bars) if p and p > 0 and math.isfinite(p)), splits


def mu_pb(facts, chart, cutoff):
    balances = iter(_balances(facts))
    pending, known = next(balances, None), None
    prices, splits = mu_prices(chart)
    # Yahoo close (not dividend-adjusted close) already adjusts pre-split prices.
    # Fail closed until an audited price/share-basis bridge exists for a split.
    if splits:
        raise ValueError(f"MU 行情窗口有拆并股 {splits}：未核实股数与报价基准，不覆盖旧库")
    rows = []
    for day, close in prices:
        if day > cutoff:
            break
        iso = day.isoformat()
        while pending and pending[0] < iso:  # No intraday filing timestamp: use next session.
            if known is None or (pending[1], pending[0]) >= (known[1], known[0]):
                known = pending
            pending = next(balances, None)
        if not known: continue
        filed, end, accn, eq, count = known
        if eq <= 0 or count <= 0 or (day-date.fromisoformat(end)).days > 200:
            continue
        rows.append((day, close*count/eq,
                     f"MU Close={close:.5f} USD; common shares={count}; equity={eq} USD; "
                     f"balance={end}; SEC filed={filed}; accession={accn}; {MU_FACTS}"))
    return rows


def tw_rows(payload, year_month):
    if payload.get("stat") != "OK" or not re.search(r"\s台積電\s", payload.get("title","")):
        raise ValueError(f"TWSE {year_month} 不是 2330 可用月报")
    fields = payload["fields"]
    if "股價淨值比" not in fields or "日期" not in fields:
        raise ValueError("TWSE 缺日期或股價淨值比字段")
    out, seen = [], set()
    for row in payload["data"]:
        values = dict(zip(fields, row))
        m = re.fullmatch(r"(\d{2,3})(?:年|/)(\d{1,2})(?:月|/)(\d{1,2})日?", values["日期"])
        if not m: raise ValueError("TWSE 日期格式改变")
        day = date(int(m[1])+1911,int(m[2]),int(m[3]))
        if day.strftime("%Y%m") != year_month or day in seen:
            raise ValueError("TWSE 观测月份不符或日期重复")
        seen.add(day)
        v = values["股價淨值比"]
        if v in ("", "--", "-", None): continue
        num = float(v)
        if num > 0 and math.isfinite(num):
            out.append((day,num,f"TWSE:2330 {values['日期']}；股價淨值比={v}；適用財報年/季={values.get('財報年/季','未附')}"))
    if not out: raise ValueError("TWSE 全月没有有效 PB")
    return sorted(out)


def window_stats(history):
    """Per-session empirical rank including ties, linear empirical quantiles.

    Require five calendar years, at least 1,100 valid closes and no >20-day
    internal hole. Weekends/holidays are not observations.
    """
    sorted_values, left, last_gap = [], 0, None
    for i,(day,val,_) in enumerate(history):
        start = years_before(day,YEARS)
        if i and (day-history[i-1][0]).days>20: last_gap = history[i-1][0]
        while left<i and history[left][0]<=start:
            sorted_values.pop(bisect_left(sorted_values,history[left][1]))
            left+=1
        insort(sorted_values,val)
        if (len(sorted_values)<1100 or history[0][0]>start or (history[left][0]-start).days>20
                or (last_gap is not None and last_gap>=start)):
            yield None
            continue
        def q(p):
            pos=p*(len(sorted_values)-1); lo=int(pos); hi=math.ceil(pos)
            return sorted_values[lo]+(sorted_values[hi]-sorted_values[lo])*(pos-lo)
        yield (len(sorted_values), q(.2), q(.5), q(.8), 100*bisect_right(sorted_values,val)/len(sorted_values))


def _point(entity,metric,day,value,scope,url,locator,*,frequency="daily",published=None):
    local = ZoneInfo("America/New_York" if entity=="MU" else "Asia/Taipei")
    stamp = published or datetime.combine(day,time(16,30),local).isoformat()
    return Observation(entity=entity,metric=metric,period_end=day, frequency=frequency,
                       value=round(value,6), unit="%" if metric in {"roe_ttm","pb_percentile_5y"} else "ratio",
                       basis="US-GAAP" if entity=="MU" else "IFRS",scope=scope,
                       source_url=url,source_id="pb:"+entity,source_locator=locator,
                       published_at=stamp,method="parser")


def daily_points(entity,rows,cutoff):
    out=[]; start=years_before(cutoff,5)
    rows=[r for r in rows if r[0]<=cutoff]
    if not rows or (cutoff-rows[-1][0]).days>10:
        raise ValueError(f"{entity} 最近交易日未核实")
    for (day,val,loc),stats in zip(rows,window_stats(rows)):
        if day<=start: continue
        url = ("https://finance.yahoo.com/quote/MU/history/" if entity=="MU" else
               f"{TWSE}?response=json&date={day:%Y%m}01&stockNo=2330")
        if loc.startswith("TWSE OpenAPI:"):
            url=TWSE_DAILY
        elif loc.startswith("FinMind:"):
            url=f"{FINMIND}?dataset=TaiwanStockPER&data_id=2330&start_date={day}&end_date={day}"
        scope=MU_SCOPE if entity=="MU" else TW_SCOPE
        out.append(_point(entity,"price_to_book",day,val,scope,url,loc))
        if stats:
            for k,v in zip(("pb_p20_5y","pb_median_5y","pb_p80_5y","pb_percentile_5y"),stats[1:]):
                out.append(_point(entity,k,day,v,scope,url,
                                  f"过去五年同一发行人有效交易日 n={stats[0]}；含当日，不前填。{loc}"))
    return out


def roe_points(entity,facts,cutoff):
    """Rolling year / average beginning & ending common equity. YTD is not TTM."""
    if entity!="MU":raise ValueError("台湾合并报表采用 TIFRS 原表，不与 SEC 年报口径混用")
    tax,eq_tag,earn_tag,unit,url = "us-gaap","StockholdersEquity","NetIncomeLoss","USD",MU_FACTS
    ef=_facts(facts,tax,eq_tag,unit); nf=_facts(facts,tax,earn_tag,unit)
    dates=sorted({r["filed"] for r in nf if r["filed"]<=cutoff.isoformat()})
    points=[]
    for filed in dates:
        current=[r for r in nf if r["filed"]==filed and r.get("start")]
        if not current:continue
        end=max(r["end"] for r in current)
        if date.fromisoformat(end)<years_before(cutoff,5):continue
        def unique_latest(rows,key):
            out={}
            for r in sorted((v for v in rows if v["filed"]<=filed),key=lambda v:(v["filed"],v["accn"])):
                out[key(r)]=r
            return out
        eq=unique_latest(ef,lambda r:r["end"])
        income=unique_latest([r for r in nf if r.get("start")],lambda r:(r["start"],r["end"]))
        flows=sorted((r for (s,e),r in income.items() if e==end), key=lambda r:r["start"])
        if not flows or end not in eq:continue
        y=flows[0]; start=date.fromisoformat(y["start"]); finish=date.fromisoformat(end)
        duration=(finish-start).days+1
        if 350<=duration<=380:
            net=y["val"]; prior=(start-timedelta(days=1)).isoformat()
            detail=f"{y['start']}..{end} NI={net}"
        else:
            fyend=(start-timedelta(days=1)).isoformat()
            annual=[r for (a,b),r in income.items() if b==fyend and 350<=(date.fromisoformat(b)-date.fromisoformat(a)).days+1<=380]
            if len(annual)!=1:continue
            full=annual[0]
            comps=[r for (a,b),r in income.items() if a==full["start"] and
                   abs((date.fromisoformat(b)-date.fromisoformat(a)).days+1-duration)<=7]
            if len(comps)!=1:continue
            prior=comps[0]["end"]
            net=full["val"]+y["val"]-comps[0]["val"]
            detail=f"FY {fyend} NI {full['val']} + YTD {end} {y['val']} − YTD {prior} {comps[0]['val']}"
        if prior not in eq or min(eq[prior]["val"],eq[end]["val"])<=0:continue
        ratio=200*net/(eq[prior]["val"]+eq[end]["val"])
        points.append(_point(entity,"roe_ttm",finish,ratio,"归母 TTM 净利润 / 期初期末平均归母权益",url,
            f"{tax} {earn_tag}/{eq_tag}; {detail}; equity {prior}={eq[prior]['val']}, {end}={eq[end]['val']} {unit}; "
            f"filed={filed}; accession={y['accn']}",frequency="ttm",published=filed))
    return points


def _session():
    s=requests.Session()
    s.headers["User-Agent"]=os.getenv("COMPUTE_SEC_USER_AGENT","MACRO-Personal-Research/1.0")
    return s


def _cached_tw_month(item):
    m, refresh, offline=item
    with _session() as s:
        kwargs=dict(params={"response":"json","date":m+"01","stockNo":"2330"},key="tw2330_"+m,
                    validator=lambda j:tw_rows(j,m),refresh=refresh,offline=offline)
        return tw_rows(_raw(s,TWSE,**kwargs),m)


def _tw_history(session,months,begin,cutoff,offline,force):
    try:
        with ThreadPoolExecutor(max_workers=2) as ex:
            return [r for block in ex.map(_cached_tw_month,months) for r in block]
    except (requests.RequestException,ValueError):
        # If a month is unavailable, use only the same TWSE series from FinMind.
        # Require actual overlapping dates/values from the official publisher.
        def daily(raw):
            match=[item for item in raw if item.get("Code")=="2330" and item.get("Name")=="台積電"]
            if len(match)!=1:raise ValueError("TWSE 最新日表没有唯一 2330")
            item=match[0];s=item["Date"]
            if not re.fullmatch(r"\d{7}",s):raise ValueError("TWSE 日表日期不可识别")
            day=date(1911+int(s[:3]),int(s[3:5]),int(s[5:7]))
            val=float(item["PBratio"])
            if not math.isfinite(val) or val<=0:raise ValueError("台积电日表 PB 无效")
            return day,val,f"TWSE OpenAPI: 2330; Date={s}; PBratio={val}"
        raw=_raw(session,TWSE_DAILY,{},"tw_daily_"+str(cutoff),daily,refresh=force,offline=offline)
        official=[daily(raw)]
        # The daily feed can be one day ahead/behind when markets are open.
        # Include a pinned, already verified month to anchor a historical cutoff.
        for month,_,_ in (months[0],months[-1]):
            existing=CACHE/("tw2330_"+month+".json")
            if existing.is_file():official.extend(tw_rows(json.loads(existing.read_bytes()),month))
        return _tw_mirror_history(session,official,begin,cutoff,offline,force)


def _tw_mirror_history(session,official,begin,cutoff,offline,force):
    def parse(payload):
        if payload.get("status")!=200:raise ValueError("FinMind 无可用响应")
        result={}
        for r in payload["data"]:
            d=date.fromisoformat(r["date"]); val=float(r["PBR"])
            if r["stock_id"]!="2330" or d in result:raise ValueError("FinMind 标的或粒度不符")
            if val>0 and math.isfinite(val) and begin<=d<=cutoff:
                result[d]=(d,val,f"FinMind: TaiwanStockPER; data_id=2330; date={d}; PBR={val}")
        overlap=[(v,result[d][1]) for d,v,_ in official if d in result]
        if not overlap or any(abs(a-b)>.00001 for a,b in overlap):
            raise ValueError("FinMind 未与相同台湾普通股官方 PB 匹配")
        result.update({d:(d,v,l) for d,v,l in official if d<=cutoff})
        return sorted(result.values())
    params={"dataset":"TaiwanStockPER","data_id":"2330","start_date":str(begin),"end_date":str(cutoff)}
    data=_raw(session,FINMIND,params,"finmind_2330_"+str(cutoff),parse,refresh=force,offline=offline)
    return parse(data)


def fetch_pb(entity,cutoff,*,offline=False,force=False):
    as_of=cutoff
    market=ZoneInfo("America/New_York" if entity=="MU" else "Asia/Taipei")
    local=datetime.now(market)
    cutoff=min(cutoff,local.date() if local.time()>=time(16,30) else local.date()-timedelta(days=1))
    begin=years_before(cutoff,10)-timedelta(days=12)
    with _session() as session:
        if entity=="MU":
            def verify(f):
                if int(f.get("cik",-1))!=723125 or not f.get("facts"):raise ValueError("错误的 SEC 发行人")
            facts=_raw(session,MU_FACTS,{},"sec_MU_"+as_of.isoformat(),verify,refresh=force,offline=offline)
            def utcstamp(d):return int(datetime.combine(d,time.min,timezone.utc).timestamp())
            q={"period1":utcstamp(begin),"period2":utcstamp(local.date()+timedelta(days=1)),
               "interval":"1d","events":"splits"}
            prices=_raw(session,MU_QUOTES,q,"mu_"+cutoff.isoformat(),mu_prices,refresh=force,offline=offline)
            rows=mu_pb(facts,prices,cutoff)
            roe=roe_points(entity,facts,cutoff)
        else:
            months=[];m=begin.replace(day=1)
            while m<=cutoff:
                months.append((m.strftime("%Y%m"),force or m==cutoff.replace(day=1),offline))
                m=(m.replace(day=28)+timedelta(days=4)).replace(day=1)
            # One official report per calendar month, only the open month is refreshed.
            rows=_tw_history(session,months,begin,cutoff,offline,force)
            roe=[]
            for path in sorted((store.ROOT/"data/ai_compute_evidence").glob("*-tsm-tifrs-roe.json")):
                batch=ObservationBatch.model_validate_json(path.read_bytes())
                if any(o.entity!="TSM" or o.metric!="roe_ttm" or o.basis!="TIFRS" for o in batch.observations):
                    raise ValueError("TSM ROE 补档口径错误")
                roe.extend(o for o in batch.observations if o.published_at[:10]<=cutoff.isoformat())
        series=daily_points(entity,rows,cutoff)+roe
        newest=max(r[0] for r in rows if r[0]<=cutoff)
        if not any(p.metric=="pb_percentile_5y" and p.period_end==newest for p in series):
            raise ValueError(f"{entity} 最新五年窗口不完整；保留原有观察")
        return series


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--as-of",type=date.fromisoformat,default=today())
    parser.add_argument("--entities",nargs="+",choices=("MU","TSM"),default=["MU","TSM"])
    parser.add_argument("--offline",action="store_true")
    parser.add_argument("--force",action="store_true")
    parser.add_argument("--apply",action="store_true",help="默认仅校验；显式写入算力库")
    args=parser.parse_args()
    if args.as_of>today():parser.error("--as-of 不能晚于今天")
    from backend.app.core.locking import refresh_lock
    failures=0
    for entity in dict.fromkeys(args.entities):
        try:
            pts=fetch_pb(entity,args.as_of,offline=args.offline,force=args.force)
            batch=ObservationBatch(observations=pts)
            if args.apply:
                with refresh_lock(store.DB_PATH.parent/".ai_compute.lock"):
                    result=store.import_batch(batch)
                    store.log("pb:"+entity,"ok",result["inserted"],f"{len(pts)} 条；最新 PB {max(p.period_end for p in pts)}")
            else:result=store.import_batch(batch,dry_run=True)
            print(json.dumps({"entity":entity,**result,"latest":{k:next((p.value for p in reversed(pts) if p.metric==k),None)
                for k in ("price_to_book","pb_percentile_5y","roe_ttm")}},ensure_ascii=False),flush=True)
        except Exception as exc:
            failures+=1
            print(f"{entity} 未写入：{type(exc).__name__}: {exc}",flush=True)
    return 1 if failures else 0


if __name__=="__main__": raise SystemExit(main())
