"""Quarter-end household debt estimates using only then-eligible GDP periods."""
import pandas as pd


def with_debt_basis(frame, gdp):
    out = frame.copy()
    periods = pd.to_datetime(gdp["date"]).dt.to_period("Q")
    # Without a release calendar use a conservative convention, not the
    # quarter-start key of the cumulative GDP observation as its release date.
    fallback = periods.dt.end_time.dt.normalize() + pd.offsets.MonthEnd(1)
    released = pd.to_datetime(gdp.get("available_from", fallback), errors="coerce").fillna(fallback)
    rows = pd.DataFrame({"period": periods, "released": released, "amount": gdp["gdp_abs"]}).dropna()
    rows = rows[rows.amount > 0].sort_values(["period", "released"])
    denominators, bases, sources = [], [], []
    for q in pd.to_datetime(out.date).dt.to_period("Q"):
        usable = rows[(rows.released <= q.end_time) & (rows.period >= q - 5) & (rows.period <= q)]
        full = usable[usable.period.dt.quarter == 4]
        last = (full if not full.empty else usable).tail(1)
        if last.empty:
            denominators.append(float("nan")); bases.append(None); sources.append(None)
        else:
            row = last.iloc[0]
            denominators.append(row.amount * 4 / row.period.quarter)
            bases.append("全年实绩" if row.period.quarter == 4 else "累计额年化估算")
            sources.append(str(row.period))
    denom = pd.Series(denominators, index=out.index, dtype=float)
    out["hh_gdp_basis"], out["hh_gdp_period"] = bases, sources
    out["hh_debt_abs"] = out.household / 100 * denom
    out["hh_income_share"] = out.income_abs / denom * 100
    out["hh_debt_to_income"] = out.hh_debt_abs / out.income_abs.where(out.income_abs > 0) * 100
    return out


def upgrade_legacy_basis(frame, conn):
    if "hh_gdp_basis" in frame or not {"hh_debt_to_income", "household", "income_abs", "date"} <= set(frame):
        return frame
    if not conn.execute("SELECT 1 FROM sqlite_master WHERE name='gdp'").fetchone():
        gdp = pd.DataFrame(columns=["date", "gdp_abs"])
    else:
        gdp = pd.read_sql("SELECT * FROM gdp", conn).reindex(columns=["date", "gdp_abs", "available_from"])
    return with_debt_basis(frame, gdp)
