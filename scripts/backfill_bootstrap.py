"""Backfill bootstrap_comparisons deterministically from stored backtest_series.

Runs recorded before migration v004 have no bootstrap rows. The moving-block
bootstrap is deterministic (seed=42, block=20, reps=2000), so the comparable
pairs can be recomputed from stored equity curves without retraining.

The V5 (full_sys) column is NULL for all pre-v004 runs, so the V4 vs V5 pair is
intentionally omitted rather than fabricating a zero-difference result.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.backtest.bootstrap import evaluate_ablation_bootstrap  # noqa: E402
from app.data.repository import get_conn, init_db  # noqa: E402

PAIRS = (
    ("V2 vs V4 (Primer)", "xgb_cp_vol", "xgb_cp", True),
    ("V1 vs V2", "xgb_cp", "xgb_only", False),
    ("V1 vs V3", "xgb_vol", "xgb_only", False),
    ("V3 vs V4", "xgb_cp_vol", "xgb_vol", False),
)


def backfill() -> dict:
    init_db()
    summary = {"runs": 0, "rows": 0, "skipped_existing": 0}
    with get_conn() as conn:
        run_ids = [
            r["run_id"]
            for r in conn.execute(
                "SELECT DISTINCT run_id FROM backtest_series ORDER BY run_id"
            ).fetchall()
        ]
    for run_id in run_ids:
        with get_conn() as conn:
            existing = conn.execute(
                "SELECT COUNT(*) FROM bootstrap_comparisons WHERE run_id=?", (run_id,)
            ).fetchone()[0]
            if existing:
                summary["skipped_existing"] += 1
                continue
            rows = conn.execute(
                "SELECT trade_date, xgb_only, xgb_cp, xgb_vol, xgb_cp_vol, full_sys "
                "FROM backtest_series WHERE run_id=? ORDER BY trade_date",
                (run_id,),
            ).fetchall()
        curves = {
            key: [float(r[key]) for r in rows if r[key] is not None]
            for key in ("xgb_only", "xgb_cp", "xgb_vol", "xgb_cp_vol")
        }
        results = evaluate_ablation_bootstrap(curves, pairs=PAIRS, block_size=20, n_reps=2000)
        insert_rows = [
            (
                run_id,
                b["comparison"],
                1 if b["is_primary"] else 0,
                b["mean_diff_pct"],
                b["ci_low_pct"],
                b["ci_high_pct"],
                b["p_value"],
                b["p_value_holm"],
                1 if b["significant_95"] else 0,
                b["n_days"],
                b["n_reps"],
            )
            for b in results
        ]
        with get_conn() as conn:
            conn.executemany(
                """
                INSERT INTO bootstrap_comparisons
                    (run_id, comparison, is_primary, mean_diff_pct, ci_low_pct, ci_high_pct,
                     p_value, p_value_holm, significant_95, n_days, n_reps)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """,
                insert_rows,
            )
        summary["runs"] += 1
        summary["rows"] += len(insert_rows)
    return summary


if __name__ == "__main__":
    print(backfill())
