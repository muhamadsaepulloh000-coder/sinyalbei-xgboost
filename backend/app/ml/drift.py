"""ADWIN concept-drift detection."""

import math
from typing import Dict, List, Optional

import numpy as np


class ADWINDetector:
    """Authentic simplified ADWIN (Bifet & Gavalda, 2007) change detector.
    Monitors variable-length window of scalar residuals; drops oldest prefix when
    two subwindows exhibit a statistically significant mean shift under Hoeffding bound.
    """

    def __init__(self, delta: float = 0.01, max_window: int = 180, min_subwindow: int = 15):
        self.delta = delta
        self.max_window = max_window
        self.min_sub = min_subwindow
        self.window: List[float] = []
        self.drift_count = 0

    def update(self, value: float) -> Optional[Dict]:
        self.window.append(float(value))
        if len(self.window) > self.max_window:
            self.window.pop(0)
        n = len(self.window)
        if n < 2 * self.min_sub:
            return None

        arr = np.asarray(self.window, dtype=float)
        var = float(np.var(arr)) + 1e-6
        total_sum = float(np.sum(arr))
        cum_sum = 0.0

        # Evaluate split points with stride for efficiency on daily series
        stride = 1 if n <= 60 else 2
        m_inv_log = math.log(4.0 * n / max(self.delta, 1e-9))

        for i in range(self.min_sub, n - self.min_sub + 1, stride):
            if stride > 1:
                cum_sum = float(np.sum(arr[:i]))
            else:
                cum_sum += arr[i - 1]
            n0 = i
            n1 = n - i
            mean0 = cum_sum / n0
            mean1 = (total_sum - cum_sum) / n1
            m = 1.0 / (1.0 / n0 + 1.0 / n1)
            eps = math.sqrt((2.0 / m) * var * m_inv_log) + (2.0 / (3.0 * m)) * m_inv_log
            if abs(mean0 - mean1) >= eps:
                self.drift_count += 1
                self.window = self.window[i:]
                return {
                    "old_mean": round(mean0, 3),
                    "new_mean": round(mean1, 3),
                    "window_len": n,
                }
        return None
