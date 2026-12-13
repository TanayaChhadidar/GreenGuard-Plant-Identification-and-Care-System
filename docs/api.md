# Backend API Reference

Base URL (local development): `http://127.0.0.1:5000`

## `POST /identify`

Identify a plant species from an uploaded image via Pl@ntNet.

- **Request (`multipart/form-data`)**:
  - `plant_image` (file, required): Plant image (JPEG/PNG).
- **Response (`200 OK`)**:
  ```json
  {
    "results": [
      {
        "common_name": "Dumb cane",
        "scientific_name": "Dieffenbachia seguine",
        "family": "Araceae",
        "genus": "Dieffenbachia",
        "confidence": 93.63
      }
    ]
  }
  ```

## `POST /detect_disease`

Assess plant/crop health and detect probable diseases via Kindwise Crop.health.

- **Request (`multipart/form-data`)**:
  - `plant_image` or `image` (file, required): Leaf or crop image.
  - `lang` (string, optional): Language code (default `"en"`).
- **Response (`200 OK`)**:
  Returns `crop_health` (`"healthy"` | `"unhealthy"` | `"unknown"`), `crops` (predicted crop list), and `results[]` containing disease name, confidence, risk level, EPPO code, description, symptoms, treatments, and similar images.

## `POST /save_plant`

Save an identified plant record and its image to the database.

- **Request (`multipart/form-data`)**:
  - `plant_image` (file, required)
  - `common_name`, `scientific_name`, `family`, `genus`, `confidence`, `user_id`

## `GET /plants`

Return all saved `ScannedPlant` records as a JSON array.

## `GET /send_reminders`

Check pending reminders due today and mark processed notifications as sent.
