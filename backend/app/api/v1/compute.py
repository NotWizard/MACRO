"""Read-only presentation API; all updates are performed by the local Agent CLI."""
from datetime import date
from fastapi import APIRouter, HTTPException, Query
from backend.app.core import compute_analysis, compute_service, compute_store

router = APIRouter(prefix="/compute", tags=["compute"])

@router.get("/overview")
def overview(months: int | None = Query(None, ge=1, le=120), as_of: date | None = None, full: bool = False):
    return compute_analysis.overview(as_of.isoformat() if as_of else None, months, compact=not full)


@router.get("/panels/{panel_id}")
def panel(panel_id: str, months: int | None = Query(None, ge=1, le=120), as_of: date | None = None, version: str | None = None):
    day = as_of.isoformat() if as_of else None
    result = compute_analysis.panel_view(panel_id, day, months)
    _check_version(version, day)
    if result is None:
        raise HTTPException(404, "未知板块")
    return result


@router.get("/panels/{panel_id}/series/{series_id}")
def series(panel_id: str, series_id: str, months: int | None = Query(None, ge=1, le=120), as_of: date | None = None, version: str | None = None):
    day = as_of.isoformat() if as_of else None
    result = compute_analysis.panel_view(panel_id, day, months, series_id=series_id)
    _check_version(version, day)
    if result is None:
        raise HTTPException(404, "当前日期没有这条序列的来源记录")
    return result

def _check_version(version, day):
    if version is not None and version != compute_store.fact_identity(day)[0]:
        raise HTTPException(409, "事实版本已更新，请重新读取总览")

@router.get("/contract")
def contract():
    return compute_service.contract()
