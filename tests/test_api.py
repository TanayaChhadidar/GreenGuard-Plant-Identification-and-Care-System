import io
import os
from datetime import date, timedelta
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


def test_auth_forgot_password_resets_and_allows_login(client):
    _register_and_get_headers(
        client, "Tanaya", "reset@example.com", password="oldpassword", role="user"
    )

    missing_resp = client.post(
        "/api/auth/forgot-password",
        json={"email": "unknown@example.com", "new_password": "newpassword123"},
    )
    assert missing_resp.status_code == 404

    reset_resp = client.post(
        "/api/auth/forgot-password",
        json={"email": "reset@example.com", "new_password": "newpassword123"},
    )
    assert reset_resp.status_code == 200

    old_login = client.post(
        "/api/auth/login",
        json={"email": "reset@example.com", "password": "oldpassword"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "reset@example.com", "password": "newpassword123"},
    )
    assert new_login.status_code == 200


def test_auth_profile_update_and_change_password(client):
    headers, _ = _register_and_get_headers(
        client, "Tanaya", "profile@example.com", password="initial123", role="user"
    )

    update_resp = client.patch(
        "/api/auth/profile",
        headers=headers,
        json={"name": "Tanaya Chhadidar", "phone": "+91 98765 43210"},
    )
    assert update_resp.status_code == 200
    updated_user = update_resp.get_json()["user"]
    assert updated_user["name"] == "Tanaya Chhadidar"
    assert updated_user["phone"] == "+91 98765 43210"

    bad_pwd = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "wrong", "new_password": "updated123"},
    )
    assert bad_pwd.status_code == 401

    good_pwd = client.post(
        "/api/auth/change-password",
        headers=headers,
        json={"current_password": "initial123", "new_password": "updated123"},
    )
    assert good_pwd.status_code == 200

    login_resp = client.post(
        "/api/auth/login",
        json={"email": "profile@example.com", "password": "updated123"},
    )
    assert login_resp.status_code == 200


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


def test_garden_append_to_existing_or_create_new_card(client):
    headers, _ = _register_and_get_headers(client, "Tanaya", "append@example.com")

    first_resp = client.post(
        "/api/garden",
        headers=headers,
        json={
            "common_name": "Peace Lily",
            "scientific_name": "Spathiphyllum wallisii",
            "confidence": 82.0,
        },
    )
    assert first_resp.status_code == 201
    first_id = first_resp.get_json()["plant"]["id"]

    # Append a rescan to the existing card
    append_resp = client.post(
        "/api/garden",
        headers=headers,
        json={
            "common_name": "Peace Lily",
            "scientific_name": "Spathiphyllum wallisii",
            "confidence": 94.5,
            "append_to_id": first_id,
        },
    )
    assert append_resp.status_code == 200
    appended = append_resp.get_json()["plant"]
    assert appended["id"] == first_id
    assert appended["confidence"] == 94.5
    assert "Rescanned on" in (appended["notes"] or "")

    # Or create a second separate card without append_to_id
    new_resp = client.post(
        "/api/garden",
        headers=headers,
        json={
            "common_name": "Peace Lily",
            "scientific_name": "Spathiphyllum wallisii",
            "confidence": 91.0,
        },
    )
    assert new_resp.status_code == 201
    assert new_resp.get_json()["plant"]["id"] != first_id

    list_resp = client.get("/api/garden", headers=headers)
    assert len(list_resp.get_json()["plants"]) == 2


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


def test_reminders_crud_and_buckets(client):
    headers, _ = _register_and_get_headers(client, "Maya", "maya@example.com")
    other_headers, _ = _register_and_get_headers(client, "Liam", "liam@example.com")
    today = date.today()

    # Creating reminder without saved_plant_id must fail
    no_plant_resp = client.post(
        "/api/reminders",
        headers=headers,
        json={"reminder_type": "Watering", "due_date": today.isoformat()},
    )
    assert no_plant_resp.status_code == 400

    saved_ids = []
    for plant in ["Snake Plant", "Jade Plant", "Peace Lily"]:
        g_resp = client.post(
            "/api/garden",
            headers=headers,
            json={"common_name": plant, "scientific_name": plant},
        )
        assert g_resp.status_code == 201
        saved_ids.append(g_resp.get_json()["plant"]["id"])

    # Another user cannot attach a reminder to Maya's saved plant
    cross_resp = client.post(
        "/api/reminders",
        headers=other_headers,
        json={
            "saved_plant_id": saved_ids[0],
            "reminder_type": "Watering",
            "due_date": today.isoformat(),
        },
    )
    assert cross_resp.status_code == 404

    for saved_id, offset in zip(saved_ids, [-1, 0, 2]):
        res = client.post(
            "/api/reminders",
            headers=headers,
            json={
                "saved_plant_id": saved_id,
                "reminder_type": "Watering",
                "due_date": (today + timedelta(days=offset)).isoformat(),
            },
        )
        assert res.status_code == 201
        assert res.get_json()["reminder"]["saved_plant_id"] == saved_id

    list_resp = client.get("/api/reminders", headers=headers)
    assert list_resp.status_code == 200
    summary = list_resp.get_json()["summary"]
    assert summary == {"overdue": 1, "today": 1, "upcoming": 1, "completed": 0}

    rem_id = list_resp.get_json()["reminders"][0]["id"]
    edit_resp = client.patch(
        f"/api/reminders/{rem_id}",
        headers=headers,
        json={"reminder_type": "Fertilizing", "status": "Completed"},
    )
    assert edit_resp.status_code == 200
    assert edit_resp.get_json()["reminder"]["reminder_type"] == "Fertilizing"
    assert edit_resp.get_json()["reminder"]["status"] == "Completed"

    # Deleting a saved plant cleans up its associated reminders safely
    del_plant_resp = client.delete(f"/api/garden/{saved_ids[1]}", headers=headers)
    assert del_plant_resp.status_code == 200

    del_resp = client.delete(f"/api/reminders/{rem_id}", headers=headers)
    assert del_resp.status_code == 200
    assert Reminder.query.count() == 1


def test_supabase_storage_upload_and_signed_url_mocked(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-secret")

    upload_resp = MagicMock()
    upload_resp.ok = True
    upload_resp.raise_for_status = MagicMock()

    sign_resp = MagicMock()
    sign_resp.ok = True
    sign_resp.json.return_value = {"signedURL": "/object/sign/plant-identifications/1/abc.jpg?token=xyz"}

    with patch("backend.storage.requests.post", side_effect=[upload_resp, sign_resp]):
        stored = upload_image("plant-identifications", b"jpeg-bytes", "image/jpeg", owner_id=1)
        assert stored.startswith("sb://plant-identifications/1/")
        signed = resolve_image_url(stored)
        assert signed == "https://proj.supabase.co/storage/v1/object/sign/plant-identifications/1/abc.jpg?token=xyz"


def test_admin_authorization_and_contact_messages(client):
    # Unauthenticated access must be blocked before registering any user session
    assert client.get("/api/admin/overview").status_code == 401

    user_headers, _ = _register_and_get_headers(client, "Regular", "reg@example.com", role="user")
    admin_headers, _ = _register_and_get_headers(client, "Admin", "admin@example.com", role="admin")

    contact_resp = client.post(
        "/api/contact",
        json={
            "name": "Guest",
            "email": "guest@example.com",
            "topic": "Support",
            "message": "How do I reset reminders?",
        },
    )
    assert contact_resp.status_code == 201
    assert ContactMessage.query.count() == 1

    # Non-admin access must be blocked
    assert client.get("/api/admin/overview", headers=user_headers).status_code == 403

    admin_resp = client.get("/api/admin/overview", headers=admin_headers)
    assert admin_resp.status_code == 200
    assert admin_resp.get_json()["counts"]["users"] == 2
    assert admin_resp.get_json()["counts"]["contact_messages"] == 1


def test_save_plant_and_get_plants(client, tmp_path):
    assert client.get("/plants").status_code == 401
    headers, _ = _register_and_get_headers(client, "Scanner", "scanner@example.com")

    payload = {
        "plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "monstera.jpg"),
        "common_name": "Swiss cheese plant",
        "scientific_name": "Monstera deliciosa",
        "family": "Araceae",
        "genus": "Monstera",
        "confidence": "94.5",
    }
    save_resp = client.post(
        "/save_plant", data=payload, headers=headers, content_type="multipart/form-data"
    )
    assert save_resp.status_code == 200
    assert save_resp.get_json()["message"] == "Plant saved successfully"

    dup_payload = {
        "plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "monstera.jpg"),
        "common_name": "Swiss cheese plant",
        "scientific_name": "Monstera deliciosa",
        "family": "Araceae",
        "genus": "Monstera",
        "confidence": "94.5",
    }
    dup_resp = client.post(
        "/save_plant", data=dup_payload, headers=headers, content_type="multipart/form-data"
    )
    assert dup_resp.status_code == 200
    assert dup_resp.get_json()["message"] == "Plant already exists"

    list_resp = client.get("/plants", headers=headers)
    assert list_resp.status_code == 200
    plants = list_resp.get_json()
    assert len(plants) == 1
    assert plants[0]["scientific_name"] == "Monstera deliciosa"
    assert ScannedPlant.query.count() == 1
    assert os.path.exists(os.path.join(str(tmp_path), plants[0]["image_path"]))


def test_new_user_empty_states_and_scan_not_auto_saved(client, monkeypatch):
    headers, _ = _register_and_get_headers(client, "Fresh", "fresh@example.com")

    # New user starts with completely empty garden, saved diseases, and reminders
    assert client.get("/api/garden", headers=headers).get_json()["plants"] == []
    assert client.get("/api/diseases/saved", headers=headers).get_json()["diseases"] == []
    assert client.get("/api/reminders", headers=headers).get_json()["reminders"] == []

    # Identifying a plant logs to scanned_plants, NOT saved_plants
    monkeypatch.setenv("PLANTNET_API_KEY", "test-key")
    mock_plantnet = MagicMock()
    mock_plantnet.status_code = 200
    mock_plantnet.json.return_value = {
        "results": [
            {
                "score": 0.9,
                "species": {
                    "commonNames": ["Sunflower"],
                    "scientificNameWithoutAuthor": "Helianthus annuus",
                    "family": {"scientificNameWithoutAuthor": "Asteraceae"},
                    "genus": {"scientificNameWithoutAuthor": "Helianthus"},
                },
            }
        ]
    }
    with patch("backend.app.requests.post", return_value=mock_plantnet):
        id_resp = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(b"fake-jpeg"), "sun.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert id_resp.status_code == 200
    assert id_resp.get_json()["scan_id"]
    assert client.get("/api/garden", headers=headers).get_json()["plants"] == []


def test_multiple_plant_instances_and_plant_details_endpoint(client):
    headers_a, _ = _register_and_get_headers(client, "Alice2", "alice2@example.com")
    headers_b, _ = _register_and_get_headers(client, "Bob2", "bob2@example.com")

    # Create two separate scan records of the same species
    user_a = User.query.filter_by(email="alice2@example.com").first()
    scan_1 = ScannedPlant(
        common_name="Monstera",
        scientific_name="Monstera deliciosa",
        user_id=user_a.id,
        image_path="uploads/s1.jpg",
    )
    scan_2 = ScannedPlant(
        common_name="Monstera",
        scientific_name="Monstera deliciosa",
        user_id=user_a.id,
        image_path="uploads/s2.jpg",
    )
    from backend.modules import db as _db
    _db.session.add_all([scan_1, scan_2])
    _db.session.commit()

    first = client.post(
        "/api/garden",
        headers=headers_a,
        json={
            "scanned_plant_id": scan_1.id,
            "common_name": "Monstera",
            "scientific_name": "Monstera deliciosa",
            "confidence": 91.5,
            "image_path": "uploads/s1.jpg",
        },
    )
    assert first.status_code == 201
    first_id = first.get_json()["plant"]["id"]

    # Re-saving the exact same scan is idempotent (no accidental duplicate)
    dup_scan = client.post(
        "/api/garden",
        headers=headers_a,
        json={
            "scanned_plant_id": scan_1.id,
            "common_name": "Monstera",
            "scientific_name": "Monstera deliciosa",
            "image_path": "uploads/s1.jpg",
        },
    )
    assert dup_scan.status_code == 200
    assert dup_scan.get_json()["plant"]["id"] == first_id

    # Saving a second individual plant of the same species from a new scan is allowed
    second = client.post(
        "/api/garden",
        headers=headers_a,
        json={
            "scanned_plant_id": scan_2.id,
            "common_name": "Monstera",
            "scientific_name": "Monstera deliciosa",
            "image_path": "uploads/s2.jpg",
        },
    )
    assert second.status_code == 201
    assert second.get_json()["plant"]["id"] != first_id

    # Attach reminder and check plant-details endpoint + isolation
    rem_resp = client.post(
        "/api/reminders",
        headers=headers_a,
        json={
            "saved_plant_id": first_id,
            "reminder_type": "Watering",
            "due_date": date.today().isoformat(),
        },
    )
    assert rem_resp.status_code == 201

    details_a = client.get(f"/api/garden/{first_id}", headers=headers_a)
    assert details_a.status_code == 200
    assert details_a.get_json()["plant"]["confidence"] == 91.5
    assert len(details_a.get_json()["reminders"]) == 1

    assert client.get(f"/api/garden/{first_id}", headers=headers_b).status_code == 404


def test_plant_care_extraction_enriches_details_from_api(client, monkeypatch):
    headers, _ = _register_and_get_headers(client, "CareUser", "care@example.com")
    monkeypatch.setenv("ALLOW_CARE_ENRICH_IN_TESTS", "1")

    wiki_resp = MagicMock()
    wiki_resp.ok = True
    wiki_resp.json.return_value = {
        "query": {
            "pages": {
                "123": {
                    "extract": (
                        "Monstera deliciosa is a tropical plant native to southern Mexico.\n\n"
                        "== Cultivation ==\n"
                        "It prefers bright indirect light and temperatures of 20–30 °C. "
                        "It requires rich, well-draining soil with compost. "
                        "Water moderately when the top inch of soil dries out. "
                        "Moderate humidity keeps foliage healthy; fertilize monthly during spring."
                    )
                }
            }
        }
    }

    with patch("backend.plant_care.requests.get", return_value=wiki_resp):
        create_resp = client.post(
            "/api/garden",
            headers=headers,
            json={
                "common_name": "Swiss cheese plant",
                "scientific_name": "Monstera deliciosa",
            },
        )
    assert create_resp.status_code == 201
    plant = create_resp.get_json()["plant"]
    assert "tropical plant" in (plant["description"] or "")
    care = plant["care_guideline"]
    assert care is not None
    assert "bright indirect light" in (care["sunlight"] or "").lower()
    assert "water" in (care["watering_frequency"] or "").lower()
    assert "soil" in (care["soil_type"] or "").lower()
    assert "20–30" in (care["temperature_range"] or "")
    assert "humidity" in (care["humidity"] or "").lower()
    assert "fertilize" in (care["fertilizing_schedule"] or "").lower()
    assert len(care["watering_frequency"]) <= 120


def test_saved_diseases_crud_and_isolation(client):
    headers_a, _ = _register_and_get_headers(client, "Nina", "nina@example.com")
    headers_b, _ = _register_and_get_headers(client, "Omar", "omar@example.com")

    # Detection history with is_saved=False should NOT appear in saved diseases
    user_a = User.query.filter_by(email="nina@example.com").first()
    from backend.modules import db as _db
    hist = DiseaseDiagnosis(
        user_id=user_a.id,
        crop_name="Tomato",
        crop_health="unhealthy",
        disease_name="Late blight",
        scientific_name="Phytophthora infestans",
        pathogen_type="Fungi",
        confidence=88.0,
        risk_level="high",
        symptoms="Water-soaked dark leaf lesions.",
        causes="Cool wet foliage.",
        treatment_organic="Remove infected leaves.",
        treatment_chemical="Copper fungicide.",
        preventive_measures="Space plants for airflow.",
        image_path="uploads/d1.jpg",
        is_saved=False,
    )
    _db.session.add(hist)
    _db.session.commit()

    assert client.get("/api/diseases/saved", headers=headers_a).get_json()["diseases"] == []

    # Clicking Save Disease promotes diagnosis to Saved Diseases
    save_resp = client.post(
        "/api/diseases/saved",
        headers=headers_a,
        json={"diagnosis_id": hist.id},
    )
    assert save_resp.status_code in (200, 201)
    saved_disease = save_resp.get_json()["disease"]
    assert saved_disease["is_saved"] is True
    assert saved_disease["causes"] == "Cool wet foliage."

    assert len(client.get("/api/diseases/saved", headers=headers_a).get_json()["diseases"]) == 1
    assert client.get(f"/api/diseases/saved/{hist.id}", headers=headers_a).status_code == 200

    # Cross-user isolation
    assert client.get("/api/diseases/saved", headers=headers_b).get_json()["diseases"] == []
    assert client.get(f"/api/diseases/saved/{hist.id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/diseases/saved/{hist.id}", headers=headers_b).status_code == 404

    # Owner can remove saved disease
    del_resp = client.delete(f"/api/diseases/saved/{hist.id}", headers=headers_a)
    assert del_resp.status_code == 200
    assert client.get("/api/diseases/saved", headers=headers_a).get_json()["diseases"] == []


def test_auth_register_with_phone_and_validation(client):
    bad_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Atharv",
            "email": "atharv_bad@example.com",
            "phone": "123",
            "password": "password123",
            "role": "user",
        },
    )
    assert bad_resp.status_code == 400
    assert "phone" in bad_resp.get_json()["error"].lower()

    ok_resp = client.post(
        "/api/auth/register",
        json={
            "name": "Atharv",
            "email": "atharv@example.com",
            "phone": "+91 9876543210",
            "password": "password123",
            "role": "user",
        },
    )
    assert ok_resp.status_code == 201
    user = ok_resp.get_json()["user"]
    assert user["phone"] == "+91 9876543210"
    token = ok_resp.get_json()["token"]

    me_resp = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_resp.status_code == 200
    assert me_resp.get_json()["user"]["phone"] == "+91 9876543210"


def test_weekly_credits_deduction_failure_release_and_exhaustion(client, monkeypatch):
    monkeypatch.setenv("PLANTNET_API_KEY", "test-plantnet-key")
    headers, user = _register_and_get_headers(client, "Credit User", "credits@example.com")

    # Starts with 10 Identification Credits by default
    c_resp = client.get("/api/credits", headers=headers)
    assert c_resp.status_code == 200
    assert c_resp.get_json()["credits"]["remaining"] == 10
    assert c_resp.get_json()["credits"]["weekly_limit"] == 10

    # Successful plant identification deducts 1 credit (9 remaining)
    ok_plant = MagicMock()
    ok_plant.status_code = 200
    ok_plant.json.return_value = {
        "results": [
            {
                "score": 0.9,
                "species": {
                    "commonNames": ["Snake Plant"],
                    "scientificNameWithoutAuthor": "Dracaena trifasciata",
                    "family": {"scientificNameWithoutAuthor": "Asparagaceae"},
                    "genus": {"scientificNameWithoutAuthor": "Dracaena"},
                },
            }
        ]
    }
    with patch("backend.app.requests.post", return_value=ok_plant):
        r1 = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "leaf.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert r1.status_code == 200
    assert r1.get_json()["credits"]["remaining"] == 9

    # Failed API call (502/network error) releases reserved credit (stays 9)
    with patch("backend.app.requests.post", side_effect=backend_app.requests.exceptions.Timeout("boom")):
        r_fail = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "leaf.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert r_fail.status_code == 502
    assert r_fail.get_json()["credits"]["remaining"] == 9

    # Failed disease diagnosis (non-plant 400) does NOT deduct credit (stays 9)
    non_plant = MagicMock()
    non_plant.status_code = 200
    non_plant.json.return_value = {"result": {"is_plant": {"binary": False}}}
    with patch("backend.app.requests.post", return_value=non_plant):
        r_d_fail = client.post(
            "/detect_disease",
            data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "desk.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert r_d_fail.status_code == 400
    assert r_d_fail.get_json()["credits"]["remaining"] == 9

    # Successful disease diagnosis shares the same balance and deducts 1 credit (8 remaining)
    ok_diag = MagicMock()
    ok_diag.status_code = 200
    ok_diag.json.return_value = {
        "result": {
            "is_plant": {"binary": True},
            "crop": {"suggestions": [{"name": "Tomato"}]},
            "disease": {
                "suggestions": [
                    {
                        "name": "Leaf Mold",
                        "scientific_name": "Passalora fulva",
                        "probability": 0.78,
                        "details": {"type": "Fungi"},
                    }
                ]
            },
        }
    }
    with patch("backend.app.requests.post", return_value=ok_diag):
        r_d_ok = client.post(
            "/detect_disease",
            data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "tomato.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert r_d_ok.status_code == 200
    assert r_d_ok.get_json()["credits"]["remaining"] == 8

    # Exhaust credits -> both /identify and /detect_disease blocked (402), while garden & reminders still work
    with backend_app.app.app_context():
        u = db.session.get(User, user["id"])
        u.credits_remaining = 0
        u.bonus_credits = 0
        db.session.commit()

    exhausted_id = client.post(
        "/identify",
        data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "leaf.jpg")},
        headers=headers,
        content_type="multipart/form-data",
    )
    assert exhausted_id.status_code == 402
    assert "0 identification credits remaining" in exhausted_id.get_json()["error"].lower()
    assert exhausted_id.get_json()["credits"]["exhausted"] is True

    exhausted_dis = client.post(
        "/detect_disease",
        data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "leaf.jpg")},
        headers=headers,
        content_type="multipart/form-data",
    )
    assert exhausted_dis.status_code == 402

    # Saved plants, saved diseases, care guides, and reminders remain unrestricted
    g_resp = client.post(
        "/api/garden",
        headers=headers,
        json={"common_name": "Snake Plant", "scientific_name": "Dracaena trifasciata"},
    )
    assert g_resp.status_code == 201
    assert client.get("/api/garden", headers=headers).status_code == 200
    assert client.get("/api/diseases/saved", headers=headers).status_code == 200
    assert client.get("/api/reminders", headers=headers).status_code == 200


def test_weekly_credits_monday_ist_reset_and_bonus_expiration(client):
    from datetime import datetime, timezone

    from backend.credits import (
        IST_TZ,
        get_next_monday_ist_utc,
        sync_user_weekly_credits_if_due,
    )

    # Sunday 2026-12-27 23:00 IST -> next Monday reset is 2026-12-28 00:00 IST (18:30 UTC Dec 27)
    sun_ist = datetime(2026, 12, 27, 23, 0, tzinfo=IST_TZ)
    expected_mon_utc = datetime(2026, 12, 28, 0, 0, tzinfo=IST_TZ).astimezone(timezone.utc)
    assert get_next_monday_ist_utc(sun_ist.astimezone(timezone.utc)) == expected_mon_utc

    _, user_data = _register_and_get_headers(client, "Reset User", "resetweek@example.com")
    with backend_app.app.app_context():
        u = db.session.get(User, user_data["id"])
        u.credits_remaining = 4  # unused credits must NOT carry forward
        u.bonus_credits = 3  # temporary bonus MUST expire at reset
        u.weekly_credit_limit = 12
        u.next_credit_reset_at = expected_mon_utc
        db.session.commit()

        # Before Monday 12:00 AM IST -> no reset
        did_before = sync_user_weekly_credits_if_due(
            u, now_utc=datetime(2026, 12, 27, 18, 29, tzinfo=timezone.utc)
        )
        assert did_before is False
        assert u.credits_remaining == 4
        assert u.bonus_credits == 3

        # At Monday 12:00 AM IST -> resets to assigned limit (12) and expires bonus (0)
        did_after = sync_user_weekly_credits_if_due(u, now_utc=expected_mon_utc)
        assert did_after is True
        assert u.credits_remaining == 12
        assert u.bonus_credits == 0


def test_concurrent_credit_reservations_prevent_overdraft(client):
    from concurrent.futures import ThreadPoolExecutor

    from backend.credits import release_credit_reservation, reserve_credit

    _, user_data = _register_and_get_headers(client, "Race User", "race@example.com")
    uid = user_data["id"]

    with backend_app.app.app_context():
        u = db.session.get(User, uid)
        u.credits_remaining = 2
        u.bonus_credits = 0
        db.session.commit()

    def attempt(_idx):
        with backend_app.app.app_context():
            return reserve_credit(uid, "identify")

    with ThreadPoolExecutor(max_workers=6) as pool:
        outcomes = list(pool.map(attempt, range(6)))

    succeeded = [tx_id for tx_id, err in outcomes if tx_id is not None]
    exhausted = [err for tx_id, err in outcomes if err == "exhausted"]
    assert len(succeeded) == 2
    assert len(exhausted) == 4

    with backend_app.app.app_context():
        u = db.session.get(User, uid)
        assert u.credits_remaining == 0
        assert u.bonus_credits == 0
        # Double release must only refund once
        assert release_credit_reservation(succeeded[0], reason="test release") is True
        assert release_credit_reservation(succeeded[0], reason="duplicate release") is False
        db.session.expire_all()
        assert db.session.get(User, uid).credits_remaining == 1


def test_admin_credit_management_controls_and_unauthorized_access(client):
    # Unauthenticated access must be rejected (401)
    assert client.get("/api/admin/analytics").status_code == 401
    assert client.get("/api/admin/credits").status_code == 401

    user_headers, regular_user = _register_and_get_headers(client, "Regular", "reg@example.com")
    admin_headers, _ = _register_and_get_headers(
        client, "Boss Admin", "boss@example.com", role="admin"
    )
    client.post("/api/auth/logout")  # Clear session cookie so auth relies strictly on Bearer headers

    # Unauthorized non-admin access must be rejected (401/403)
    assert client.get("/api/admin/analytics").status_code == 401
    assert client.get("/api/admin/analytics", headers=user_headers).status_code == 403
    assert client.get("/api/admin/credits", headers=user_headers).status_code == 403
    assert client.patch("/api/admin/settings", headers=user_headers, json={"maintenance_mode": True}).status_code == 403

    # Manual adjustment requires a reason
    no_reason = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "increase", "amount": 2, "reason": ""},
    )
    assert no_reason.status_code == 400

    # Negative resulting balance prevented
    too_much_deduct = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "decrease", "amount": 99, "reason": "Test overdraft guard"},
    )
    assert too_much_deduct.status_code == 400

    # Grant temporary bonus credits + update weekly limit + global default
    bonus_resp = client.post(
        f"/api/admin/credits/{regular_user['id']}/adjust",
        headers=admin_headers,
        json={"operation": "bonus", "amount": 4, "reason": "Beta tester bonus"},
    )
    assert bonus_resp.status_code == 200
    assert bonus_resp.get_json()["credits"]["bonus_credits"] == 4
    assert bonus_resp.get_json()["credits"]["remaining"] == 14

    limit_resp = client.patch(
        f"/api/admin/credits/{regular_user['id']}/limit",
        headers=admin_headers,
        json={"weekly_credit_limit": 15, "reason": "Power user tier"},
    )
    assert limit_resp.status_code == 200
    assert limit_resp.get_json()["credits"]["weekly_limit"] == 15

    # Suspend user -> blocks /api/auth/login and /api/auth/me
    susp_resp = client.patch(
        f"/api/admin/users/{regular_user['id']}/status",
        headers=admin_headers,
        json={"account_status": "suspended", "reason": "Abuse check"},
    )
    assert susp_resp.status_code == 200
    assert client.get("/api/auth/me", headers=user_headers).status_code == 403
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "reg@example.com", "password": "password123"},
        ).status_code
        == 403
    )

    # Reactivate user
    assert (
        client.patch(
            f"/api/admin/users/{regular_user['id']}/status",
            headers=admin_headers,
            json={"account_status": "active", "reason": "Cleared"},
        ).status_code
        == 200
    )

    # Announcements, settings/maintenance mode, analytics, CSV export, and audit logs
    ann_resp = client.post(
        "/api/admin/announcements",
        headers=admin_headers,
        json={"title": "Weekly Reset", "message": "Every Monday 12:00 AM IST", "level": "info"},
    )
    assert ann_resp.status_code == 201
    assert len(client.get("/api/system/status").get_json()["announcements"]) == 1

    maint_resp = client.patch(
        "/api/admin/settings",
        headers=admin_headers,
        json={"maintenance_mode": True, "default_weekly_credits": 12},
    )
    assert maint_resp.status_code == 200
    assert client.post("/identify", headers=user_headers).status_code == 503
    client.patch("/api/admin/settings", headers=admin_headers, json={"maintenance_mode": False})

    analytics = client.get("/api/admin/analytics", headers=admin_headers)
    assert analytics.status_code == 200
    assert analytics.get_json()["users"]["total"] == 2

    csv_resp = client.get("/api/admin/export/users", headers=admin_headers)
    assert csv_resp.status_code == 200
    assert "text/csv" in csv_resp.content_type
    assert "reg@example.com" in csv_resp.get_data(as_text=True)

    audit_resp = client.get("/api/admin/audit-logs", headers=admin_headers)
    assert audit_resp.status_code == 200
    assert len(audit_resp.get_json()["logs"]) >= 5


def test_garden_update_care_status_and_nickname(client):
    headers, _ = _register_and_get_headers(client, "Tanaya", "care-update@example.com")
    create_resp = client.post(
        "/api/garden",
        headers=headers,
        json={"common_name": "Snake Plant", "scientific_name": "Dracaena trifasciata"},
    )
    assert create_resp.status_code == 201
    saved_id = create_resp.get_json()["plant"]["id"]

    patch_resp = client.patch(
        f"/api/garden/{saved_id}",
        headers=headers,
        json={"care_status": "Water due today", "nickname": "Bedroom Snake Plant"},
    )
    assert patch_resp.status_code == 200
    updated = patch_resp.get_json()["plant"]
    assert updated["care_status"] == "Water due today"
    assert updated["nickname"] == "Bedroom Snake Plant"

    del_resp = client.delete(f"/api/garden/{saved_id}", headers=headers)
    assert del_resp.status_code == 200
    assert client.get(f"/api/garden/{saved_id}", headers=headers).status_code == 404


def test_backend_bug_regressions(client, tmp_path, monkeypatch):
    from backend.admin_routes import _sanitize_csv_cell
    from backend.credits import release_credit_reservation, reserve_credit
    from backend.plant_care import _condense_care_clause, enrich_plant_care
    from backend.storage import delete_image

    # 1. Path traversal in delete_image must be blocked
    outside = tmp_path / "secret.txt"
    outside.write_text("keep-me", encoding="utf-8")
    assert delete_image("static/uploads/../../secret.txt", local_root=str(tmp_path)) is False
    assert outside.exists()

    # 2. lstrip("containing ") bug must not eat leading chars of 'organic'
    phrase = _condense_care_clause(
        "soil_type",
        "It thrives best indoors in a potting mixture containing organic peat and perlite for steady root aeration.",
    )
    assert phrase.startswith("organic peat")

    # 3. enrich_plant_care must preserve existing plant description
    from backend.modules import CareGuideline, Plant

    monkeypatch.setenv("ALLOW_CARE_ENRICH_IN_TESTS", "1")
    with backend_app.app.app_context():
        plant = Plant(scientific_name="Ficus lyrata", common_name="Fiddle Leaf Fig", description="Custom desc.")
        db.session.add(plant)
        db.session.commit()
        with patch(
            "backend.plant_care.fetch_species_care_info",
            return_value={"description": "Wiki desc.", "sunlight": "Bright indirect light"},
        ):
            enrich_plant_care(plant, db_session=db.session, CareGuidelineModel=CareGuideline)
            db.session.commit()
        assert plant.description == "Custom desc."
        assert plant.care_guideline.sunlight == "Bright indirect light"

    # 4. CSV formula sanitization neutralizes tab and carriage return prefixes
    assert _sanitize_csv_cell("\t=1+1").startswith("'")
    assert _sanitize_csv_cell("\r+cmd").startswith("'")

    # 5. Invalid Bearer token must NOT fall back to active session cookie
    _, user = _register_and_get_headers(client, "CookieUser", "cookie@example.com")
    assert client.get("/api/auth/me").status_code == 200  # session cookie works without header
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer bad-token"}).status_code == 401

    # 6. release_credit_reservation recovers from a failed session transaction
    with backend_app.app.app_context():
        tx_id, err = reserve_credit(user["id"], "identify")
        assert err is None
        u = db.session.get(User, user["id"])
        assert u.credits_remaining == 9
        # Simulate PendingRollbackError state before releasing
        db.session.add(User(name="Dup", email="cookie@example.com", password="x", role="user"))
        with pytest.raises(Exception):
            db.session.commit()
        assert release_credit_reservation(tx_id, reason="post-error release") is True
        assert db.session.get(User, user["id"]).credits_remaining == 10

    # 7. Admin settings parses string "false" safely, and plant PATCH duplicate returns 409
    admin_headers, _ = _register_and_get_headers(client, "Adm2", "adm2@example.com", role="admin")
    assert (
        client.patch(
            "/api/admin/settings",
            headers=admin_headers,
            json={"maintenance_mode": "false"},
        ).get_json()["settings"]["maintenance_mode"]
        is False
    )
    p1 = client.post(
        "/api/admin/plants", headers=admin_headers, json={"scientific_name": "Alpha sp."}
    )
    p2 = client.post(
        "/api/admin/plants", headers=admin_headers, json={"scientific_name": "Beta sp."}
    )
    assert p1.status_code == 201 and p2.status_code == 201
    dup_patch = client.patch(
        f"/api/admin/plants/{p2.get_json()['plant']['id']}",
        headers=admin_headers,
        json={"scientific_name": "Alpha sp."},
    )
    assert dup_patch.status_code == 409

    # 8. Admin delete preserves image file when another record still references it
    shared_path = "static/uploads/plant-identifications/1/shared.jpg"
    shared_file = tmp_path / shared_path
    shared_file.parent.mkdir(parents=True, exist_ok=True)
    shared_file.write_bytes(b"img-data")
    with backend_app.app.app_context():
        p_rec = db.session.get(User, user["id"])
        scan = ScannedPlant(
            user_id=p_rec.id,
            common_name="Shared",
            scientific_name="Shared sp.",
            image_path=shared_path,
        )
        db.session.add(scan)
        db.session.flush()
        saved = SavedPlant(
            user_id=p_rec.id,
            plant_id=p1.get_json()["plant"]["id"],
            scanned_plant_id=scan.id,
            nickname="Shared",
            image_path=shared_path,
        )
        db.session.add(saved)
        db.session.commit()
        scan_id = scan.id
    assert (
        client.delete(f"/api/admin/records/scanned_plant/{scan_id}", headers=admin_headers).status_code
        == 200
    )
    assert shared_file.exists()

    # 9. save_plant rolls back and deletes orphaned image when DB commit fails
    monkeypatch.setattr(
        backend_app.db.session,
        "commit",
        MagicMock(side_effect=RuntimeError("boom")),
    )
    fail_save = client.post(
        "/save_plant",
        headers=admin_headers,
        data={
            "plant_image": (io.BytesIO(b"orphan-bytes"), "orphan.jpg"),
            "common_name": "Orphan",
            "scientific_name": "Orphan sp.",
        },
        content_type="multipart/form-data",
    )
    assert fail_save.status_code == 500
    assert "boom" not in fail_save.get_json()["error"]
    uploaded_files = list((tmp_path / "static" / "uploads").rglob("*.jpg"))
    assert uploaded_files == [shared_file]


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
