"""Calibration, ADWIN monitoring, degradation alarms, and Ablation robustness API routes."""

import math
from fastapi import APIRouter, Depends, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.repository import get_conn, get_latest_completed_run

router = APIRouter()


@router.get("/api/calibration")
def get_calibration(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="calibration")
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "points": [], "residuals": [], "adwin_events": [], "summary": {}}
    run_id = latest["run_id"]
    with get_conn() as conn:
        pts = [dict(r) for r in conn.execute("SELECT * FROM calibration_points WHERE run_id=? ORDER BY alpha ASC", (run_id,)).fetchall()]
        res = [r["abs_err_pct"] for r in conn.execute("SELECT abs_err_pct FROM nonconformity_residuals WHERE run_id=?", (run_id,)).fetchall()]
        drifts = [dict(r) for r in conn.execute("SELECT ticker, event_date, old_mean, new_mean, window_len FROM adwin_events WHERE run_id=? ORDER BY event_date DESC LIMIT 40", (run_id,)).fetchall()]
        hist_cov = conn.execute(
            "SELECT COUNT(*) AS n, SUM(CASE WHEN is_covered=1 THEN 1 ELSE 0 END) AS hits FROM signal_history WHERE run_id=? AND is_covered IS NOT NULL",
            (run_id,),
        ).fetchone()

    target_pct = (1.0 - float(latest["alpha"])) * 100.0
    rolling_cov = (float(hist_cov["hits"] or 0) / float(hist_cov["n"]) * 100.0) if (hist_cov and hist_cov["n"]) else None
    cov_gap = round(rolling_cov - target_pct, 2) if rolling_cov is not None else None
    alarm_status = "stabil"
    if cov_gap is not None and cov_gap < -5.0:
        alarm_status = "degradasi"
    elif cov_gap is not None and cov_gap < -2.5:
        alarm_status = "waspada"

    return {
        "run_id": run_id,
        "cp_method": latest["cp_method"],
        "alpha": latest["alpha"],
        "summary": latest["summary"],
        "points": pts,
        "residuals": res,
        "adwin_events": drifts,
        "monitoring": {
            "target_pct": round(target_pct, 1),
            "rolling_coverage_pct": round(rolling_cov, 2) if rolling_cov is not None else None,
            "calibration_gap_pp": cov_gap,
            "sample_count": int(hist_cov["n"] or 0) if hist_cov else 0,
            "alarm_status": alarm_status,
        },
    }


@router.get("/api/ablation")
def get_ablation(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="ablation")
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "metrics": [], "series": [], "trades": [], "sensitivity": [], "robustness": {}}
    run_id = latest["run_id"]
    with get_conn() as conn:
        metrics = [dict(r) for r in conn.execute("SELECT * FROM ablation_metrics WHERE run_id=? AND scope='PORTFOLIO'", (run_id,)).fetchall()]
        series = [dict(r) for r in conn.execute("SELECT * FROM backtest_series WHERE run_id=? ORDER BY trade_date ASC", (run_id,)).fetchall()]
        trades = [dict(r) for r in conn.execute("SELECT ticker, entry_date, exit_date, entry_price, exit_price, gross_ret_pct, net_ret_pct, exit_reason, vol_zscore FROM backtest_trades WHERE run_id=? ORDER BY entry_date DESC", (run_id,)).fetchall()]
        try:
            bootstrap = [dict(r) for r in conn.execute("SELECT comparison, is_primary, mean_diff_pct, ci_low_pct, ci_high_pct, p_value, p_value_holm, significant_95, n_days, n_reps FROM bootstrap_comparisons WHERE run_id=? ORDER BY is_primary DESC, id ASC", (run_id,)).fetchall()]
        except Exception:
            bootstrap = []

    # Fee & slippage sensitivity analysis on executed sample trades
    executed = [t for t in trades if t["exit_reason"] != "Batal anomali"]
    sensitivity = []
    for total_cost_pct in (0.40, 0.60, 0.80, 1.00):
        if executed:
            adj = [t["gross_ret_pct"] - total_cost_pct for t in executed]
            avg_r = sum(adj) / len(adj)
            win_r = sum(1 for v in adj if v > 0) / len(adj) * 100.0
        else:
            avg_r, win_r = 0.0, 0.0
        sensitivity.append({
            "cost_rt_pct": round(total_cost_pct, 2),
            "avg_net_ret_pct": round(avg_r, 2),
            "win_rate_pct": round(win_r, 1),
            "sample_trades": len(executed),
        })

    # Simple Deflated Sharpe haircut note (prefer V5 full_sys when available, else V4 xgb_cp_vol)
    full = next((m for m in metrics if m["variant"] == "full_sys"), None) or next((m for m in metrics if m["variant"] == "xgb_cp_vol"), None)
    raw_sr = float(full["sharpe_ratio"]) if (full and full["sharpe_ratio"] is not None) else 0.0
    n_obs = max(30, len(series))
    n_trials = max(5, len([m for m in metrics if m["variant"] != "naive"]))
    trial_penalty = math.sqrt(2.0 * math.log(float(n_trials)) / n_obs)
    deflated_sr = round(raw_sr - trial_penalty, 2)

    return {
        "run_id": run_id,
        "summary": latest["summary"],
        "metrics": metrics,
        "series": series,
        "trades": trades,
        "bootstrap": bootstrap,
        "sensitivity": sensitivity,
        "robustness": {
            "raw_sharpe": round(raw_sr, 2),
            "deflated_sharpe_proxy": deflated_sr,
            "trials_adjusted": n_trials,
            "oos_observations": n_obs,
        },
    }
