"""Reproducible Model Registry storing joblib artifacts, metadata, and SHA-256 checksums."""

import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

import joblib

from ..data.repository import get_conn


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

    def _persist_record(self, ticker: str, run_id: str, destination: Path, metadata: Dict) -> Dict:
        artifact_hash = _sha256(destination)
        meta_path = destination.parent / "metadata.json"
        meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")

        record = {
            "ticker": ticker,
            "run_id": run_id,
            "horizon": int(metadata["horizon"]),
            "artifact_path": str(destination),
            "artifact_sha256": artifact_hash,
            "metadata_json": json.dumps(metadata, ensure_ascii=False),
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

    def save(self, ticker: str, run_id: str, artifact: Path, metadata: Dict) -> Dict:
        source = Path(artifact)
        destination = self.artifact_root / ticker / run_id / source.name
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, destination)
        return self._persist_record(ticker, run_id, destination, metadata)

    def save_model_object(self, ticker: str, run_id: str, model_obj, metadata: Dict) -> Dict:
        destination = self.artifact_root / "registry" / ticker / run_id / "model.joblib"
        destination.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(model_obj, destination)
        return self._persist_record(ticker, run_id, destination, metadata)

    def load(self, ticker: str, run_id: str, horizon: int) -> Dict:
        with get_conn() as conn:
            # Prefer exact ticker+run_id match; fallback to run_id check for explicit mismatch error in tests
            row = conn.execute(
                "SELECT * FROM model_artifacts WHERE ticker=? AND run_id=?",
                (ticker, run_id),
            ).fetchone()
            if not row:
                any_row = conn.execute(
                    "SELECT * FROM model_artifacts WHERE run_id=? LIMIT 1",
                    (run_id,),
                ).fetchone()
                if any_row:
                    raise ValueError("Metadata ticker tidak cocok.")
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

    def list_artifacts(self, ticker: Optional[str] = None, limit: int = 50) -> List[Dict]:
        with get_conn() as conn:
            if ticker:
                rows = conn.execute(
                    "SELECT ticker, run_id, horizon, artifact_path, artifact_sha256, metadata_json, created_at FROM model_artifacts WHERE ticker=? ORDER BY created_at DESC LIMIT ?",
                    (ticker.upper(), limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT ticker, run_id, horizon, artifact_path, artifact_sha256, metadata_json, created_at FROM model_artifacts ORDER BY created_at DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["metadata"] = json.loads(d.pop("metadata_json"))
            out.append(d)
        return out
