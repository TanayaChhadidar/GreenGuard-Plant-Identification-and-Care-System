from datetime import date, timedelta
import io
import os
from unittest.mock import MagicMock, patch

os.environ["DATABASE_URL"] = ""
os.environ.setdefault("PYTEST_CURRENT_TEST", "pytest")

import pytest
from sqlalchemy.exc import OperationalError

from backend import app as backend_app
from backend.database import build_database_uri, build_engine_options
from backend.modules import (
    ContactMessage,
    DiseaseDiagnosis,
    Reminder,
    SavedPlant,
    ScannedPlant,
    User,
    db,
)
from backend.storage import resolve_image_url, upload_image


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


def _register_and_get_headers(client, name, email, password="password123", role="user"):
    resp = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "password": password, "role": role},
    )
    assert resp.status_code == 201
    token = resp.get_json()["token"]
    return {"Authorization": f"Bearer {token}"}, resp.get_json()["user"]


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

    try:
        build_database_uri(raw_url="mysql://user:pw@localhost:3306/db")
        assert False, "Expected ValueError for unsupported scheme"
    except ValueError:
        pass

    try:
        build_database_uri(raw_url="postgresql:///missing_host")
        assert False, "Expected ValueError for missing host"
    except ValueError:
        pass


def test_build_database_uri_requires_url_in_production(monkeypatch):
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setenv("RENDER", "true")
    monkeypatch.setenv("DATABASE_URL", "")
    try:
        build_database_uri(raw_url="")
        assert False, "Expected RuntimeError when DATABASE_URL is empty in production"
    except RuntimeError as exc:
        assert "DATABASE_URL is required" in str(exc)


def test_load_project_env_reads_root_env_for_empty_vars(tmp_path, monkeypatch):
    from backend.database import load_project_env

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
    headers, _ = _register_and_get_headers(client, "DbErr", "dberr@example.com")
    with patch("backend.app.ScannedPlant.query") as mock_query:
        mock_query.filter_by.return_value.all.side_effect = OperationalError(
            "SELECT 1", {}, Exception("connection refused")
        )
        response = client.get("/plants", headers=headers)
    assert response.status_code == 503
    assert "Database connection unavailable" in response.get_json()["error"]


def test_auth_register_duplicate_login_and_me(client):
    headers, user_data = _register_and_get_headers(
        client, "Tanaya", "tanaya@example.com", password="secret123", role="user"
    )
    assert user_data["email"] == "tanaya@example.com"

    # Password must be hashed, never stored in plaintext
    db_user = User.query.filter_by(email="tanaya@example.com").first()
    assert db_user is not None
    assert db_user.password != "secret123"

    # Duplicate email registration is rejected
    dup_resp = client.post(
        "/api/auth/register",
        json={"name": "Other", "email": "tanaya@example.com", "password": "secret123"},
    )
    assert dup_resp.status_code == 409

    # Wrong password returns 401
    bad_login = client.post(
        "/api/auth/login",
        json={"email": "tanaya@example.com", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Valid login + /api/auth/me
    good_login = client.post(
        "/api/auth/login",
        json={"email": "tanaya@example.com", "password": "secret123", "role": "user"},
    )
    assert good_login.status_code == 200
    assert good_login.get_json()["token"]

    me_resp = client.get("/api/auth/me", headers=headers)
    assert me_resp.status_code == 200
    assert me_resp.get_json()["user"]["email"] == "tanaya@example.com"


def test_identify_requires_image(client):
    response = client.post("/identify")
    assert response.status_code == 400
    assert "error" in response.get_json()


def test_identify_requires_api_key(client, monkeypatch):
    monkeypatch.delenv("PLANTNET_API_KEY", raising=False)
    data = {"plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "leaf.jpg")}
    response = client.post("/identify", data=data, content_type="multipart/form-data")
    assert response.status_code == 501
    assert "PLANTNET_API_KEY" in response.get_json()["error"]


def test_identify_parses_and_records_user_scan_history(client, monkeypatch):
    monkeypatch.setenv("PLANTNET_API_KEY", "test-key")
    headers, _ = _register_and_get_headers(client, "User A", "usera@example.com")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "results": [
            {
                "score": 0.91234,
                "species": {
                    "commonNames": ["Dumb cane"],
                    "scientificNameWithoutAuthor": "Dieffenbachia seguine",
                    "family": {"scientificNameWithoutAuthor": "Araceae"},
                    "genus": {"scientificNameWithoutAuthor": "Dieffenbachia"},
                },
            },
            {
                "score": 0.05,
                "species": {
                    "commonNames": [],
                    "scientificNameWithoutAuthor": "Aglaonema commutatum",
                    "family": {"scientificNameWithoutAuthor": "Araceae"},
                    "genus": {"scientificNameWithoutAuthor": "Aglaonema"},
                },
            },
        ]
    }

    with patch("backend.app.requests.post", return_value=mock_resp):
        data = {"plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "leaf.jpg")}
        response = client.post(
            "/identify", data=data, headers=headers, content_type="multipart/form-data"
        )

    assert response.status_code == 200
    body = response.get_json()
    assert len(body["results"]) == 2
    assert body["results"][0]["common_name"] == "Dumb cane"
    assert body["results"][0]["confidence"] == 91.23
    assert body["results"][1]["common_name"] == "Aglaonema commutatum"

    scans_resp = client.get("/api/scans", headers=headers)
    assert scans_resp.status_code == 200
    assert len(scans_resp.get_json()["scans"]) == 1


def test_identify_converts_webp_to_jpeg_and_hides_api_key_on_error(client, monkeypatch):
    monkeypatch.setenv("PLANTNET_API_KEY", "secret-plantnet-key")
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (8, 8), color=(34, 139, 34)).save(buf, format="WEBP")
    webp_bytes = buf.getvalue()

    mock_ok = MagicMock()
    mock_ok.status_code = 200
    mock_ok.json.return_value = {
        "results": [
            {
                "score": 0.85,
                "species": {
                    "commonNames": ["Weeping fig"],
                    "scientificNameWithoutAuthor": "Ficus benjamina",
                    "family": {"scientificNameWithoutAuthor": "Moraceae"},
                    "genus": {"scientificNameWithoutAuthor": "Ficus"},
                },
            }
        ]
    }

    with patch("backend.app.requests.post", return_value=mock_ok) as post_mock:
        resp = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(webp_bytes), "download.webp", "image/webp")},
            content_type="multipart/form-data",
        )
    assert resp.status_code == 200
    sent_files = post_mock.call_args.kwargs["files"]
    assert sent_files[0][1][0].endswith(".jpg")
    assert sent_files[0][1][2] == "image/jpeg"

    mock_err = MagicMock()
    mock_err.status_code = 400
    mock_err.json.return_value = {"message": "Unsupported image content"}
    with patch("backend.app.requests.post", return_value=mock_err):
        err_resp = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(webp_bytes), "download.webp", "image/webp")},
            content_type="multipart/form-data",
        )
    assert err_resp.status_code == 400
    assert "secret-plantnet-key" not in err_resp.get_json()["error"]


def test_garden_crud_and_user_isolation(client):
    headers_a, _ = _register_and_get_headers(client, "Alice", "alice@example.com")
    headers_b, _ = _register_and_get_headers(client, "Bob", "bob@example.com")

    create_resp = client.post(
        "/api/garden",
        headers=headers_a,
        json={
            "common_name": "Monstera",
            "scientific_name": "Monstera deliciosa",
            "family": "Araceae",
            "genus": "Monstera",
        },
    )
    assert create_resp.status_code == 201
    saved_id = create_resp.get_json()["plant"]["id"]

    # User B cannot see, update, or delete User A's garden plant
    assert len(client.get("/api/garden", headers=headers_b).get_json()["plants"]) == 0
    assert (
        client.patch(
            f"/api/garden/{saved_id}",
            headers=headers_b,
            json={"care_status": "Water due today"},
        ).status_code
        == 404
    )
    assert client.delete(f"/api/garden/{saved_id}", headers=headers_b).status_code == 404

    # User A can update and delete
    patch_resp = client.patch(
        f"/api/garden/{saved_id}",
        headers=headers_a,
        json={"care_status": "Water due today"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.get_json()["plant"]["care_status"] == "Water due today"

    del_resp = client.delete(f"/api/garden/{saved_id}", headers=headers_a)
    assert del_resp.status_code == 200
    assert SavedPlant.query.count() == 0


def test_detect_disease_requires_image(client):
    response = client.post("/detect_disease")
    assert response.status_code == 400
    assert "error" in response.get_json()


def test_detect_disease_parses_and_saves_history(client):
    headers, _ = _register_and_get_headers(client, "Sonal", "sonal@example.com")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "access_token": "tok-123",
        "result": {
            "is_plant": {"binary": True, "probability": 0.99},
            "crop": {"suggestions": [{"name": "Tomato"}]},
            "disease": {
                "suggestions": [
                    {
                        "name": "Early blight",
                        "scientific_name": "Alternaria solani",
                        "probability": 0.84,
                        "similar_images": [
                            {
                                "url_small": "https://example.com/early-blight.jpg",
                                "citation": "Test",
                            }
                        ],
                        "details": {
                            "type": "Fungi",
                            "eppo_code": "ALTESO",
                            "wiki_url": "https://en.wikipedia.org/wiki/Alternaria_solani",
                            "description": "Fungal foliar disease.",
                            "symptoms": "Dark concentric spots on older leaves.",
                            "spreading": "Rain splash and warm humidity.",
                            "severity": "High",
                            "common_names": ["Target spot"],
                            "treatment": {
                                "biological": ["Apply Bacillus subtilis biofungicide."],
                                "chemical": ["Copper-based fungicide."],
                                "prevention": ["Avoid overhead watering."],
                            },
                        },
                    }
                ]
            },
        },
    }

    with patch("backend.app.requests.post", return_value=mock_resp):
        data = {"plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "tomato.jpg")}
        response = client.post(
            "/detect_disease", data=data, headers=headers, content_type="multipart/form-data"
        )

    assert response.status_code == 200
    body = response.get_json()
    assert body["crop_health"] == "unhealthy"
    assert body["crops"] == ["Tomato"]
    assert body["results"][0]["common_name"] == "Early blight"
    assert body["results"][0]["eppo_code"] == "ALTESO"
    assert body["results"][0]["confidence"] == 84.0
    assert body["results"][0]["risk_level"] == "high"

    history = client.get("/api/diagnoses", headers=headers)
    assert history.status_code == 200
    assert len(history.get_json()["diagnoses"]) == 1
    assert DiseaseDiagnosis.query.count() == 1
