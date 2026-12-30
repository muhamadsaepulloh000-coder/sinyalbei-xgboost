"""Model performance, run history, baseline comparison, and artifact health API routes."""

from pathlib import Path

from fastapi import APIRouter, Depends, Request

from ...core.security import AuthPrincipal, enforce_rate_limit, require_role
from ...data.repository import get_conn, get_latest_completed_run

router = APIRouter()


def _parse_json(raw):
    import json

    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return None


@router.get("/api/model-performance")
def get_model_performance(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="model_performance")
    latest = get_latest_completed_run()
    with get_conn() as conn:
        run_rows = conn.execute(
            "SELECT * FROM model_runs ORDER BY finished_at DESC, started_at DESC"
        ).fetchall()
        runs = []
        for row in run_rows:
            d = dict(row)
            d["summary"] = _parse_json(d.pop("summary_json", None)) or {}
            runs.append(d)

        artifact_rows = conn.execute(
            "SELECT run_id, ticker, horizon, artifact_path FROM model_artifacts"
        ).fetchall()
        artifact_by_run: dict = {}
        missing_files = 0
        for r in artifact_rows:
            bucket = artifact_by_run.setdefault(r["run_id"], {"count": 0, "missing_files": 0})
            bucket["count"] += 1
            if not Path(r["artifact_path"]).is_file():
                bucket["missing_files"] += 1
                missing_files += 1

        latest_run_row = None
        residual_stats = []
        calibration_points = []
        bootstrap_count = 0
        bootstrap_note = None
        if latest:
            rid = latest["run_id"]
            latest_run_row = latest
            calibration_points = [
                dict(r)
                for r in conn.execute(
                    "SELECT alpha, target_pct, split_cp_pct, sliding_cp_pct, mean_width_pct, q_hat_pct FROM calibration_points WHERE run_id=? ORDER BY alpha",
                    (rid,),
                ).fetchall()
            ]
            latest_summary = _parse_json(latest.get("summary_json")) or {}
            oos_count = int(latest_summary.get("total_oos_preds", 0))
            for point in calibration_points:
                point["sample_count"] = oos_count
                point["evidence_status"] = "recorded" if oos_count >= 30 else "insufficient"
            residual_stats = [
                {
                    "run_id": r["run_id"],
                    "count": int(r["n"] or 0),
                    "mean_abs_err_pct": round(float(r["mean_err"]), 3) if r["mean_err"] is not None else None,
                    "max_abs_err_pct": round(float(r["max_err"]), 3) if r["max_err"] is not None else None,
                }
                for r in conn.execute(
                    "SELECT run_id, COUNT(*) AS n, AVG(abs_err_pct) AS mean_err, MAX(abs_err_pct) AS max_err FROM nonconformity_residuals GROUP BY run_id"
                ).fetchall()
            ]
            bootstrap_count = int(
                conn.execute(
                    "SELECT COUNT(*) FROM bootstrap_comparisons WHERE run_id=?", (rid,)
                ).fetchone()[0]
            )
            if bootstrap_count == 0:
                bootstrap_note = (
                    "Tabel bootstrap_comparisons kosong untuk run ini (run selesai sebelum migrasi v004). "
                    "Dapat dihitung ulang deterministik dari backtest_series tanpa retraining."
                )

    return {
        "runs": runs,
        "run_count": len(runs),
        "latest": latest_run_row,
        "latest_summary": (latest_run_row or {}).get("summary", {}),
        "artifacts": {
            "total": len(artifact_rows),
            "missing_files": missing_files,
            "by_run": [
                {"run_id": rid, **vals}
                for rid, vals in sorted(artifact_by_run.items(), key=lambda kv: kv[0], reverse=True)
            ],
        },
        "residual_stats": residual_stats,
        "calibration_points": calibration_points,
        "bootstrap": {"count": bootstrap_count, "note": bootstrap_note},
        "provenance": {
            "source": "SQLite model_runs, model_artifacts, nonconformity_residuals, calibration_points",
            "note": "Semua metrik berasal dari walk-forward out-of-sample yang tersimpan, bukan dihitung ulang dari data in-sample.",
        },
    }


def compute_baseline_comparison() -> dict:
    """Return baseline metrics evaluated on the trainer's identical walk-forward slices."""
    latest = get_latest_completed_run()
    if not latest:
        return {"run_id": None, "evaluation_rows": 0, "models": [], "date_range": None}
    run_id = latest["run_id"]
    with get_conn() as conn:
        row = conn.execute(
            "SELECT summary_json FROM model_runs WHERE run_id=?", (run_id,)
        ).fetchone()
    summary = _parse_json(row["summary_json"]) if row else None
    recorded = (summary or {}).get("baseline_comparison")
    if not recorded:
        return {
            "run_id": run_id,
            "evaluation_rows": int((summary or {}).get("total_oos_preds", 0)),
            "models": [],
            "date_range": (summary or {}).get("date_range"),
            "evidence_status": "insufficient",
            "provenance": {
                "note": "Run ini tidak menyimpan baseline dari slice walk-forward yang sama; tidak dihitung ulang dari label OOS yang tumpang tindih."
            },
        }

    baseline_labels = {
        "naive_zero": "Naive Zero (0%)",
        "naive_last_return": "Naive Last Return",
        "mean_return": "Mean Return",
    }
    models = [
        {
            "name": name,
            "label": baseline_labels.get(name, name),
            "kind": "baseline",
            "mae_pct": metrics.get(f"{name}_mae"),
            "rmse_pct": metrics.get(f"{name}_rmse"),
            "sample_count": metrics.get(f"{name}_n"),
            "dir_acc_pct": metrics.get(f"{name}_dir_acc_pct"),
            "precision_pct": metrics.get(f"{name}_precision_pct"),
            "recall_pct": metrics.get(f"{name}_recall_pct"),
            "f1": metrics.get(f"{name}_f1"),
        }
        for name, metrics in recorded.items()
    ]
    models.append(
        {
            "name": "xgb",
            "label": "XGBoost OOS",
            "kind": "model",
            "mae_pct": summary.get("oos_mae_pct"),
            "rmse_pct": summary.get("oos_rmse_pct"),
            "sample_count": int(summary.get("total_oos_preds", 0)),
        }
    )
    return {
        "run_id": run_id,
        "evaluation_rows": int(summary.get("total_oos_preds", 0)),
        "date_range": summary.get("date_range"),
        "models": models,
        "evidence_status": (
            "recorded" if int(summary.get("total_oos_preds", 0)) >= 30 else "insufficient"
        ),
        "provenance": {
            "source": "model_runs.summary_json (trainer walk-forward)",
            "method": "Baselines fitted on each training slice and evaluated on the matching XGBoost OOS dates.",
        },
    }

@router.get("/api/baseline")
def get_baseline(
    request: Request,
    _principal: AuthPrincipal = Depends(require_role("viewer")),
):
    enforce_rate_limit(request, key_prefix="baseline")
    return compute_baseline_comparison()
