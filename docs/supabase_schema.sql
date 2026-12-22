-- GreenGuard (Plant World) — Supabase PostgreSQL Schema & Storage Setup
-- Normalized to 3NF with foreign keys, indexes, constraints, and safe deletion rules.

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role VARCHAR(30) NOT NULL DEFAULT 'user',
    profile_image_path TEXT,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_users_email ON users (email);
CREATE INDEX IF NOT EXISTS ix_users_role ON users (role);

CREATE TABLE IF NOT EXISTS plants (
    id SERIAL PRIMARY KEY,
    scientific_name VARCHAR(255) NOT NULL UNIQUE,
    common_name VARCHAR(255),
    family VARCHAR(255),
    genus VARCHAR(255),
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_plants_scientific_name ON plants (scientific_name);

CREATE TABLE IF NOT EXISTS care_guidelines (
    id SERIAL PRIMARY KEY,
    plant_id INTEGER NOT NULL UNIQUE REFERENCES plants(id) ON DELETE CASCADE,
    watering_frequency VARCHAR(120),
    sunlight VARCHAR(120),
    soil_type VARCHAR(120),
    humidity VARCHAR(120),
    temperature_range VARCHAR(120),
    fertilizing_schedule VARCHAR(120),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_care_guidelines_plant_id ON care_guidelines (plant_id);

CREATE TABLE IF NOT EXISTS scanned_plants (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    plant_id INTEGER REFERENCES plants(id) ON DELETE SET NULL,
    common_name VARCHAR(255),
    scientific_name VARCHAR(255) NOT NULL,
    family VARCHAR(255),
    genus VARCHAR(255),
    confidence DOUBLE PRECISION,
    image_path TEXT,
    identified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_scanned_plants_user_id ON scanned_plants (user_id);
CREATE INDEX IF NOT EXISTS ix_scanned_plants_plant_id ON scanned_plants (plant_id);
CREATE INDEX IF NOT EXISTS ix_scanned_plants_scientific_name ON scanned_plants (scientific_name);
CREATE INDEX IF NOT EXISTS ix_scanned_plants_identified_at ON scanned_plants (identified_at DESC);

CREATE TABLE IF NOT EXISTS saved_plants (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plant_id INTEGER NOT NULL REFERENCES plants(id) ON DELETE RESTRICT,
    nickname VARCHAR(120),
    care_status VARCHAR(50) NOT NULL DEFAULT 'Healthy',
    notes TEXT,
    image_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_saved_plants_user_plant UNIQUE (user_id, plant_id)
);

CREATE INDEX IF NOT EXISTS ix_saved_plants_user_id ON saved_plants (user_id);
CREATE INDEX IF NOT EXISTS ix_saved_plants_plant_id ON saved_plants (plant_id);

CREATE TABLE IF NOT EXISTS disease_diagnosis (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    saved_plant_id INTEGER REFERENCES saved_plants(id) ON DELETE SET NULL,
    crop_name VARCHAR(150),
    crop_health VARCHAR(30) NOT NULL DEFAULT 'unknown',
    disease_name VARCHAR(255) NOT NULL,
    scientific_name VARCHAR(255),
    pathogen_type VARCHAR(100),
    confidence DOUBLE PRECISION,
    risk_level VARCHAR(30),
    symptoms TEXT,
    treatment_organic TEXT,
    treatment_chemical TEXT,
    preventive_measures TEXT,
    image_path TEXT,
    diagnosed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_user_id ON disease_diagnosis (user_id);
CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_saved_plant_id ON disease_diagnosis (saved_plant_id);
CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_diagnosed_at ON disease_diagnosis (diagnosed_at DESC);

CREATE TABLE IF NOT EXISTS reminders (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    saved_plant_id INTEGER REFERENCES saved_plants(id) ON DELETE SET NULL,
    plant_name VARCHAR(100) NOT NULL,
    reminder_type VARCHAR(50) NOT NULL,
    due_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Pending',
    completed_at TIMESTAMPTZ,
    email_sent BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_reminders_user_id ON reminders (user_id);
CREATE INDEX IF NOT EXISTS ix_reminders_due_date ON reminders (due_date);
CREATE INDEX IF NOT EXISTS ix_reminders_user_status_due ON reminders (user_id, status, due_date);

CREATE TABLE IF NOT EXISTS contact_messages (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL,
    topic VARCHAR(80),
    message TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'New',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_contact_messages_email ON contact_messages (email);
CREATE INDEX IF NOT EXISTS ix_contact_messages_created_at ON contact_messages (created_at DESC);

-- Private Supabase Storage buckets (accessed via backend service_role + signed URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('plant-identifications', 'plant-identifications', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif']),
    ('disease-diagnoses', 'disease-diagnoses', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif']),
    ('user-profiles', 'user-profiles', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- RLS policy: keep buckets private from anonymous/public client reads; Flask backend uses service_role key
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Deny anon reads on GreenGuard private buckets" ON storage.objects;
CREATE POLICY "Deny anon reads on GreenGuard private buckets"
    ON storage.objects
    FOR SELECT
    TO anon, authenticated
    USING (bucket_id NOT IN ('plant-identifications', 'disease-diagnoses', 'user-profiles'));
