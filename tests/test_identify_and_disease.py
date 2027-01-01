"""Plant identification, disease diagnosis, and save_plant endpoint tests."""

import io
import os
from unittest.mock import MagicMock, patch

from backend.modules import DiseaseDiagnosis, ScannedPlant
from tests.conftest import register_and_get_headers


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
    headers, _ = register_and_get_headers(client, "User A", "usera@example.com")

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


def test_detect_disease_requires_image(client):
    response = client.post("/detect_disease")
    assert response.status_code == 400
    assert "error" in response.get_json()


def test_detect_disease_parses_and_saves_history(client):
    headers, _ = register_and_get_headers(client, "Sonal", "sonal@example.com")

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


def test_save_plant_and_get_plants(client, tmp_path):
    assert client.get("/plants").status_code == 401
    headers, _ = register_and_get_headers(client, "Scanner", "scanner@example.com")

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
    headers, _ = register_and_get_headers(client, "Fresh", "fresh@example.com")

    assert client.get("/api/garden", headers=headers).get_json()["plants"] == []
    assert client.get("/api/diseases/saved", headers=headers).get_json()["diseases"] == []
    assert client.get("/api/reminders", headers=headers).get_json()["reminders"] == []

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
