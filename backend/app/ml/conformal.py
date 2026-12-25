"""Conformal prediction calibration helpers."""

import math

import numpy as np


def _conformal_quantile(abs_residuals: np.ndarray, alpha: float) -> float:
    n = len(abs_residuals)
    if n == 0:
        return 4.5
    sorted_r = np.sort(abs_residuals)
    # Finite-sample conformal quantile: ceil((n + 1) * (1 - alpha)) / n
    k = int(math.ceil((n + 1) * (1.0 - alpha)))
    k = min(max(1, k), n)
    return float(sorted_r[k - 1])
