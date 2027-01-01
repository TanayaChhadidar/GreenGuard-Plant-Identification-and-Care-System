"""My Garden, Saved Diseases, plant care enrichment, and Reminders tests."""

from datetime import date, timedelta
from unittest.mock import MagicMock, patch

from backend.modules import DiseaseDiagnosis, Reminder, SavedPlant, ScannedPlant, User, db
from tests.conftest import register_and_get_headers


def test_garden_crud_and_user_isolation(client):
    headers_a, _ = register_and_get_headers(client, "Alice", "alice@example.com")
    headers_b, _ = register_and_get_headers(client, "Bob", "bob@example.com")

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


def test_garden_update_care_status_and_nickname(client):
    headers, _ = register_and_get_headers(client, "Tanaya", "care-update@example.com")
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


def test_multiple_plant_instances_and_plant_details_endpoint(client):
    headers_a, _ = register_and_get_headers(client, "Alice2", "alice2@example.com")
    headers_b, _ = register_and_get_headers(client, "Bob2", "bob2@example.com")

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
    db.session.add_all([scan_1, scan_2])
    db.session.commit()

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
    headers, _ = register_and_get_headers(client, "CareUser", "care@example.com")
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
    headers_a, _ = register_and_get_headers(client, "Nina", "nina@example.com")
    headers_b, _ = register_and_get_headers(client, "Omar", "omar@example.com")

    user_a = User.query.filter_by(email="nina@example.com").first()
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
    db.session.add(hist)
    db.session.commit()

    assert client.get("/api/diseases/saved", headers=headers_a).get_json()["diseases"] == []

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

    assert client.get("/api/diseases/saved", headers=headers_b).get_json()["diseases"] == []
    assert client.get(f"/api/diseases/saved/{hist.id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/diseases/saved/{hist.id}", headers=headers_b).status_code == 404

    del_resp = client.delete(f"/api/diseases/saved/{hist.id}", headers=headers_a)
    assert del_resp.status_code == 200
    assert client.get("/api/diseases/saved", headers=headers_a).get_json()["diseases"] == []


def test_reminders_crud_and_buckets(client):
    headers, _ = register_and_get_headers(client, "Maya", "maya@example.com")
    other_headers, _ = register_and_get_headers(client, "Liam", "liam@example.com")
    today = date.today()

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

    del_plant_resp = client.delete(f"/api/garden/{saved_ids[1]}", headers=headers)
    assert del_plant_resp.status_code == 200

    del_resp = client.delete(f"/api/reminders/{rem_id}", headers=headers)
    assert del_resp.status_code == 200
    assert Reminder.query.count() == 1
