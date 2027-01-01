"""Shared pytest fixtures and auth helpers for GreenGuard backend tests."""

import os

os.environ["DATABASE_URL"] = ""
os.environ.setdefault("PYTEST_CURRENT_TEST", "pytest")

import pytest

from backend import app as backend_app
from backend.modules import db


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Create a Flask test client backed by an isolated temporary SQLite database."""
    db_path = tmp_path / "test_plant_system.db"
    backend_app.app.config["TESTING"] = True
    backend_app.app.config["SQLALCHEMY_DATABASE_URI"] = f"sqlite:///{db_path}"
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.setattr(backend_app, "ROOT_DIR", str(tmp_path))

    with backend_app.app.app_context():
        db.drop_all()
        db.create_all()
        yield backend_app.app.test_client()
        db.session.remove()
        db.drop_all()


def register_and_get_headers(client, name, email, password="password123", role="user"):
    """Register a user and return ``(auth_headers, user_json)``."""
    resp = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password, "role": role},
    )
    assert resp.status_code == 201
    token = resp.get_json()["token"]
    return {"Authorization": f"Bearer {token}"}, resp.get_json()["user"]
