"""Definitions for a small, source-checked sample of physical memory spot quotes.

No crawler: the local Agent transcribes individual public facts, or imports a
separately licensed dataset under a new definition. A news date is not a quote date.
"""
from datetime import date, timedelta
from urllib.parse import urlsplit


# These identifiers are also the scope keys in the evidence import format.
SPOT_SPECS = {
    "MEM_DDR4": ("memory_spot_price", "USD/chip", "weekly",
                 "TrendForce | branded DDR4 8Gb (1Gx8) 3200 MT/s | weekly spot observation"),
    "MEM_DDR5": ("memory_spot_price", "USD/chip", "daily",
                 "TrendForce | branded DDR5 16Gb (2Gx8) 4800/5600 | 18:10 GMT+8 session average"),
    "MEM_NAND": ("nand_wafer_spot_price", "USD/die", "weekly",
                 "TrendForce | 512Gb TLC NAND wafer spot | USD per die"),
}
METRIC_IDS = {spec[0] for spec in SPOT_SPECS.values()}
SOURCE_ID = "trendforce_public_spot"
VERSION = "spot-v1"


def validate_memory_observation(point):
    """Fail closed on swapped SKUs, eTT/modules, currencies or basis changes."""
    if point.entity not in SPOT_SPECS and point.metric not in METRIC_IDS:
        return
    if (point.metric, point.unit, point.frequency, point.scope) != SPOT_SPECS.get(point.entity):
        raise ValueError("存储现货的品种、频率、单位或固定规格不符；合约、白片、模组不能替代")
    if (point.kind != "actual" or point.currency != "USD" or point.basis != "reported"
            or point.source_id != SOURCE_ID or point.definition_version != VERSION
            or point.period_start is not None or point.value <= 0):
        raise ValueError("现货须为当日/当周实际正报价；不同供应商或估算不能混入现行序列")
    source = urlsplit(point.source_url)
    if not (source.hostname in {"www.trendforce.com", "www.dramexchange.com", "img.trendforce.com"}
            or (source.hostname == "web.archive.org" and source.path.startswith("/web/")
                and source.path.split("/", 3)[-1].rstrip("/") == "https://www.dramexchange.com")):
        raise ValueError("存储现货须有报价发布者原文、原图或该报价板的有日期归档")


def memory_horizons(series):
    """Percent changes at exactly 28/91 calendar days, never nearest/Nth row.

    Expects one already grouped and as-of filtered compute_analysis._series
    record. Returns null for absent dates, no points or an unrecognised series.
    """
    gaps = {"4w": None, "13w": None}
    if (series.get("metric"), series.get("unit"), series.get("frequency"),
        series.get("scope")) != SPOT_SPECS.get(series.get("entity")):
        return gaps
    values = {date.fromisoformat(p["period_end"]): p["value"] for p in series["points"]
              if p.get("value") is not None and p["value"] > 0}
    if values:
        end = max(values)
        for weeks in (4, 13):
            prior = values.get(end - timedelta(weeks=weeks))
            if prior is not None:
                gaps[f"{weeks}w"] = (values[end] / prior - 1) * 100
    return gaps
