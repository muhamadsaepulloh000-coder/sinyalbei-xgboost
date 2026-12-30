import sqlite3
from app.data.repository import backup_db, init_db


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
    import app.data.repository as db

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "portfolio.db")
    init_db()
    from app.data.repository import get_conn

    with get_conn() as conn:
        row = conn.execute("SELECT MAX(version) AS version FROM schema_migrations").fetchone()
        table = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='portfolio_entries'"
        ).fetchone()
        bs_table = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='bootstrap_comparisons'"
        ).fetchone()
        sig_cols = {r["name"] for r in conn.execute("PRAGMA table_info(signals)").fetchall()}
        ser_cols = {r["name"] for r in conn.execute("PRAGMA table_info(backtest_series)").fetchall()}
        abl_cols = {r["name"] for r in conn.execute("PRAGMA table_info(ablation_metrics)").fetchall()}
        event_cols = {r["name"] for r in conn.execute("PRAGMA table_info(market_events)").fetchall()}

    assert row["version"] == 6
    assert table is not None
    assert bs_table is not None
    assert "drift_recent" in sig_cols
    assert "full_sys" in ser_cols
    assert "profit_factor" in abl_cols
    assert "capacity_rejected" in abl_cols
    assert "description" in event_cols
