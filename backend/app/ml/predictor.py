"""Controlled reproducible inference from SHA-256 verified joblib model artifacts.

Includes:
- Single and batch prediction from verified artifacts
- TreeSHAP feature attribution for explainability
- Conformal Prediction interval support (when q_hat is provided)
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd

from .features import FEATURE_COLUMNS
from .registry import ModelRegistry
from .shap_explainer import explain_prediction


def predict_from_artifact(
    artifact_path: str,
    features: Iterable[Iterable[float]],
    *,
    feature_names: Optional[List[str]] = None,
) -> Dict:
    """Run inference from a verified model artifact.

    Args:
        artifact_path: Path to the joblib model artifact.
        features: Iterable of feature rows.
        feature_names: Optional list of feature column names. Required if model
            expects named columns; inferred from artifact metadata if available.

    Returns:
        Dict with predictions, artifact_path, feature_count.
    """
    path = Path(artifact_path)
    if not path.exists():
        raise ValueError("File artefak model tidak ditemukan.")
    model = joblib.load(path)
    rows = [list(row) for row in features]
    if not rows:
        raise ValueError("Fitur inferensi tidak boleh kosong.")
    if feature_names:
        expected = len(feature_names)
        if any(len(r) != expected for r in rows):
            raise ValueError(f"Jumlah fitur tidak sesuai. Diharapkan {expected} kolom: {feature_names}")
        x_in = pd.DataFrame(rows, columns=feature_names)
    else:
        x_in = rows
    predictions = model.predict(x_in)
    return {
        "predictions": [float(value) for value in predictions],
        "artifact_path": str(path),
        "feature_count": len(rows[0]),
    }


def predict_with_explanation(
    artifact_path: str,
    features: Iterable[Iterable[float]],
    *,
    feature_names: Optional[List[str]] = None,
    q_hat: Optional[float] = None,
    alpha: Optional[float] = None,
    top_k: int = 7,
) -> Dict:
    """Run inference with TreeSHAP explanation and optional Conformal Prediction interval.

    Args:
        artifact_path: Path to the joblib model artifact.
        features: Single feature row (1D) or batch (2D). Currently supports single row
            for explanation; batch returns predictions only.
        feature_names: Feature column names. Defaults to FEATURE_COLUMNS.
        q_hat: Conformal Prediction quantile (absolute error bound). If provided with
            alpha, computes CP interval around prediction.
        alpha: Significance level (e.g., 0.10 for 90% interval). Used only for reporting.
        top_k: Number of top SHAP features to return.

    Returns:
        Dict with prediction, shap_items, cp_interval (if q_hat provided), and metadata.
    """
    cols = feature_names or list(FEATURE_COLUMNS)
    rows = [list(row) for row in features]
    if not rows:
        raise ValueError("Fitur inferensi tidak boleh kosong.")
    if len(rows) != 1:
        # Batch mode: predictions only, no explanation
        preds = predict_from_artifact(artifact_path, rows, feature_names=cols)
        return {
            "predictions": preds["predictions"],
            "artifact_path": preds["artifact_path"],
            "feature_count": preds["feature_count"],
            "explanation_available": False,
        }

    path = Path(artifact_path)
    if not path.exists():
        raise ValueError("File artefak model tidak ditemukan.")
    model = joblib.load(path)

    expected = len(cols)
    if len(rows[0]) != expected:
        raise ValueError(f"Jumlah fitur tidak sesuai. Diharapkan {expected} kolom: {cols}")

    x_in = pd.DataFrame(rows, columns=cols)
    prediction = float(model.predict(x_in)[0])

    # TreeSHAP explanation
    x_arr = np.asarray(rows, dtype=float)
    shap_result = explain_prediction(
        model, x_arr, prediction=prediction, top_k=top_k, feature_names=cols
    )

    result: Dict = {
        "prediction": prediction,
        "prediction_pct": round(prediction, 2),
        "artifact_path": str(path),
        "feature_count": len(rows[0]),
        "explanation_available": True,
        "shap_items": shap_result["shap_items"],
        "shap_sum": shap_result["shap_sum"],
        "base_value": shap_result["base_value"],
    }

    # Conformal Prediction interval
    if q_hat is not None:
        cp_lower = prediction - q_hat
        cp_upper = prediction + q_hat
        result["cp_interval"] = {
            "lower_pct": round(cp_lower, 2),
            "upper_pct": round(cp_upper, 2),
            "width_pct": round(cp_upper - cp_lower, 2),
            "q_hat_pct": round(float(q_hat), 2),
            "alpha": alpha,
            "coverage_target_pct": round((1.0 - (alpha or 0.10)) * 100.0, 1),
        }

    return result


def load_model_and_registry_record(
    ticker: str,
    run_id: str,
    horizon: int,
    artifact_root,
) -> Tuple[object, Dict]:
    """Load a model artifact and its metadata from the registry.

    Verifies SHA-256 checksum before returning. Returns (model_object, metadata_dict).
    """
    registry = ModelRegistry(artifact_root)
    record = registry.load(ticker, run_id, horizon)
    model = joblib.load(record["artifact_path"])
    metadata = record.get("metadata", {})
    if isinstance(metadata, str):
        import json
        metadata = json.loads(metadata)
    return model, metadata
