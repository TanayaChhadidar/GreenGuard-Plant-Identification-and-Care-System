# 🌿 GreenGuard (Plant World) – Plant Identification & Care System

**Identify. Diagnose. Nurture.**

GreenGuard (Plant World) is a web-based plant identification, disease detection, and garden care management application. It combines a responsive botanical UI with a Python Flask backend for AI species matching, plant health diagnosis, personal collection management, and care reminders.

---

## ✨ Features

- **AI Plant Identification** ([identifier.html](identifier.html) → [results.html](results.html)): Upload, drag-and-drop, or capture a plant photo via WebRTC camera to identify species using the Pl@ntNet API (`POST /identify`).
- **Plant Disease Detection** ([disease.html](disease.html)): Scan affected leaves or crops to diagnose diseases, view symptoms, biological/chemical treatments, and preventive care via Kindwise Crop.health (`POST /detect_disease`).
- **My Garden Collection** ([garden.html](garden.html)): Save identified plants and track plant care statuses.
- **Care Reminders** ([reminders.html](reminders.html)): Schedule watering, fertilization, rotation, and pest-control reminders, with email reminder support (`GET /send_reminders`).
- **Auth & Admin Views** ([signin.html](signin.html), [register.html](register.html), [admin.html](admin.html)): User registration/login flows and administrative dashboard views.

---

## 📁 Project Structure

```text
├── .github/workflows/       # CI checks & GitHub Pages deployment workflows
├── backend/                 # Flask API server & SQLAlchemy models
│   ├── app.py               # Flask routes (/identify, /detect_disease, /save_plant, /plants)
│   └── modules.py           # SQLAlchemy models (User, ScannedPlant, Reminder)
├── assets/                  # Plant preview and sample imagery
├── css/                     # Botanical design system & page stylesheets
├── docs/                    # Architecture and API reference docs
├── js/                      # Client-side logic for identifier, results, disease, garden, etc.
├── tests/                   # Automated pytest suite for backend endpoints
├── *.html                   # Frontend pages (index, identifier, results, disease, garden, etc.)
├── .env.example             # Sample environment variables
├── .eslintrc.json           # JavaScript linting rules
├── .gitignore               # Ignored local, env, cache, and upload files
├── .nojekyll                # Disables Jekyll processing on GitHub Pages
├── .prettierrc              # Code formatting configuration
├── CONTRIBUTING.md          # Branching, PR, and code style guidelines
├── LICENSE                  # MIT License
├── pyproject.toml           # Python linter/formatter & pytest configuration
└── requirements.txt         # Pinned Python dependencies
```

---

## 🚀 Getting Started

### Prerequisites

- Python 3.10+
- Optional: MySQL (defaults to local SQLite `plant_system.db` if `pymysql` / `DATABASE_URL` is not configured)

### Installation

1. Clone the repository and create a virtual environment:

   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .venv\Scripts\Activate.ps1
   # macOS / Linux:
   source .venv/bin/activate
   ```

2. Install dependencies:

   ```bash
   pip install -r requirements.txt
   ```

3. Create a `.env` file from `.env.example` and add your own API keys:

   ```bash
   cp .env.example .env
   ```

4. Start the Flask server:

   ```bash
   python backend/app.py
   ```

5. Open `http://127.0.0.1:5000/identifier.html` or `http://127.0.0.1:5000/disease.html` in your browser.

---

## 🌐 Hosting on GitHub Pages

The static frontend is configured to deploy automatically via [pages.yml](.github/workflows/pages.yml) on every push to `main`:

1. In your GitHub repository, open **Settings → Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Push to `main` (or run the **Deploy to GitHub Pages** workflow manually from the **Actions** tab).
4. Your site will be live at `https://sonalfulkar05.github.io/GreenGuard-Plant-Identification-and-Care-System/`.

> **Connecting a live Flask backend:** GitHub Pages serves static HTML/CSS/JS only. After deploying the backend below, open your Pages site once with `?api=https://your-backend-url` (for example `https://sonalfulkar05.github.io/GreenGuard-Plant-Identification-and-Care-System/identifier.html?api=https://greenguard-backend.onrender.com`) to save the backend URL in the browser.

---

## ☁️ Deploying the Flask Backend

The repository includes deployment configs for **Render** (`render.yaml`), **Railway / Heroku** (`Procfile`), and **Docker** (`Dockerfile`):

### Option A: Render (Free Tier via Blueprint)
1. Sign in to [Render](https://render.com) and click **New + → Blueprint**.
2. Connect `sonalfulkar05/GreenGuard-Plant-Identification-and-Care-System` (Render reads [render.yaml](render.yaml) automatically).
3. Enter your `PLANTNET_API_KEY` environment variable when prompted (leave `CROP_HEALTH_API_KEY` blank to use the Kindwise keyless trial endpoint).
4. Once live (for example `https://greenguard-backend.onrender.com`), verify `https://<your-service>.onrender.com/health` returns `{"status": "ok"}`.

### Option B: Railway / Procfile Host
1. Create a new project from the GitHub repository—Railway detects [Procfile](Procfile) (`gunicorn backend.app:app --bind 0.0.0.0:$PORT`).
2. Set `PLANTNET_API_KEY` and `FLASK_SECRET_KEY` in the service variables.

### Option C: Docker
```bash
docker build -t greenguard .
docker run -p 5000:5000 --env-file .env greenguard
```

---

## 🧪 Running Tests & Linters

```bash
pytest
ruff check backend tests
```

---

## 📚 Additional Documentation

- [System Architecture](docs/architecture.md)
- [Backend API Reference](docs/api.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
