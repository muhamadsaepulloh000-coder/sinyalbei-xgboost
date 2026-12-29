"""Moving Block Bootstrap significance testing with Holm-Bonferroni correction (Bab 3.4.1).

Default parameters matching proposal:
- Block length: 20 trading days (exceeds longest holding horizon H=5)
- Replicates: 2,000 resamples
- Confidence interval: 95% (percentiles 2.5 and 97.5)
- Two-sided p-value: 2 * min(P(mean <= 0), P(mean >= 0)), capped at 1.0
- Multiple-testing adjustment: Holm-Bonferroni across 5 paired comparisons
"""

from __future__ import annotations

from typing import Dict, List, Sequence, Tuple

import numpy as np


def holm_bonferroni(p_values: Sequence[float]) -> List[float]:
    m = len(p_values)
    if m == 0:
        return []
    indexed = sorted(enumerate(p_values), key=lambda pair: pair[1])
    adjusted = [0.0] * m
    running_max = 0.0
    for rank, (orig_idx, p) in enumerate(indexed):
        factor = m - rank
        val = min(1.0, max(running_max, float(p) * factor))
        adjusted[orig_idx] = val
        running_max = val
    return [round(v, 6) for v in adjusted]


def moving_block_bootstrap_diff(
    returns_a: Sequence[float],
    returns_b: Sequence[float],
    *,
    block_size: int = 20,
    n_reps: int = 2000,
    seed: int = 42,
) -> Dict:
    """Tests H0: mean(r_A - r_B) == 0 via moving block bootstrap on daily equity return series."""
    a = np.asarray(returns_a, dtype=float)
    b = np.asarray(returns_b, dtype=float)
    n = min(len(a), len(b))
    if n < 5:
        return {
            "mean_diff_pct": 0.0,
            "ci_low_pct": 0.0,
            "ci_high_pct": 0.0,
            "p_value": 1.0,
            "n_days": n,
            "n_reps": 0,
        }
    diff = a[:n] - b[:n]
    obs_mean = float(np.mean(diff))
    centered = diff - obs_mean

    eff_block = max(1, min(block_size, n))
    n_blocks_available = n - eff_block + 1
    blocks_needed = int(np.ceil(n / eff_block))

    rng = np.random.default_rng(seed)
    boot_means = np.empty(n_reps, dtype=float)
    # Build contiguous block matrix once for fast vectorized resampling
    block_matrix = np.array([centered[i : i + eff_block] for i in range(n_blocks_available)])
    for r in range(n_reps):
        picks = rng.integers(0, n_blocks_available, size=blocks_needed)
        sample = block_matrix[picks].ravel()[:n]
        boot_means[r] = float(np.mean(sample))

    ci_low = float(obs_mean + np.percentile(boot_means, 2.5))
    ci_high = float(obs_mean + np.percentile(boot_means, 97.5))
    p_le = float(np.mean(boot_means <= obs_mean))
    p_ge = float(np.mean(boot_means >= obs_mean))
    p_val = min(1.0, 2.0 * min(p_le, p_ge))

    return {
        "mean_diff_pct": round(obs_mean * 100.0, 4),
        "ci_low_pct": round(ci_low * 100.0, 4),
        "ci_high_pct": round(ci_high * 100.0, 4),
        "p_value": round(p_val, 6),
        "n_days": n,
        "n_reps": n_reps,
    }


def evaluate_ablation_bootstrap(
    equity_curves: Dict[str, Sequence[float]],
    pairs: Sequence[Tuple[str, str, str, bool]] = (
        ("V2 vs V4 (Primer)", "v4_xgb_cp_vol", "v2_xgb_cp", True),
        ("V1 vs V2", "v2_xgb_cp", "v1_xgb_only", False),
        ("V1 vs V3", "v3_xgb_vol", "v1_xgb_only", False),
        ("V3 vs V4", "v4_xgb_cp_vol", "v3_xgb_vol", False),
        ("V4 vs V5", "v5_full_sys", "v4_xgb_cp_vol", False),
    ),
    *,
    block_size: int = 20,
    n_reps: int = 2000,
) -> List[Dict]:
    """Runs all 5 paired moving-block-bootstrap tests and applies Holm-Bonferroni correction."""
    def _to_rets(eq: Sequence[float]) -> np.ndarray:
        arr = np.asarray(eq, dtype=float)
        if len(arr) < 2:
            return np.zeros(0, dtype=float)
        prev = np.where(arr[:-1] > 0, arr[:-1], 1.0)
        return (arr[1:] - arr[:-1]) / prev

    results: List[Dict] = []
    raw_ps: List[float] = []
    for label, key_a, key_b, is_primary in pairs:
        ra = _to_rets(equity_curves.get(key_a, []))
        rb = _to_rets(equity_curves.get(key_b, []))
        res = moving_block_bootstrap_diff(ra, rb, block_size=block_size, n_reps=n_reps)
        results.append({"comparison": label, "is_primary": is_primary, **res})
        raw_ps.append(res["p_value"])

    holm = holm_bonferroni(raw_ps)
    for item, hp in zip(results, holm):
        item["p_value_holm"] = hp
        item["significant_95"] = bool(hp < 0.05)
    return results
