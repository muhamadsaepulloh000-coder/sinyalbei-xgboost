"""Market overview API routes computed from stored OHLCV and latest signals."""

from fastapi import APIRouter, Depends, Query, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.quality import get_persisted_data_state
from ...data.repository import get_conn, get_latest_completed_run
from ...domain.universe import IHSG_SYMBOL

router = APIRouter()


def _round2(value):
    return round(float(value), 2) if value is not None else None


@router.get("/api/market/overview")
def get_market_overview(
    request: Request,
    limit: int = Query(default=10, ge=1, le=50),
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="market")
    with get_conn() as conn:
        rows = conn.execute(
            """
            WITH ranked AS (
                SELECT ticker, trade_date, close_price, volume,
                       ROW_NUMBER() OVER (PARTITION BY ticker ORDER BY trade_date DESC) AS rn
                FROM daily_ohlcv
                WHERE ticker NOT LIKE '^%'
            )
            SELECT r.ticker, r.trade_date, r.close_price, r.volume, r.rn,
                   i.company_name, i.sector, i.trading_status, i.is_lq45
            FROM ranked r
            JOIN issuers i ON i.ticker = r.ticker
            WHERE r.rn <= 2
            """
        ).fetchall()
        ihsg_rows = conn.execute(
            "SELECT trade_date, close_price FROM daily_ohlcv WHERE ticker=? ORDER BY trade_date DESC LIMIT 2",
            (IHSG_SYMBOL,),
        ).fetchall()
        latest_run = get_latest_completed_run()
        signal_counts = {"lolos": 0, "waspada": 0, "diblokir": 0}
        decision_counts: dict = {}
        if latest_run:
            for row in conn.execute(
                "SELECT gate_status, COUNT(*) AS n FROM signals WHERE run_id=? GROUP BY gate_status",
                (latest_run["run_id"],),
            ).fetchall():
                if row["gate_status"] in signal_counts:
                    signal_counts[row["gate_status"]] = int(row["n"])
            for row in conn.execute(
                "SELECT decision, COUNT(*) AS n FROM signals WHERE run_id=? GROUP BY decision",
                (latest_run["run_id"],),
            ).fetchall():
                decision_counts[row["decision"]] = int(row["n"])

    latest_by_ticker = {}
    for row in rows:
        if row["rn"] == 1:
            latest_by_ticker[row["ticker"]] = {"latest": row, "prev": None}
        elif row["ticker"] in latest_by_ticker:
            latest_by_ticker[row["ticker"]]["prev"] = row

    positions = []
    for ticker, pair in latest_by_ticker.items():
        cur = pair["latest"]
        prev = pair["prev"]
        close = float(cur["close_price"])
        change_pct = None
        if prev is not None and float(prev["close_price"]) > 0:
            change_pct = (close - float(prev["close_price"])) / float(prev["close_price"]) * 100.0
        volume = float(cur["volume"] or 0.0)
        positions.append(
            {
                "ticker": ticker,
                "company_name": cur["company_name"],
                "sector": cur["sector"],
                "trading_status": cur["trading_status"],
                "is_lq45": bool(cur["is_lq45"]),
                "trade_date": cur["trade_date"],
                "close": _round2(close),
                "volume": volume,
                "value_idr": round(close * volume, 2),
                "change_pct": _round2(change_pct),
            }
        )

    with_change = [p for p in positions if p["change_pct"] is not None]
    advancers = sum(1 for p in with_change if p["change_pct"] > 0)
    decliners = sum(1 for p in with_change if p["change_pct"] < 0)
    unchanged = sum(1 for p in with_change if p["change_pct"] == 0)

    sector_map: dict = {}
    for p in with_change:
        bucket = sector_map.setdefault(
            p["sector"], {"sector": p["sector"], "count": 0, "advancers": 0, "decliners": 0, "sum_change": 0.0}
        )
        bucket["count"] += 1
        bucket["sum_change"] += p["change_pct"]
        if p["change_pct"] > 0:
            bucket["advancers"] += 1
        elif p["change_pct"] < 0:
            bucket["decliners"] += 1
    sectors = [
        {
            "sector": b["sector"],
            "count": b["count"],
            "advancers": b["advancers"],
            "decliners": b["decliners"],
            "avg_change_pct": round(b["sum_change"] / b["count"], 2) if b["count"] else 0.0,
        }
        for b in sector_map.values()
    ]
    sectors.sort(key=lambda s: s["avg_change_pct"], reverse=True)

    ihsg = None
    if ihsg_rows:
        cur = ihsg_rows[0]
        prev = ihsg_rows[1] if len(ihsg_rows) > 1 else cur
        chg = (
            (float(cur["close_price"]) - float(prev["close_price"])) / float(prev["close_price"]) * 100.0
            if float(prev["close_price"])
            else 0.0
        )
        ihsg = {
            "date": cur["trade_date"],
            "close": _round2(cur["close_price"]),
            "change_pct": _round2(chg),
        }

    latest_trade_date = max((p["trade_date"] for p in positions), default=None)
    data_state = get_persisted_data_state(latest_trade_date)
    return {
        "as_of_date": latest_trade_date,
        "universe": {
            "total": len(positions),
            "advancers": advancers,
            "decliners": decliners,
            "unchanged": unchanged,
            "no_previous_bar": len(positions) - len(with_change),
        },
        "ihsg": ihsg,
        "top_gainers": sorted(with_change, key=lambda p: p["change_pct"], reverse=True)[:limit],
        "top_losers": sorted(with_change, key=lambda p: p["change_pct"])[:limit],
        "most_active": sorted(positions, key=lambda p: p["value_idr"], reverse=True)[:limit],
        "sectors": sectors,
        "signals_summary": {
            "run_id": latest_run["run_id"] if latest_run else None,
            "gate_counts": signal_counts,
            "decision_counts": decision_counts,
        },
        "freshness": {
            "stale_minutes": data_state["stale_minutes"],
            "freshness_status": data_state["freshness_status"],
            "degraded": data_state["degraded"],
            "sync_status": data_state["sync_status"],
            "last_sync_at": data_state["last_sync_at"],
        },
        "provenance": {
            "source": data_state["source"],
            "license_note": "Delayed/free data; no paid Level-2 or licensed order-flow data.",
            "value_note": "value_idr diestimasi dari close x volume (bukan nilai transaksi resmi BEI).",
            "breadth_basis": "Perubahan harga memakai dua bar OHLCV tersimpan terakhir per emiten.",
        },
    }
