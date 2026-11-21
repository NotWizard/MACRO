"""Optional source readback; never changes the frozen experiment observations."""
import argparse
import calendar
import csv
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests
from lxml import html

FIELDS = ["month", "released", "industry", "services", "retail", "unemployment", "gdp_yoy", "url"]


def document(url, cache=None):
    name = url.split("/")[-2]+"-article.html" if url.endswith("/article.html") else url.rsplit("/", 1)[-1]
    path = cache / name if cache and name else None
    if path and path.is_file():
        body = path.read_bytes()
    else:
        response = requests.get(url, timeout=25)
        response.raise_for_status()
        body = response.content
        if path:
            path.write_bytes(body)
    return html.fromstring(body.decode("utf-8-sig"))


def number(text):
    # Only a plain observed number, optionally labelled as a single quarter.
    match = re.fullmatch(r"([+-]?\d+(?:\.\d+)?)(?:[（(][一二三四]季度[）)])?", text)
    return float(match[1]) if match else None


def extract(doc, url, published=None):
    stamp = published or "".join(doc.xpath('//div[contains(@class,"detail-title-des")]//text()'))
    date = re.search(r"(20\d\d)[/-](\d{1,2})[/-](\d{1,2})", stamp)
    if not date:
        return None
    released = pd.Timestamp(*map(int, date.groups()))
    period = released.to_period("M") - 1
    content = doc.xpath('//div[@class="txt-content"]')
    if period.month < 3:
        return None  # No single-month activity score from Jan-Feb joint data.
    content = content[0] if content else doc
    out = dict(month=str(period), released=str(released.date()), url=url)
    if "/english/" in url.lower():
        text = " ".join(" ".join(content.xpath(".//p//text()")).split())
        start = rf"\bIn {calendar.month_name[period.month]}, "
        for key, metric in [
            ("industry", r"(?:the real growth of )?(?:the )?(?:total )?value added of (?:the )?industrial enterprises"),
            ("services", r"the Index of Services Production"),
            ("retail", r"the total retail sales of consumer goods"),
            ("unemployment", r"the (?:urban surveyed unemployment rate|surveyed unemployment rate in urban areas|surveyed urban unemployment rate)"),
        ]:
            hit = re.search(start + metric + r"(.{0,110}?)\b(\d+(?:\.\d+)?) percent\b", text, re.I)
            if hit:
                out[key] = float(hit[2]) * (-1 if re.search("declin|decreas|fell|drop|down by", hit[1], re.I) else 1)
        if period.month % 3 == 0:
            quarter = ["first", "second", "third", "fourth"][period.quarter-1]
            hit = re.search(rf"(\d+(?:\.\d+)?) percent for the {quarter} quarter", text, re.I)
            if hit:
                out["gdp_yoy"] = float(hit[1])
        return out if "services" in out else None
    for table in content.xpath(".//table"):
        rows = [["".join(c.text_content().split()) for c in r.xpath("./td|./th")] for r in table.xpath(".//tr")]
        if not any(len(r) >= 2 and r[0] == "指标" and r[1] in {f"{period.month}月", f"{period.month}月份"} for r in rows):
            continue
        if not any(any("同比增长" in c for c in r) for r in rows):
            continue
        for r in rows:
            if len(r) < 5:
                continue
            name = re.sub(r"^[一二三四五六七八九十]+、", "", r[0])
            for label, key, position in [
                ("规模以上工业增加值", "industry", 2), ("服务业生产指数", "services", 2),
                ("社会消费品零售总额", "retail", 2), ("全国城镇调查失业率", "unemployment", 1),
            ]:
                if re.fullmatch(label + r"(?:[（(].*?[)）])?", name):
                    out[key] = number(r[position])
            if name.startswith("国内生产总值（亿元）") and period.month in (3, 6, 9, 12):
                out["gdp_yoy"] = number(r[2])
                if period.month == 3 and out["gdp_yoy"] is None:
                    out["gdp_yoy"] = number(r[4])  # Q1 cumulative is exactly Q1.
    # Government reprints sometimes omit the tables. Only accept figures
    # explicitly attributed to this MONTH, not cumulative or two-year growth.
    text = "".join(" ".join(content.xpath(".//p//text()")).split())
    month = rf"(?<![\d—–至-]){period.month}月份?[，,]?(?:全国)?"
    for key, pattern in [
        ("industry", r"规模以上工业增加值(?:同比|比上年同期)(?:实际)?"),
        ("services", r"服务业生产指数(?:同比|比上年同期)?"),
        ("retail", r"社会消费品零售总额(?:(?:为|达到)?[\d.,]+亿元[，,])?(?:同比|比上年同期)"),
        ("unemployment", r"城镇调查失业率(?:为|是)"),
    ]:
        if out.get(key) is None:
            direction = "" if key == "unemployment" else "(增长|下降)"
            match = re.search(month + pattern + direction + r"(\d+(?:\.\d+)?)%", text)
            if match:
                out[key] = float(match.groups()[-1]) * (-1 if match[1]=="下降" else 1)
    if period.month % 3 == 0 and out.get("gdp_yoy") is None:
        head = re.search(r"初步核算.{0,320}", text)
        if head:
            q = "一二三四"[period.quarter-1]
            if period.month == 3:
                pattern = r"一季度(?:国内|我国国内)生产总值[^。]{0,70}?(?:同比|比上年同期)"
            else:
                pattern = q + r"季度(?:国内生产总值)?(?:同比|比上年同期)?"
            area = head[0] if period.month == 3 else head[0].split("分季度看")[-1].split("从环比看")[0].split("分产业看")[0]
            match = re.search(pattern + r"(增长|下降)(\d+(?:\.\d+)?)%", area)
            if match:
                out["gdp_yoy"] = float(match[2]) * (-1 if match[1] == "下降" else 1)
    if out.get("unemployment") is None:
        # These two publications explicitly list monthly rates together.
        for month_key, phrase in [
            ("2018-03", r"1至3月份，全国城镇调查失业率分别为[\d.]+%、[\d.]+%和([\d.]+)%"),
            ("2022-06", r"4月份，全国城镇调查失业率为[\d.]+%；5、6月份连续回落，分别为[\d.]+%、([\d.]+)%"),
        ]:
            match = re.search(phrase, text) if str(period) == month_key else None
            if match:
                out["unemployment"] = float(match[1])
    return out if out.get("services") is not None else None


def verify(snapshot, cache=None):
    """Compare archived values to what can still be extracted from each pinned source."""
    with snapshot.open(encoding="utf-8") as stream:
        rows = list(csv.DictReader(stream))
    def check(row):
        try:
            doc = document(row["url"], cache)
            raw = extract(doc, row["url"], row["released"])
            if not raw:
                return row["month"] + ": original table/text unavailable; verify manually"
            different = [k for k in FIELDS[2:-1] if row[k] and raw.get(k) != float(row[k])]
            if different:
                return row["month"] + ": check original for " + ", ".join(different)
        except requests.RequestException as e:
            return row["month"] + ": " + type(e).__name__
        return None
    with ThreadPoolExecutor(2) as pool:
        problems = [r for r in pool.map(check, rows) if r]
    print(f"{len(rows)-len(problems)}/{len(rows)} releases verified")
    for item in problems:
        print(item)
    return not problems


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--cache", type=Path, help="optional directory for original HTML")
    args = parser.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    raise SystemExit(0 if verify(args.snapshot, args.cache) else 1)
