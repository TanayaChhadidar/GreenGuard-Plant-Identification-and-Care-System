import io
import os
from unittest.mock import MagicMock, patch

import pytest

from backend import app as backend_app
from backend.modules import ScannedPlant, db


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Create a Flask test client backed by an isolated temporary SQLite database."""
    db_path = tmp_path / "test_plant_system.db"
    backend_app.app.config["TESTING"] = True
    backend_app.app.config["SQLALCHEMY_DATABASE_URI"] = f"sqlite:///{db_path}"
    monkeypatch.setattr(backend_app, "ROOT_DIR", str(tmp_path))

    with backend_app.app.app_context():
        db.drop_all()
        db.create_all()
        yield backend_app.app.test_client()
        db.session.remove()
        db.drop_all()


def test_health_check(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json() == {"status": "ok"}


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


def test_identify_parses_plantnet_results(client, monkeypatch):
    monkeypatch.setenv("PLANTNET_API_KEY", "test-key")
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
        response = client.post("/identify", data=data, content_type="multipart/form-data")

    assert response.status_code == 200
    body = response.get_json()
    assert len(body["results"]) == 2
    assert body["results"][0]["common_name"] == "Dumb cane"
    assert body["results"][0]["confidence"] == 91.23
    # Empty commonNames falls back to scientific_name without raising IndexError
    assert body["results"][1]["common_name"] == "Aglaonema commutatum"


def test_detect_disease_requires_image(client):
    response = client.post("/detect_disease")
    assert response.status_code == 400
    assert "error" in response.get_json()


def test_detect_disease_parses_kindwise_response(client):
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
                            {"url_small": "https://example.com/early-blight.jpg", "citation": "Test"}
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
        response = client.post("/detect_disease", data=data, content_type="multipart/form-data")

    assert response.status_code == 200
    body = response.get_json()
    assert body["crop_health"] == "unhealthy"
    assert body["crops"] == ["Tomato"]
    assert body["results"][0]["common_name"] == "Early blight"
    assert body["results"][0]["eppo_code"] == "ALTESO"
    assert body["results"][0]["confidence"] == 84.0
    assert body["results"][0]["risk_level"] == "high"


def test_save_plant_and_get_plants(client, tmp_path):
    payload = {
        "plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "monstera.jpg"),
        "common_name": "Swiss cheese plant",
        "scientific_name": "Monstera deliciosa",
        "family": "Araceae",
        "genus": "Monstera",
        "confidence": "94.5",
    }
    save_resp = client.post("/save_plant", data=payload, content_type="multipart/form-data")
    assert save_resp.status_code == 200
    assert save_resp.get_json()["message"] == "Plant saved successfully"

    # Duplicate scientific_name should not create a second record
    dup_payload = {
        "plant_image": (io.BytesIO(b"fake-jpeg-bytes"), "monstera.jpg"),
        "common_name": "Swiss cheese plant",
        "scientific_name": "Monstera deliciosa",
        "family": "Araceae",
        "genus": "Monstera",
        "confidence": "94.5",
    }
    dup_resp = client.post("/save_plant", data=dup_payload, content_type="multipart/form-data")
    assert dup_resp.status_code == 200
    assert dup_resp.get_json()["message"] == "Plant already exists"

    list_resp = client.get("/plants")
    assert list_resp.status_code == 200
    plants = list_resp.get_json()
    assert len(plants) == 1
    assert plants[0]["scientific_name"] == "Monstera deliciosa"
    assert ScannedPlant.query.count() == 1
    assert os.path.exists(os.path.join(str(tmp_path), plants[0]["image_path"]))
