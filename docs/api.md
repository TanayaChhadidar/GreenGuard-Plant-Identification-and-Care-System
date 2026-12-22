# Backend API Reference

Base URL (local): `http://127.0.0.1:5000`
Base URL (production): `https://greenguard-backend-pdi3.onrender.com`

Authenticated endpoints accept either a Flask-Login session cookie or an `Authorization: Bearer <token>` header returned by `/api/auth/register` and `/api/auth/login`.

## Health & Diagnostics

- `GET /health` — Returns `{"status": "ok"}` (`200`) for Render uptime checks.
- `GET /health/db` — Runs `SELECT 1` against Supabase PostgreSQL (`200` connected, `503` disconnected).

## Authentication (`/api/auth`)

- `POST /api/auth/register` — Body: `{ name, email, password, role }`. Validates inputs, hashes password with Werkzeug, rejects duplicate emails (`409`), returns `{ user, token }` (`201`).
- `POST /api/auth/login` — Body: `{ email, password, role? }`. Verifies credentials (`401`) and optional role (`403`), updates `last_login_at`, returns `{ user, token }` (`200`).
- `POST /api/auth/logout` — Clears Flask-Login session (`200`).
- `GET /api/auth/me` *(auth)* — Returns current user profile and signed avatar URL.
- `POST /api/auth/profile-image` *(auth)* — Uploads profile image (`multipart/form-data`, field `profile_image`) to private `user-profiles` bucket.

## Plant Identification & History

- `POST /identify` — `multipart/form-data` (`plant_image`). Calls Pl@ntNet API, uploads image to `plant-identifications` bucket, upserts species in `plants`, saves record in `scanned_plants` (linked to `user_id` if signed in), and returns `{ results, scan_id, plant_id, image_path, image_url }`.
- `GET /api/scans` *(auth)* — Lists the logged-in user's identification history with signed image URLs.

## My Garden (`/api/garden`)

- `GET /api/garden` *(auth)* — Lists the logged-in user's `saved_plants` joined with `plants` and `care_guidelines`.
- `POST /api/garden` *(auth)* — Saves a plant species to the user's garden (`201`, prevents duplicates).
- `PATCH /api/garden/<saved_id>` *(auth)* — Updates `care_status`, `nickname`, or `notes` (owner only).
- `DELETE /api/garden/<saved_id>` *(auth)* — Removes a plant from the user's garden (owner only).

## Disease Detection & History

- `POST /detect_disease` — `multipart/form-data` (`plant_image` or `image`). Calls Kindwise Crop.health, uploads image to `disease-diagnoses` bucket, persists top diagnosis in `disease_diagnosis`, and returns `{ crop_health, crops, results, diagnosis_id, image_url }`.
- `GET /api/diagnoses` *(auth)* — Lists the logged-in user's disease diagnosis history with signed image URLs.

## Care Reminders (`/api/reminders`)

- `GET /api/reminders` *(auth)* — Lists reminders with `bucket` (`overdue`, `today`, `upcoming`, `completed`) and summary counts.
- `POST /api/reminders` *(auth)* — Creates a reminder (`plant_name`, `reminder_type`, `due_date` `YYYY-MM-DD`, optional `saved_plant_id`).
- `PATCH /api/reminders/<reminder_id>` *(auth)* — Updates fields or marks `status: "Completed"` (owner only).
- `DELETE /api/reminders/<reminder_id>` *(auth)* — Deletes reminder (owner only).

## Contact & Admin

- `POST /api/contact` — Validates `{ name, email, topic, message }` and stores in `contact_messages`.
- `GET /api/admin/overview` *(admin)* — Returns live PostgreSQL counts and recent records across `users`, `scanned_plants`, `reminders`, `disease_diagnosis`, and `contact_messages`.
- `DELETE /api/admin/records/<record_type>/<record_id>` *(admin)* — Deletes a record of type `user`, `scanned_plant`, `saved_plant`, `reminder`, `diagnosis`, or `contact_message`.
