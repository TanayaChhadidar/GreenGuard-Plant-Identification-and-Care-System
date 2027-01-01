# 🌿 GreenGuard (Plant World) – Plant Identification & Care System

**Identify. Diagnose. Nurture.**

GreenGuard (Plant World) is a full-stack plant identification, crop disease detection, and garden care management web application backed by **Flask**, **Supabase PostgreSQL**, and **Supabase Storage**.

---

## ✨ Features

- **User Authentication & Profile** ([register.html](register.html), [signin.html](signin.html), [profile.html](profile.html)): Secure Werkzeug password hashing, Flask-Login sessions, signed Bearer tokens, forgot/change password flows, and profile management (`/api/auth/profile`).
- **Plant Identification** ([identifier.html](identifier.html) → [results.html](results.html)): Upload or capture a plant photo via WebRTC camera to identify species via Pl@ntNet (`POST /identify`), with weekly Identification Credits and append-or-new-card saving for duplicate species.
- **My Garden Collection** ([garden.html](garden.html)): Save identified plants, search and filter by care status (`Healthy` / `Water due today`), view species care guidelines, and remove entries (`/api/garden`).
- **Plant Disease Detection** ([disease.html](disease.html)): Scan affected leaves or crops via Kindwise Crop.health (`POST /detect_disease`), storing diagnosis history and treatment guidance in Supabase.
- **Care Reminders** ([reminders.html](reminders.html)): Full CRUD reminders categorized by Overdue, Today, and Upcoming (`/api/reminders`), plus scheduled reminder processing (`GET /send_reminders`).
- **Admin Dashboard** ([admin.html](admin.html)): Admin-only overview of live PostgreSQL users, scans, reminders, diagnoses, and contact messages (`/api/admin/overview`).

---

## 📁 Project Structure

```text
├── .github/workflows/       # CI checks (Ruff + pytest) & GitHub Pages deployment
├── backend/                 # Flask API server, DB helpers, auth, storage, models
│   ├── api_routes.py        # Blueprint routes (/api/auth, /api/garden, /api/reminders, /api/admin)
│   ├── app.py               # Flask app entry, CORS, /identify, /detect_disease, /health
│   ├── auth.py              # Password hashing, signed tokens, @auth_required, @admin_required
│   ├── database.py          # Supabase PostgreSQL Session Pooler URI, SSL, error handlers
│   ├── modules.py           # 8 normalized SQLAlchemy models (3NF)
│   └── storage.py           # Supabase Storage private bucket uploads & signed URLs
├── migrations/              # Flask-Migrate / Alembic database migrations
├── assets/                  # Plant preview and sample imagery
├── css/                     # Botanical design system & page stylesheets
├── docs/                    # Architecture, API reference, and supabase_schema.sql
├── js/                      # Frontend modules connected to Flask + Supabase APIs
├── tests/                   # Automated pytest suite
├── .env.example             # Environment variable template
├── render.yaml              # Render Blueprint (Flask + Gunicorn + Supabase env vars)
├── requirements.txt         # Direct Python dependencies
├── requirements.lock        # Fully locked transitive dependency versions
└── docs/SETUP.md            # Step-by-step Supabase setup & full codebase walkthrough
```

---

## 🗄️ Database Schema (Supabase PostgreSQL, 3NF)

1. `users` — user accounts, hashed passwords, roles, profile image path, login timestamps.
2. `plants` — unique botanical species catalog (`scientific_name`, `common_name`, `family`, `genus`).
3. `care_guidelines` — species maintenance instructions (`1:1` with `plants`, `ON DELETE CASCADE`).
4. `scanned_plants` — plant identification history linked to `users` and `plants`.
5. `saved_plants` — personal My Garden collection (`UNIQUE(user_id, plant_id)`).
6. `disease_diagnosis` — crop/leaf disease detection history and treatment recommendations.
7. `reminders` — plant care tasks with `due_date`, `status`, and completion tracking.
8. `contact_messages` — inquiries and feedback submitted from Contact Us.

Full SQL DDL and private Storage bucket policies are provided in [docs/supabase_schema.sql](docs/supabase_schema.sql).

---

## 🚀 Quick Start (Local & Cloud)

1. **Install dependencies:**
   ```bash
   python -m venv .venv
   # Windows PowerShell: .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
2. **Configure `.env`** from [`.env.example`](.env.example) using your **Supabase Session Pooler** `DATABASE_URL` (port `5432`, `sslmode=require`), `SECRET_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `PLANTNET_API_KEY`.
3. **Initialize Supabase tables & buckets:**
   - Run [docs/supabase_schema.sql](docs/supabase_schema.sql) in the Supabase SQL Editor, **or** run `flask --app backend.app db upgrade` for tables + the bucket SQL snippet.
4. **Run locally:**
   ```bash
   python backend/app.py
   ```
   Check `http://127.0.0.1:5000/health/db` to confirm PostgreSQL connectivity.

For detailed setup, Render deployment, and troubleshooting instructions, see **[docs/SETUP.md](docs/SETUP.md)**.

---

## 🧪 Running Tests & Linters

```bash
ruff check backend tests
pytest -v
```

---

## 📚 Additional Documentation

- [Complete Setup & Code Walkthrough](docs/SETUP.md)
- [Supabase SQL Schema & Bucket Policies](docs/supabase_schema.sql)
- [System Architecture](docs/architecture.md)
- [Backend API Reference](docs/api.md)
- [Contributing Guide](CONTRIBUTING.md)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
