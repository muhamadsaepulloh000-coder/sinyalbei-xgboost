"""TreeSHAP explanation for live model inference.

Computes per-feature SHAP contribution values from a trained XGBoost booster
using `pred_contribs=True`. Returns ranked feature contributions with sign,
magnitude, and human-readable labels.

Zero look-ahead: only uses the feature row at inference time — no future data.
"""

from __future__ import annotations

from typing import List, Optional

import numpy as np
import xgboost as xgb

from ..ml.features import FEATURE_COLUMNS, FEATURE_LABELS


def compute_treeshap(
    model: xgb.XGBRegressor,
    x_row: np.ndarray,
    top_k: int = 7,
    feature_names: Optional[List[str]] = None,
) -> List[dict]:
    """Compute TreeSHAP values for a single row.

    Args:
        model: Trained XGBRegressor.
        x_row: 1D or 2D numpy array of feature values (1 row, N features).
        top_k: Number of top contributions to return (by absolute SHAP value).
        feature_names: Optional list of feature column names. Defaults to FEATURE_COLUMNS.

    Returns:
        List of dicts with keys: feature, code, value, shap. Sorted by |shap| desc.
    """
    cols = feature_names or list(FEATURE_COLUMNS)
    x_arr = np.asarray(x_row, dtype=float)
    if x_arr.ndim == 1:
        x_arr = x_arr.reshape(1, -1)

    booster = model.get_booster()
    dmat = xgb.DMatrix(x_arr, feature_names=cols)
    contribs = booster.predict(dmat, pred_contribs=True)[0][:-1]  # exclude bias term

    items = []
    for idx, col in enumerate(cols):
        raw_val = float(x_arr[0][idx])
        shap_val = float(contribs[idx])
        items.append(
            {
                "feature": FEATURE_LABELS.get(col, col),
                "code": col,
                "value": round(raw_val, 4),
                "shap": round(shap_val, 4),
            }
        )
    items.sort(key=lambda d: abs(d["shap"]), reverse=True)
    return items[:top_k]


def explain_prediction(
    model: xgb.XGBRegressor,
    x_row: np.ndarray,
    prediction: float,
    base_value: Optional[float] = None,
    top_k: int = 7,
    feature_names: Optional[List[str]] = None,
) -> dict:
    """Build a complete explanation payload for a single prediction.

    Args:
        model: Trained XGBRegressor.
        x_row: Feature row (1D or 2D).
        prediction: Model prediction value.
        base_value: Expected model output (bias / mean of training targets). If None,
            uses 0.0 (XGBoost reg:squarederror base margin is 0).
        top_k: Number of top features to include.
        feature_names: Feature column names used to train the model.

    Returns:
        Dict with prediction, base_value, shap_items, shap_sum, and feature_count.
    """
    shap_items = compute_treeshap(model, x_row, top_k=top_k, feature_names=feature_names)
    shap_sum = round(sum(item["shap"] for item in shap_items), 4)
    return {
        "prediction": round(float(prediction), 4),
        "base_value": round(float(base_value or 0.0), 4),
        "shap_sum": shap_sum,
        "shap_items": shap_items,
        "feature_count": len(shap_items),
    }
