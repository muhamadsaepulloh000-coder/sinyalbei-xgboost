"""Pytest isolation: every test run uses a temporary SQLite database.

Nothing in the test suite may read or mutate the production database at
backend/data/sinyalbei.db.
"""

import pathlib
import tempfile

import pytest

from app.data import repository as repository_module


@pytest.fixture(scope="session", autouse=True)
def isolated_test_database():
    tmpdir = tempfile.TemporaryDirectory(prefix="sinyalbei-tests-")
    test_db_path = pathlib.Path(tmpdir.name) / "test_sinyalbei.db"
    original_path = repository_module.DB_PATH
    repository_module.DB_PATH = test_db_path
    repository_module.init_db()
    yield test_db_path
    repository_module.DB_PATH = original_path
    tmpdir.cleanup()
