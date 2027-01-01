"""Weekly Identification Credits, IST resets, and concurrency tests."""

import io
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from backend import app as backend_app
from backend.credits import (
    IST_TZ,
    get_next_monday_ist_utc,
    release_credit_reservation,
    reserve_credit,
    sync_user_weekly_credits_if_due,
)
from backend.modules import User, db
from tests.conftest import register_and_get_headers


def test_weekly_credits_deduction_failure_release_and_exhaustion(client, monkeypatch):
    monkeypatch.setenv("PLANTNET_API_KEY", "test-plantnet-key")
    headers, user = register_and_get_headers(client, "Credit User", "credits@example.com")

    c_resp = client.get("/api/credits", headers=headers)
    assert c_resp.status_code == 200
    assert c_resp.get_json()["credits"]["remaining"] == 10
    assert c_resp.get_json()["credits"]["weekly_limit"] == 10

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

    with patch(
        "backend.app.requests.post", side_effect=backend_app.requests.exceptions.Timeout("boom")
    ):
        r_fail = client.post(
            "/identify",
            data={"plant_image": (io.BytesIO(b"jpeg-bytes"), "leaf.jpg")},
            headers=headers,
            content_type="multipart/form-data",
        )
    assert r_fail.status_code == 502
    assert r_fail.get_json()["credits"]["remaining"] == 9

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
    sun_ist = datetime(2026, 12, 27, 23, 0, tzinfo=IST_TZ)
    expected_mon_utc = datetime(2026, 12, 28, 0, 0, tzinfo=IST_TZ).astimezone(timezone.utc)
    assert get_next_monday_ist_utc(sun_ist.astimezone(timezone.utc)) == expected_mon_utc

    _, user_data = register_and_get_headers(client, "Reset User", "resetweek@example.com")
    with backend_app.app.app_context():
        u = db.session.get(User, user_data["id"])
        u.credits_remaining = 4
        u.bonus_credits = 3
        u.weekly_credit_limit = 12
        u.next_credit_reset_at = expected_mon_utc
        db.session.commit()

        did_before = sync_user_weekly_credits_if_due(
            u, now_utc=datetime(2026, 12, 27, 18, 29, tzinfo=timezone.utc)
        )
        assert did_before is False
        assert u.credits_remaining == 4
        assert u.bonus_credits == 3

        did_after = sync_user_weekly_credits_if_due(u, now_utc=expected_mon_utc)
        assert did_after is True
        assert u.credits_remaining == 12
        assert u.bonus_credits == 0


def test_concurrent_credit_reservations_prevent_overdraft(client):
    _, user_data = register_and_get_headers(client, "Race User", "race@example.com")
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
        assert release_credit_reservation(succeeded[0], reason="test release") is True
        assert release_credit_reservation(succeeded[0], reason="duplicate release") is False
        db.session.expire_all()
        assert db.session.get(User, uid).credits_remaining == 1
