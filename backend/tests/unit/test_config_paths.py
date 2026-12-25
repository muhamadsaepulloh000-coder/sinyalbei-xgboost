from pathlib import Path

from app.core.config import DB_PATH, FRONTEND_DIST, MODEL_DIR


ROOT_DIR = Path(__file__).resolve().parents[3]


def test_config_keeps_database_model_and_frontend_paths_at_repository_defaults():
    assert DB_PATH == ROOT_DIR / "backend" / "data" / "sinyalbei.db"
    assert MODEL_DIR == ROOT_DIR / "backend" / "models"
    assert FRONTEND_DIST == ROOT_DIR / "frontend" / "dist"
