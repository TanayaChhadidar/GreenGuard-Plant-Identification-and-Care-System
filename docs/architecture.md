# System Architecture

GreenGuard (Plant World) uses a static frontend paired with a Python Flask API backend.

## Frontend Layer

- **HTML Pages** (at repository root):
  - `index.html`, `signin.html`, `register.html`: Landing and authentication views.
  - `identifier.html` & `results.html`: Camera/file plant upload and species identification results.
  - `disease.html`: Camera/file upload and plant disease diagnosis results.
  - `garden.html`: Personal saved plant collection.
  - `reminders.html`: Plant care task scheduling.
  - `admin.html`, `about.html`, `contact.html`: Admin dashboard and informational pages.
- **Styles (`css/`)**: Shared botanical design tokens in `design-system.css` and `app.css`, plus page-specific stylesheets.
- **Scripts (`js/`)**: Vanilla browser ES modules/IIFEs communicating with the Flask backend via `fetch` and persisting lightweight UI state in `localStorage`.

## Backend Layer (`backend/`)

- `backend/app.py`: Flask application serving the static frontend and REST API endpoints (`/identify`, `/detect_disease`, `/save_plant`, `/plants`, `/send_reminders`).
- `backend/modules.py`: SQLAlchemy ORM models (`User`, `ScannedPlant`, `Reminder`).
- **External AI Integrations**:
  - Species identification: Pl@ntNet Identify API (`/v2/identify/all`).
  - Disease diagnosis: Kindwise Crop.health (`agents.kindwise.com/crop_health/identification` trial endpoint or `crop.kindwise.com/api/v1/identification` when `CROP_HEALTH_API_KEY` is configured).
