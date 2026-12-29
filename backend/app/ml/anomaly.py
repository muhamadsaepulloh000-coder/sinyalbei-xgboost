"""Market-volume anomaly classification helpers aligned with Proposal Bab 3.3.9 (Tabel 3.10).

Key rules from Bab 3:
- One-directional anomaly: only volume SPIKES (Z > 0) count as anomalies; low volume is NOT flagged.
- Isolation Forest direction check (p. 22 & p. 54): sklearn decision_function gives LOWER values
  for anomalies. We invert (`-decision_function`) and map smoothly into (0, 1) so HIGHER = MORE anomalous.
"""

import math
from typing import Tuple

import numpy as np


def iforest_anomaly_scores(decision_values: np.ndarray) -> np.ndarray:
    """Converts sklearn IsolationForest.decision_function outputs to (0, 1) anomaly scores.

    Higher output ALWAYS means more anomalous (negative decision_function -> score > 0.5).
    """
    arr = np.asarray(decision_values, dtype=float)
    inverted = -arr
    return 1.0 / (1.0 + np.exp(-3.5 * np.clip(inverted, -10.0, 10.0)))


def _classify_anomaly(
    z_score: float,
    if_score: float,
    ret_1d: float,
    z_warn: float,
    z_block: float,
    if_warn: float,
    if_block: float,
) -> Tuple[str, str, str]:
    # Bab 3.3.9 Tabel 3.10: one-directional spike check (Z > 0)
    is_block = z_score >= z_block or (z_score > 0.0 and if_score >= if_block)
    is_warn = z_score >= z_warn or (z_score > 0.0 and if_score >= if_warn)

    if is_block:
        if ret_1d >= 2.0:
            return (
                "diblokir",
                "Lonjakan markup",
                f"Volume {z_score:+.2f}σ disertai kenaikan harga {ret_1d:+.2f}%; rawan koreksi cepat.",
            )
        if ret_1d <= -2.0:
            return (
                "diblokir",
                "Distribusi panik",
                f"Volume {z_score:+.2f}σ disertai tekanan jual {ret_1d:+.2f}%; sinyal beli ditahan.",
            )
        return (
            "diblokir",
            "Divergensi harga-volume",
            f"Volume tidak wajar (Z {z_score:+.2f}σ, IF {if_score:.2f}) saat harga bergerak {ret_1d:+.2f}%.",
        )
    if is_warn:
        return (
            "waspada",
            "Volume meningkat",
            f"Aktivitas volume di atas normal (Z {z_score:+.2f}σ, IF {if_score:.2f}); posisi dipangkas 50%.",
        )
    return "lolos", "Normal", "Aktivitas volume berada dalam rentang historis wajar."


def scalar_if_score(decision_value: float) -> float:
    return float(1.0 / (1.0 + math.exp(-3.5 * max(-10.0, min(10.0, -decision_value)))))
