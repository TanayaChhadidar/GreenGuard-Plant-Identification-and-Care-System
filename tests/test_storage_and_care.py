"""Supabase storage, security hardening, and backend bug regression tests."""

import io
from unittest.mock import MagicMock, patch

import pytest

from backend import app as backend_app
from backend.admin_routes import _sanitize_csv_cell
from backend.credits import release_credit_reservation, reserve_credit
from backend.modules import CareGuideline, Plant, SavedPlant, ScannedPlant, User, db
from backend.plant_care import _condense_care_clause, enrich_plant_care
from backend.storage import delete_image, resolve_image_url, upload_image
from tests.conftest import register_and_get_headers


def test_supabase_storage_upload_and_signed_url_mocked(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "service-secret")

    upload_resp = MagicMock()
    upload_resp.ok = True
    upload_resp.raise_for_status = MagicMock()

    sign_resp = MagicMock()
    sign_resp.ok = True
    sign_resp.json.return_value = {
        "signedURL": "/object/sign/plant-identifications/1/abc.jpg?token=xyz"
    }

    with patch("backend.storage.requests.post", side_effect=[upload_resp, sign_resp]):
        stored = upload_image("plant-identifications", b"jpeg-bytes", "image/jpeg", owner_id=1)
        assert stored.startswith("sb://plant-identifications/1/")
        signed = resolve_image_url(stored)
        assert (
            signed
            == "https://proj.supabase.co/storage/v1/object/sign/plant-identifications/1/abc.jpg?token=xyz"
        )


def test_backend_bug_regressions(client, tmp_path, monkeypatch):
    outside = tmp_path / "secret.txt"
    outside.write_text("keep-me", encoding="utf-8")
    assert delete_image("static/uploads/../../secret.txt", local_root=str(tmp_path)) is False
    assert outside.exists()

    phrase = _condense_care_clause(
        "soil_type",
        "It thrives best indoors in a potting mixture containing organic peat and perlite for steady root aeration.",
    )
    assert phrase.startswith("organic peat")

    monkeypatch.setenv("ALLOW_CARE_ENRICH_IN_TESTS", "1")
    with backend_app.app.app_context():
        plant = Plant(
            scientific_name="Ficus lyrata", common_name="Fiddle Leaf Fig", description="Custom desc."
        )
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

    assert _sanitize_csv_cell("\t=1+1").startswith("'")
    assert _sanitize_csv_cell("\r+cmd").startswith("'")

    _, user = register_and_get_headers(client, "CookieUser", "cookie@example.com")
    assert client.get("/api/auth/me").status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": "Bearer bad-token"}).status_code == 401

    with backend_app.app.app_context():
        tx_id, err = reserve_credit(user["id"], "identify")
        assert err is None
        assert db.session.get(User, user["id"]).credits_remaining == 9
        db.session.add(User(name="Dup", email="cookie@example.com", password="x", role="user"))
        with pytest.raises(Exception):
            db.session.commit()
        assert release_credit_reservation(tx_id, reason="post-error release") is True
        assert db.session.get(User, user["id"]).credits_remaining == 10

    admin_headers, _ = register_and_get_headers(client, "Adm2", "adm2@example.com", role="admin")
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
