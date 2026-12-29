"""Ordered, idempotent SQLite schema migrations."""

import sqlite3

from . import (
    v001_initial_schema,
    v002_manual_portfolio,
    v003_reliability_observability,
    v004_bab3_alignment,
)

_MIGRATIONS = (
    v001_initial_schema.apply,
    v002_manual_portfolio.apply,
    v003_reliability_observability.apply,
    v004_bab3_alignment.apply,
)


def run_migrations(connection: sqlite3.Connection) -> None:
    for apply_migration in _MIGRATIONS:
        apply_migration(connection)
