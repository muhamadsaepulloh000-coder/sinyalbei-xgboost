from typing import Dict, Iterable, List

import numpy as np


def max_drawdown(equity_curve: Iterable[float]) -> float:
    peak = None
    maximum = 0.0
    for value in equity_curve:
        if peak is None or value > peak:
            peak = value
        if peak:
            maximum = max(maximum, (peak - value) / peak)
    return maximum


def turnover_pct(trade_notional: float, portfolio_notional: float) -> float:
    if portfolio_notional <= 0:
        return 0.0
    return trade_notional / portfolio_notional * 100.0


def _classification_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> Dict:
    if len(y_true) == 0:
        return {"dir_acc": 0.0, "precision": 0.0, "recall": 0.0, "f1": 0.0}
    yt = (y_true > 0).astype(int)
    yp = (y_pred > 0).astype(int)
    acc = float(np.mean(yt == yp)) * 100.0
    tp = int(np.sum((yt == 1) & (yp == 1)))
    fp = int(np.sum((yt == 0) & (yp == 1)))
    fn = int(np.sum((yt == 1) & (yp == 0)))
    prec = (tp / (tp + fp) * 100.0) if (tp + fp) > 0 else 0.0
    rec = (tp / (tp + fn) * 100.0) if (tp + fn) > 0 else 0.0
    f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
    return {
        "dir_acc": round(acc, 2),
        "precision": round(prec, 2),
        "recall": round(rec, 2),
        "f1": round(f1, 2),
    }
