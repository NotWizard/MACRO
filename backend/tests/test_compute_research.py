from backend.app.core.compute_analysis import _key_changes


def row(entity, metric, dates, values, frequency, *, scope="A", stale=False):
    return dict(id=scope, entity=entity, metric=metric, frequency=frequency, kind="actual", stale=stale,
                unit="ratio", currency=None, scope=scope,
                points=[dict(period_end=d, value=v) for d, v in zip(dates, values)])


def test_changes_do_not_join_different_issues_skip_quarters_or_infer_from_one_trade():
    isolated = [row("CRWV","bond_spread_bp",["2026-11-23"],[400],"daily"),
                row("CRWV","bond_spread_bp",["2026-11-24"],[500],"daily",scope="B"),
                row("DELL","new_orders",["2026-01-31","2026-10-30"],[200,300],"quarterly")]
    assert not _key_changes(isolated)
    valid = row("CRWV","bond_spread_bp",["2026-11-23","2026-11-25"],[400,425],"daily")
    changes = _key_changes(isolated+[valid])
    assert len(changes)==1 and changes[0]["previous"]==400 and changes[0]["lens"]=="bonds"
    assert not _key_changes([dict(valid,stale=True)])
