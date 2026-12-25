"""Controlled reproducible inference from SHA-256 verified joblib model artifacts."""

from pathlib import Path
from typing import Dict, Iterable, List, Optional

import joblib
import pandas as pd


def predict_from_artifact(
    artifact_path: str,
    features: Iterable[Iterable[float]],
    *,
    feature_names: Optional[List[str]] = None,
) -> Dict:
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
