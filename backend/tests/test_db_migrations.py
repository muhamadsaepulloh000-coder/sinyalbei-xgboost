import sqlite3
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db import backup_db, init_db


def test_backup_db_creates_valid_sqlite_copy(tmp_path):
    source = tmp_path / "source.db"
    connection = sqlite3.connect(source)
    connection.execute("CREATE TABLE example (id INTEGER PRIMARY KEY)")
    connection.commit()
    connection.close()

    destination = backup_db(source, tmp_path)

    assert destination.exists()
    with sqlite3.connect(destination) as copied:
        assert copied.execute("SELECT name FROM sqlite_master WHERE name='example'").fetchone()[0] == "example"


def test_init_db_records_portfolio_migration_and_table(monkeypatch, tmp_path):
    import app.db as db

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "portfolio.db")
    init_db()
    from app.db import get_conn

    with get_conn() as conn:
        row = conn.execute("SELECT MAX(version) AS version FROM schema_migrations").fetchone()
        table = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='portfolio_entries'"
        ).fetchone()

    assert row["version"] == 2
    assert table is not None
