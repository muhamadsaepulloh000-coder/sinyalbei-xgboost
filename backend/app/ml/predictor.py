import joblib
from pathlib import Path
from typing import Dict, Iterable


def predict_from_artifact(artifact_path: str, features: Iterable[Iterable[float]]) -> Dict:
    model = joblib.load(Path(artifact_path))
    rows = [list(row) for row in features]
    if not rows:
        raise ValueError("Fitur inferensi tidak boleh kosong.")
    predictions = model.predict(rows)
    return {"predictions": [float(value) for value in predictions]}
