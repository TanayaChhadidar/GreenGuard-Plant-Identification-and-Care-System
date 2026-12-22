# GreenGuard (Plant World) — Complete Supabase Setup & Walkthrough Guide

This guide covers **1) how to configure and run the project with Supabase**, and **2) a clear breakdown of everything built across the codebase**.

---

## Part 1: Step-by-Step Setup

### Step 1: Create a Supabase Project & Copy the Session Pooler URL

1. Sign in to [Supabase](https://supabase.com/dashboard) and create a new project (for example `greenguard`).
2. Wait ~1–2 minutes for PostgreSQL provisioning to complete.
3. Click **Connect** in the top bar → select **Session pooler** (port `5432`, IPv4 compatible for Windows and Render).
4. Copy the URI and replace `[YOUR-PASSWORD]` with your database password:
   ```text
   postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require
   ```

### Step 2: Initialize the Database Schema & Storage Buckets

You can initialize the 8 normalized PostgreSQL tables and 3 private Storage buckets in either of two ways:

- **Option A — Supabase SQL Editor (Fastest):**
  1. Open **SQL Editor** in your Supabase Dashboard.
  2. Paste the contents of [`docs/supabase_schema.sql`](docs/supabase_schema.sql) and click **Run**.
  3. This creates all 8 tables (`users`, `plants`, `care_guidelines`, `scanned_plants`, `saved_plants`, `disease_diagnosis`, `reminders`, `contact_messages`), indexes, constraints, private storage buckets (`plant-identifications`, `disease-diagnoses`, `user-profiles`), and Row Level Security policies.

- **Option B — Flask-Migrate (Alembic Migrations):**
  1. Ensure `DATABASE_URL` is set in `.env`.
  2. Run:
     ```powershell
     flask --app backend.app db upgrade
     ```
  3. Then run the storage bucket SQL at the bottom of [`docs/supabase_schema.sql`](docs/supabase_schema.sql) in the Supabase SQL Editor.

### Step 3: Get Supabase Storage API Credentials (Backend-Only)

1. In Supabase Dashboard, open **Project Settings → API** (or **API Keys**).
2. Copy:
   - **Project URL** → `SUPABASE_URL` (`https://<PROJECT_REF>.supabase.co`)
   - **`service_role` secret key** → `SUPABASE_SERVICE_ROLE_KEY`

> **Security Note:** Never put `SUPABASE_SERVICE_ROLE_KEY` or `DATABASE_URL` in frontend JavaScript (`js/*.js`) or commit `.env` to GitHub. They stay strictly on the Flask backend.

### Step 4: Configure Local `.env` & Run Locally

1. Create `.env` from [`.env.example`](.env.example):
   ```env
   DATABASE_URL=postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require
   SECRET_KEY=replace-with-a-random-64-char-secret
   SUPABASE_URL=https://<PROJECT_REF>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
   PLANTNET_API_KEY=your_plantnet_api_key
   CROP_HEALTH_API_KEY=
   FRONTEND_ORIGINS=https://sonalfulkar05.github.io,http://127.0.0.1:5000,http://localhost:5000
   ```
2. Install dependencies and start Flask:
   ```powershell
   python -m venv .venv
   .venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   python backend/app.py
   ```
3. Verify database connectivity:
   - Open `http://127.0.0.1:5000/health/db` → should return:
     `{"database": "connected", "dialect": "postgresql", "status": "ok"}`.

### Step 5: Run Automated Tests & Linter

```powershell
ruff check backend tests
pytest -v
```

To also run the live Supabase database connection test:
```powershell
$env:RUN_LIVE_SUPABASE_TESTS = "1"
pytest -v -k test_live_supabase_database_connection
```

### Step 6: Deploy Backend to Render & Frontend to GitHub Pages

1. **Render (Backend):**
   - Open your Render service (`greenguard-backend`) → **Environment** tab and set:
     - `DATABASE_URL` = your Supabase **Session Pooler** URI
     - `SECRET_KEY` = random secret string (auto-generated in Blueprint)
     - `SUPABASE_URL` = your Supabase project URL
     - `SUPABASE_SERVICE_ROLE_KEY` = your Supabase `service_role` key
     - `PLANTNET_API_KEY` = your Pl@ntNet API key
     - `FRONTEND_ORIGINS` = `https://sonalfulkar05.github.io,https://greenguard-backend-pdi3.onrender.com`
   - Redeploy / push to `main` and check `https://greenguard-backend-pdi3.onrender.com/health/db`.
2. **GitHub Pages (Frontend):**
   - Ensure **Settings → Pages → Source** is set to **GitHub Actions**.
   - [`js/api-config.js`](js/api-config.js) automatically points `https://sonalfulkar05.github.io/GreenGuard-Plant-Identification-and-Care-System/` to `https://greenguard-backend-pdi3.onrender.com`.

---

## Part 2: What Was Done Across the Entire Codebase

### 1. Database Connection & Pooling ([`backend/database.py`](backend/database.py))
- **What changed**: Added `build_database_uri()`, `build_engine_options()`, `check_database_connection()`, and `register_db_error_handlers()`.
- **Why**: Supabase uses PostgreSQL over TLS (`sslmode=require`) and a Session Pooler that drops idle connections. `pool_pre_ping=True` and `pool_recycle=300` ensure dead connections are refreshed automatically instead of throwing errors.
- **How it works**: Normalizes `postgres://` to `postgresql://`, enforces `sslmode=require` on remote PostgreSQL hosts, and catches `OperationalError` / `SQLAlchemyError` to return clean JSON `503`/`500` responses.

### 2. Normalized 3NF PostgreSQL Schema & Migrations ([`backend/modules.py`](backend/modules.py), [`migrations/`](migrations/versions/0001_initial_supabase_schema.py), [`docs/supabase_schema.sql`](docs/supabase_schema.sql))
- **What changed**: Replaced the minimal 3-model layout with 8 normalized tables:
  - `users` (accounts, Werkzeug hashed passwords, roles `user`/`botanist`/`admin`, timestamps)
  - `plants` (unique botanical species catalog)
  - `care_guidelines` (1-to-1 care details per species)
  - `scanned_plants` (user scan history linked to `users` and `plants`)
  - `saved_plants` (user's My Garden with `UNIQUE(user_id, plant_id)`)
  - `disease_diagnosis` (user crop/leaf diagnosis history and treatment recommendations)
  - `reminders` (watering/care tasks with `due_date`, `status`, `completed_at`)
  - `contact_messages` (Contact Us & newsletter inquiries)
- **Why**: Keeps species taxonomy in one place (`plants`) instead of duplicating it across every scan/garden row (3NF), adds indexes on foreign keys and filter columns, and configures `ON DELETE CASCADE` / `SET NULL` / `RESTRICT` safely.

### 3. Authentication & Role-Based Access ([`backend/auth.py`](backend/auth.py), [`backend/api_routes.py`](backend/api_routes.py))
- **What changed**: Added `/api/auth/register`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, and `/api/auth/profile-image`, plus `@auth_required` and `@admin_required` decorators.
- **Why**: Previously `js/auth.js` saved plain passwords in browser `localStorage`. Now passwords are hashed on the server with Werkzeug (`generate_password_hash` / `check_password_hash`), duplicate emails return `409 Conflict`, and every private endpoint validates ownership (`user_id == g.current_user.id`) or admin role (`role == 'admin'`).
- **Cross-origin design**: Uses both Flask-Login session cookies (`SameSite=None; Secure` in production) and signed `itsdangerous` Bearer tokens (`Authorization: Bearer <token>`) so login works reliably across GitHub Pages (`github.io`) and Render (`onrender.com`).

### 4. Supabase Private Storage ([`backend/storage.py`](backend/storage.py))
- **What changed**: Added `upload_image()`, `resolve_image_url()`, and `delete_image()` for 3 private buckets (`plant-identifications`, `disease-diagnoses`, `user-profiles`).
- **Why**: Cloud containers like Render have ephemeral disks that wipe `static/uploads/` on restart. Storing images in private Supabase buckets and saving only the object reference (`sb://<bucket>/<user>/<uuid>.jpg`) in PostgreSQL keeps images permanent and private via short-lived signed URLs (`expiresIn: 3600`).
- **Validation**: Restricts MIME types to JPEG/PNG/WEBP/HEIC/AVIF, enforces 10 MB (5 MB for profiles), generates UUID filenames, and cleans up temporary files in `finally:`.

### 5. Connected Features & Frontend Integration ([`js/`](js/))
- **[`js/api-config.js`](js/api-config.js)**: Added `getToken()`, `setSession()`, `clearSession()`, and `authFetch()` so all pages attach the signed Bearer token automatically.
- **[`js/auth.js`](js/auth.js)** (+ `register.html`, `signin.html`): Connects Create Account and Sign In forms to `/api/auth/register` and `/api/auth/login`.
- **[`js/identifier.js`](js/identifier.js)** & **[`js/results.js`](js/results.js)**: Sends authenticated `/identify` requests (persisting to `scanned_plants` + Supabase Storage) and saves/removes My Garden plants via `/api/garden`.
- **[`js/disease.js`](js/disease.js)**: Sends authenticated `/detect_disease` requests (persisting diagnoses + leaf images to `disease_diagnosis` + `disease-diagnoses` bucket).
- **[`js/garden.js`](js/garden.js)** (+ `garden.html`): Loads the logged-in user's saved plants from `/api/garden`, toggles `care_status` via `PATCH /api/garden/<id>`, deletes plants via `DELETE /api/garden/<id>`, and logs out via `/api/auth/logout`.
- **[`js/reminders.js`](js/reminders.js)** (+ `reminders.html`): Loads pending reminders from `/api/reminders`, creates via `POST /api/reminders`, and marks done via `PATCH /api/reminders/<id>`.
- **[`js/admin.js`](js/admin.js)** (+ `admin.html`): Loads live counts and registered users from `/api/admin/overview` (protected by `@admin_required`).
- **[`js/contact.js`](js/contact.js)** (+ `contact.html`): Submits inquiries to `POST /api/contact`.

### 6. Testing & Deployment ([`tests/test_api.py`](tests/test_api.py), [`render.yaml`](render.yaml))
- Expanded `tests/test_api.py` with tests for database URI/SSL helper, `/health/db`, registration/duplicate email/login/hashing, scan history, My Garden CRUD & cross-user isolation, disease diagnosis history, reminder buckets/CRUD, mocked Supabase Storage uploads & signed URLs, and admin RBAC.
- Updated `render.yaml` to remove the separate Render Postgres database and wire Supabase environment variables (`DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SECRET_KEY`, `FRONTEND_ORIGINS`).
