"""Baseline models for ML performance comparison.

Provides simple, interpretable baselines:
- NaiveZero: always predicts 0 (no movement)
- NaiveLastReturn: predicts last observed 1-day return
- MeanReturn: predicts historical mean return over training window

These are used to verify that XGBoost adds genuine predictive value beyond
trivial heuristics. All baselines are strictly causal (no look-ahead).
"""

from __future__ import annotations


import math
import numpy as np


class NaiveZeroBaseline:
    """Always predicts 0% return. Represents 'no edge' null hypothesis."""

    def fit(self, X: np.ndarray, y: np.ndarray) -> "NaiveZeroBaseline":
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        return np.zeros(len(X), dtype=float)


class NaiveLastReturnBaseline:
    """Predicts the most recent 1-day return (naive momentum / random walk)."""

    def __init__(self) -> None:
        self._last_return: float = 0.0

    def fit(self, X: np.ndarray, y: np.ndarray) -> "NaiveLastReturnBaseline":
        if len(y) > 0:
            self._last_return = float(y[-1])
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        return np.full(len(X), self._last_return, dtype=float)


class MeanReturnBaseline:
    """Predicts the historical mean return over the training window."""

    def __init__(self) -> None:
        self._mean_return: float = 0.0

    def fit(self, X: np.ndarray, y: np.ndarray) -> "MeanReturnBaseline":
        if len(y) > 0:
            self._mean_return = float(np.mean(y))
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        return np.full(len(X), self._mean_return, dtype=float)


def evaluate_baseline(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    prefix: str = "baseline",
) -> dict:
    """Compute classification and regression metrics for baseline comparison.

    Args:
        y_true: Actual returns.
        y_pred: Predicted returns.
        prefix: Key prefix for returned metric names.

    Returns:
        Dict with mae, rmse, dir_acc, precision, recall, f1.
    """
    yt = np.asarray(y_true, dtype=float)
    yp = np.asarray(y_pred, dtype=float)
    if len(yt) != len(yp):
        raise ValueError("y_true and y_pred must contain the same number of samples")
    if not len(yt):
        return {
            f"{prefix}_n": 0,
            f"{prefix}_mae": 0.0,
            f"{prefix}_rmse": 0.0,
            f"{prefix}_dir_acc_pct": 0.0,
            f"{prefix}_precision_pct": 0.0,
            f"{prefix}_recall_pct": 0.0,
            f"{prefix}_f1": 0.0,
        }

    mae = float(np.mean(np.abs(yt - yp)))
    rmse = float(np.sqrt(np.mean((yt - yp) ** 2)))

    yt_sign = (yt > 0).astype(int)
    yp_sign = (yp > 0).astype(int)
    dir_acc = float(np.mean(yt_sign == yp_sign)) * 100.0

    tp = int(np.sum((yt_sign == 1) & (yp_sign == 1)))
    fp = int(np.sum((yt_sign == 0) & (yp_sign == 1)))
    fn = int(np.sum((yt_sign == 1) & (yp_sign == 0)))
    precision = (tp / (tp + fp) * 100.0) if (tp + fp) > 0 else 0.0
    recall = (tp / (tp + fn) * 100.0) if (tp + fn) > 0 else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) > 0 else 0.0

    return {
        f"{prefix}_n": int(len(yt)),
        f"{prefix}_mae": round(mae, 4),
        f"{prefix}_rmse": round(rmse, 4),
        f"{prefix}_dir_acc_pct": round(dir_acc, 2),
        f"{prefix}_precision_pct": round(precision, 2),
        f"{prefix}_recall_pct": round(recall, 2),
        f"{prefix}_f1": round(f1, 2),
    }


def evaluate_promotion_gate(
    candidate: dict,
    incumbent: dict | None,
    *,
    same_oos_dates: bool,
    min_samples: int = 30,
    max_coverage_drop_pp: float = 2.5,
) -> dict:
    """Fail closed unless candidate improves on a comparable incumbent safely."""
    if incumbent is None:
        return {"promote": False, "reason": "missing_comparable_incumbent"}
    if not same_oos_dates:
        return {"promote": False, "reason": "oos_dates_not_comparable"}

    required = (
        "sample_count",
        "oos_mae_pct",
        "coverage_pct",
        "fee_aware_return_pct",
        "fee_aware_max_drawdown_pct",
    )
    if any(key not in result for result in (candidate, incumbent) for key in required):
        return {"promote": False, "reason": "incomplete_evidence"}

    try:
        if int(candidate["sample_count"]) < min_samples:
            return {"promote": False, "reason": "insufficient_oos_samples"}
        if int(candidate["sample_count"]) != int(incumbent["sample_count"]):
            return {"promote": False, "reason": "oos_sample_counts_differ"}
        values = [
            float(result[key])
            for result in (candidate, incumbent)
            for key in required[1:]
        ]
        if not all(math.isfinite(value) for value in values):
            return {"promote": False, "reason": "non_finite_evidence"}
    except (TypeError, ValueError):
        return {"promote": False, "reason": "invalid_evidence"}

    if float(candidate["oos_mae_pct"]) >= float(incumbent["oos_mae_pct"]):
        return {"promote": False, "reason": "primary_oos_metric_not_improved"}
    if (
        float(candidate["coverage_pct"])
        < float(incumbent["coverage_pct"]) - max_coverage_drop_pp
    ):
        return {"promote": False, "reason": "calibration_degraded"}
    if float(candidate["fee_aware_return_pct"]) < float(incumbent["fee_aware_return_pct"]):
        return {"promote": False, "reason": "fee_aware_return_degraded"}
    if (
        float(candidate["fee_aware_max_drawdown_pct"])
        > float(incumbent["fee_aware_max_drawdown_pct"])
    ):
        return {"promote": False, "reason": "fee_aware_drawdown_degraded"}
    return {"promote": True, "reason": "evidence_gate_passed"}


def get_available_baselines() -> dict:
    """Return a registry of available baseline models."""
    return {
        "naive_zero": NaiveZeroBaseline(),
        "naive_last_return": NaiveLastReturnBaseline(),
        "mean_return": MeanReturnBaseline(),
    }
