"""Health check, database URI normalization, and live connectivity tests."""

import os
from unittest.mock import patch

import pytest
from sqlalchemy.exc import OperationalError

from backend.database import build_database_uri, build_engine_options, load_project_env
from tests.conftest import register_and_get_headers


def test_health_check(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}


def test_database_health_check_connected(client):
    response = client.get("/health/db")
    assert response.status_code == 200
    body = response.get_json()
    assert body["status"] == "ok"
    assert body["database"] == "connected"
    assert body["dialect"] == "sqlite"


def test_database_health_check_handles_failure(client):
    with patch(
        "backend.app.check_database_connection",
        return_value=(False, "postgresql", "OperationalError"),
    ):
        response = client.get("/health/db")
    assert response.status_code == 503
    body = response.get_json()
    assert body["database"] == "disconnected"
    assert body["error"] == "OperationalError"


def test_build_database_uri_adds_ssl_for_supabase_pooler():
    raw = "postgres://postgres.proj:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
    uri = build_database_uri(raw_url=raw)
    assert uri.startswith("postgresql://")
    assert "sslmode=require" in uri


def test_build_database_uri_preserves_existing_sslmode_and_local_postgres():
    explicit = (
        "postgresql://postgres.proj:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres"
        "?sslmode=verify-full"
    )
    assert "sslmode=verify-full" in build_database_uri(raw_url=explicit)

    local_uri = "postgresql://postgres:pw@localhost:5432/plant_system"
    assert build_database_uri(raw_url=local_uri) == local_uri


def test_build_engine_options_for_postgres_vs_sqlite():
    pg_opts = build_engine_options("postgresql://user:pw@host:5432/db")
    assert pg_opts["pool_pre_ping"] is True
    assert pg_opts["pool_recycle"] == 300
    assert pg_opts["pool_size"] == 5

    sqlite_opts = build_engine_options("sqlite:///local.db")
    assert sqlite_opts == {"pool_pre_ping": True}


def test_build_database_uri_encodes_at_in_password_and_rejects_invalid():
    raw = "postgresql://postgres.proj:my@pass@aws-1-eu-west-1.pooler.supabase.com:5432/postgres"
    uri = build_database_uri(raw_url=raw)
    assert "my%40pass@" in uri
    assert "sslmode=require" in uri

    with pytest.raises(ValueError):
        build_database_uri(raw_url="mysql://user:pw@localhost:3306/db")

    with pytest.raises(ValueError):
        build_database_uri(raw_url="postgresql:///missing_host")


def test_build_database_uri_requires_url_in_production(monkeypatch):
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("DATABASE_URL", "")
    with pytest.raises(RuntimeError, match="DATABASE_URL is required"):
        build_database_uri(raw_url="")


def test_load_project_env_reads_root_env_for_empty_vars(tmp_path, monkeypatch):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "DATABASE_URL=postgresql://u:p@db.example.com:5432/app\n"
        "SUPABASE_URL=https://proj.supabase.co\n",
        encoding="utf-8",
    )
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.delenv("SUPABASE_URL", raising=False)

    assert load_project_env(root_dir=str(tmp_path)) is True
    assert os.environ["DATABASE_URL"] == "postgresql://u:p@db.example.com:5432/app"
    assert os.environ["SUPABASE_URL"] == "https://proj.supabase.co"


def test_operational_error_returns_clean_503(client):
    headers, _ = register_and_get_headers(client, "DbErr", "dberr@example.com")
    with patch("backend.app.ScannedPlant.query") as mock_query:
        mock_query.filter_by.return_value.all.side_effect = OperationalError(
            "SELECT 1", {}, Exception("connection refused")
        )
        response = client.get("/plants", headers=headers)
    assert response.status_code == 503
    assert "Database connection unavailable" in response.get_json()["error"]


@pytest.mark.skipif(
    os.environ.get("RUN_LIVE_SUPABASE_TESTS") != "1" or not os.environ.get("DATABASE_URL"),
    reason="Requires live Supabase DATABASE_URL and RUN_LIVE_SUPABASE_TESTS=1",
)
def test_live_supabase_database_connection():
    from sqlalchemy import create_engine, text

    uri = build_database_uri()
    engine = create_engine(uri, **build_engine_options(uri))
    with engine.connect() as conn:
        result = conn.execute(text("SELECT 1")).scalar()
        assert result == 1
