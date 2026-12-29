# System Architecture

GreenGuard (Plant World) runs with a static frontend deployed on **GitHub Pages**, a **Flask** REST API deployed on **Render**, and **Supabase** providing **PostgreSQL** persistence and **Private Storage** buckets.

## Architecture Overview

```text
Browser (GitHub Pages: sonalfulkar05.github.io)
   │  HTTPS + Bearer Token / Session Cookie
   ▼
Flask + Gunicorn Backend (Render: greenguard-backend-pdi3.onrender.com)
   ├──▶ Pl@ntNet v2 API (Species Identification)
   ├──▶ Kindwise Crop.health API (Disease Diagnosis)
   ├──▶ Supabase PostgreSQL (Session Pooler + SSL via SQLAlchemy)
   └──▶ Supabase Storage (Private Buckets + Signed URLs)
```

## Backend Modules (`backend/`)

- `backend/app.py`: Application entry point, CORS configuration, `/identify`, `/detect_disease`, `/health`, `/health/db`, legacy `/save_plant` & `/plants`, and blueprint registration.
- `backend/database.py`: Builds Supabase PostgreSQL URIs (`sslmode=require`), configures connection pooling (`pool_pre_ping=True`, `pool_recycle=300`), and registers SQLAlchemy error handlers.
- `backend/modules.py`: 8 normalized (3NF) SQLAlchemy models (`User`, `Plant`, `CareGuideline`, `ScannedPlant`, `SavedPlant`, `DiseaseDiagnosis`, `Reminder`, `ContactMessage`).
- `backend/auth.py`: Werkzeug password hashing, `itsdangerous` signed Bearer tokens, Flask-Login session integration, `@auth_required`, and `@admin_required`.
- `backend/storage.py`: Validates uploaded image types/sizes, uploads to Supabase private buckets (`plant-identifications`, `disease-diagnoses`, `user-profiles`) using the backend-only `service_role` key, and generates signed read URLs.
- `backend/api_routes.py`: Modular `/api/*` Blueprint routes for Auth (register, login, forgot/change password, profile), My Garden (CRUD, duplicate append), Scans, Diagnoses, Care Guidelines, Reminders, Contact, and Admin (overview, credit controls, monitoring, audit logs).

## Frontend Pages

- `signin.html`, `register.html`: Authentication with phone capture, forgot-password recovery, and session token persistence.
- `garden.html`, `plant-details.html`, `profile.html`: Garden collection with search/status filtering, detailed care views, and user profile management.
- `identifier.html`, `results.html`, `disease.html`, `disease-details.html`: Species identification and disease diagnosis with duplicate-card append prompts and credit tracking.
- `admin.html`: Admin console with live KPIs, charts, credit adjustments, user status controls, and audit monitoring.
