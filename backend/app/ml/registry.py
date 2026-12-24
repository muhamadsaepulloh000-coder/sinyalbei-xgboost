import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict

from ..db import get_conn


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


class ModelRegistry:
    def __init__(self, artifact_root: Path):
        self.artifact_root = Path(artifact_root)
        self.artifact_root.mkdir(parents=True, exist_ok=True)

    def save(self, ticker: str, run_id: str, artifact: Path, metadata: Dict) -> Dict:
        source = Path(artifact)
        destination = self.artifact_root / ticker / run_id / source.name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
        artifact_hash = _sha256(destination)
        record = {
            "ticker": ticker,
            "run_id": run_id,
            "horizon": int(metadata["horizon"]),
            "artifact_path": str(destination),
            "artifact_sha256": artifact_hash,
            "metadata_json": json.dumps(metadata),
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO model_artifacts
                (ticker, run_id, horizon, artifact_path, artifact_sha256, metadata_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(ticker, run_id) DO UPDATE SET
                    horizon=excluded.horizon,
                    artifact_path=excluded.artifact_path,
                    artifact_sha256=excluded.artifact_sha256,
                    metadata_json=excluded.metadata_json,
                    created_at=excluded.created_at
                """,
                (
                    record["ticker"],
                    record["run_id"],
                    record["horizon"],
                    record["artifact_path"],
                    record["artifact_sha256"],
                    record["metadata_json"],
                    record["created_at"],
                ),
            )
        return record

    def load(self, ticker: str, run_id: str, horizon: int) -> Dict:
        with get_conn() as conn:
            row = conn.execute(
                "SELECT * FROM model_artifacts WHERE run_id=?",
                (run_id,),
            ).fetchone()
        if not row:
            raise ValueError("Artefak model tidak ditemukan.")
        record = dict(row)
        if record["ticker"] != ticker:
            raise ValueError("Metadata ticker tidak cocok.")
        if int(record["horizon"]) != int(horizon):
            raise ValueError("Metadata horizon tidak cocok.")
        artifact = Path(record["artifact_path"])
        if not artifact.exists():
            raise ValueError("File artefak model tidak ditemukan.")
        if _sha256(artifact) != record["artifact_sha256"]:
            raise ValueError("Checksum artefak model tidak cocok.")
        record["metadata"] = json.loads(record["metadata_json"])
        return record
