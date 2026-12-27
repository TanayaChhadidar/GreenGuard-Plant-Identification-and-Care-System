-- GreenGuard (Plant World) — Supabase PostgreSQL Schema & Storage Setup
-- Normalized to 3NF with foreign keys, indexes, constraints, and safe deletion rules.

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    phone VARCHAR(30),
    password VARCHAR(255) NOT NULL,
    role VARCHAR(30) NOT NULL DEFAULT 'user',
    profile_image_path TEXT,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent upgrade path if users existed before adding phone, credits, and status
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(30);
ALTER TABLE users ADD COLUMN IF NOT EXISTS account_status VARCHAR(20) NOT NULL DEFAULT 'active';
ALTER TABLE users ADD COLUMN IF NOT EXISTS weekly_credit_limit INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS credits_remaining INTEGER NOT NULL DEFAULT 10;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_credits INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS next_credit_reset_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS ix_users_account_status ON users (account_status);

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
    scanned_plant_id INTEGER REFERENCES scanned_plants(id) ON DELETE SET NULL,
    nickname VARCHAR(120),
    care_status VARCHAR(50) NOT NULL DEFAULT 'Healthy',
    confidence DOUBLE PRECISION,
    identification_details TEXT,
    notes TEXT,
    image_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_saved_plants_user_scan UNIQUE (user_id, scanned_plant_id)
);

-- Idempotent upgrade path if saved_plants existed before migration 0002
ALTER TABLE saved_plants ADD COLUMN IF NOT EXISTS scanned_plant_id INTEGER REFERENCES scanned_plants(id) ON DELETE SET NULL;
ALTER TABLE saved_plants ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION;
ALTER TABLE saved_plants ADD COLUMN IF NOT EXISTS identification_details TEXT;

CREATE INDEX IF NOT EXISTS ix_saved_plants_user_id ON saved_plants (user_id);
CREATE INDEX IF NOT EXISTS ix_saved_plants_plant_id ON saved_plants (plant_id);
CREATE INDEX IF NOT EXISTS ix_saved_plants_scanned_plant_id ON saved_plants (scanned_plant_id);

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_saved_plants_user_plant'
          AND conrelid = 'public.saved_plants'::regclass
    ) THEN
        ALTER TABLE saved_plants DROP CONSTRAINT uq_saved_plants_user_plant;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_saved_plants_user_scan'
          AND conrelid = 'public.saved_plants'::regclass
    ) THEN
        ALTER TABLE saved_plants ADD CONSTRAINT uq_saved_plants_user_scan UNIQUE (user_id, scanned_plant_id);
    END IF;
END $$;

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
    causes TEXT,
    treatment_organic TEXT,
    treatment_chemical TEXT,
    preventive_measures TEXT,
    image_path TEXT,
    is_saved BOOLEAN NOT NULL DEFAULT FALSE,
    saved_at TIMESTAMPTZ,
    diagnosed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Idempotent upgrade path if disease_diagnosis existed before migration 0002
ALTER TABLE disease_diagnosis ADD COLUMN IF NOT EXISTS causes TEXT;
ALTER TABLE disease_diagnosis ADD COLUMN IF NOT EXISTS is_saved BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE disease_diagnosis ADD COLUMN IF NOT EXISTS saved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_user_id ON disease_diagnosis (user_id);
CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_saved_plant_id ON disease_diagnosis (saved_plant_id);
CREATE INDEX IF NOT EXISTS ix_disease_diagnosis_is_saved ON disease_diagnosis (is_saved);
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

ALTER TABLE reminders ADD COLUMN IF NOT EXISTS saved_plant_id INTEGER REFERENCES saved_plants(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS ix_reminders_user_id ON reminders (user_id);
CREATE INDEX IF NOT EXISTS ix_reminders_saved_plant_id ON reminders (saved_plant_id);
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

ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS admin_notes TEXT;
ALTER TABLE contact_messages ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS ix_contact_messages_email ON contact_messages (email);
CREATE INDEX IF NOT EXISTS ix_contact_messages_created_at ON contact_messages (created_at DESC);

CREATE TABLE IF NOT EXISTS system_settings (
    id INTEGER PRIMARY KEY,
    default_weekly_credits INTEGER NOT NULL DEFAULT 10,
    maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
    maintenance_message TEXT NOT NULL DEFAULT 'GreenGuard is undergoing scheduled maintenance. Please check back shortly.',
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO system_settings (id, default_weekly_credits, maintenance_mode)
VALUES (1, 10, FALSE)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS credit_transactions (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(30) NOT NULL,
    service VARCHAR(30) NOT NULL DEFAULT 'system',
    amount INTEGER NOT NULL,
    source_bucket VARCHAR(20) NOT NULL DEFAULT 'base',
    balance_after INTEGER NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'completed',
    reservation_key VARCHAR(64) UNIQUE,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_credit_transactions_user_id ON credit_transactions (user_id);
CREATE INDEX IF NOT EXISTS ix_credit_transactions_action ON credit_transactions (action);
CREATE INDEX IF NOT EXISTS ix_credit_transactions_status ON credit_transactions (status);
CREATE INDEX IF NOT EXISTS ix_credit_transactions_created_at ON credit_transactions (created_at DESC);

CREATE TABLE IF NOT EXISTS api_usage_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    endpoint VARCHAR(50) NOT NULL,
    provider VARCHAR(40) NOT NULL,
    http_status INTEGER NOT NULL,
    success BOOLEAN NOT NULL DEFAULT FALSE,
    credit_deducted BOOLEAN NOT NULL DEFAULT FALSE,
    latency_ms INTEGER,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_api_usage_logs_user_id ON api_usage_logs (user_id);
CREATE INDEX IF NOT EXISTS ix_api_usage_logs_endpoint ON api_usage_logs (endpoint);
CREATE INDEX IF NOT EXISTS ix_api_usage_logs_success ON api_usage_logs (success);
CREATE INDEX IF NOT EXISTS ix_api_usage_logs_created_at ON api_usage_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS announcements (
    id SERIAL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    level VARCHAR(20) NOT NULL DEFAULT 'info',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_announcements_is_active ON announcements (is_active);
CREATE INDEX IF NOT EXISTS ix_announcements_created_at ON announcements (created_at DESC);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id SERIAL PRIMARY KEY,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(80) NOT NULL,
    target_type VARCHAR(50) NOT NULL,
    target_id VARCHAR(64),
    details TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_admin_audit_logs_admin_id ON admin_audit_logs (admin_id);
CREATE INDEX IF NOT EXISTS ix_admin_audit_logs_action ON admin_audit_logs (action);
CREATE INDEX IF NOT EXISTS ix_admin_audit_logs_created_at ON admin_audit_logs (created_at DESC);

-- Application table Row-Level Security (Flask backend connects as postgres / service_role)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_guidelines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scanned_plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_plants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disease_diagnosis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_usage_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_system_settings" ON public.system_settings;
CREATE POLICY "service_role_all_system_settings" ON public.system_settings FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_credit_transactions" ON public.credit_transactions;
CREATE POLICY "service_role_all_credit_transactions" ON public.credit_transactions FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_api_usage_logs" ON public.api_usage_logs;
CREATE POLICY "service_role_all_api_usage_logs" ON public.api_usage_logs FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_announcements" ON public.announcements;
CREATE POLICY "service_role_all_announcements" ON public.announcements FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_admin_audit_logs" ON public.admin_audit_logs;
CREATE POLICY "service_role_all_admin_audit_logs" ON public.admin_audit_logs FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Weekly Identification Credits Reset Function & Supabase pg_cron Schedule
-- Resets every Monday at 12:00 AM IST (Asia/Kolkata = UTC+05:30, i.e. Sunday 18:30 UTC)
CREATE OR REPLACE FUNCTION public.next_monday_ist_utc(reference_ts TIMESTAMPTZ DEFAULT NOW())
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
AS $$
    SELECT (
        (
            date_trunc('week', reference_ts AT TIME ZONE 'Asia/Kolkata')
            + INTERVAL '7 days'
        ) AT TIME ZONE 'Asia/Kolkata'
    );
$$;

CREATE OR REPLACE FUNCTION public.reset_weekly_identification_credits()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_default_limit INTEGER := 10;
    v_next_reset TIMESTAMPTZ;
    v_updated INTEGER := 0;
    rec RECORD;
    v_target_limit INTEGER;
BEGIN
    SELECT COALESCE(default_weekly_credits, 10)
    INTO v_default_limit
    FROM public.system_settings
    WHERE id = 1;

    v_next_reset := public.next_monday_ist_utc(NOW());

    FOR rec IN
        SELECT id, weekly_credit_limit, credits_remaining, bonus_credits
        FROM public.users
    LOOP
        v_target_limit := COALESCE(rec.weekly_credit_limit, v_default_limit);
        UPDATE public.users
        SET credits_remaining = v_target_limit,
            bonus_credits = 0,
            next_credit_reset_at = v_next_reset,
            updated_at = NOW()
        WHERE id = rec.id;

        INSERT INTO public.credit_transactions (
            user_id, action, service, amount, source_bucket,
            balance_after, status, reason, created_at
        )
        VALUES (
            rec.id,
            'weekly_reset',
            'system',
            v_target_limit - COALESCE(rec.credits_remaining, 0),
            'base',
            v_target_limit,
            'completed',
            'Scheduled Monday 12:00 AM IST weekly reset (unused and bonus credits expired)',
            NOW()
        );
        v_updated := v_updated + 1;
    END LOOP;

    RETURN v_updated;
END;
$$;

-- Schedule via pg_cron if pg_cron extension is enabled in Supabase (Dashboard -> Database -> Extensions)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'greenguard-weekly-credits-reset';

        PERFORM cron.schedule(
            'greenguard-weekly-credits-reset',
            '30 18 * * 0',
            'SELECT public.reset_weekly_identification_credits();'
        );
    END IF;
EXCEPTION
    WHEN insufficient_privilege OR undefined_table THEN
        RAISE NOTICE 'Skipped pg_cron schedule: enable pg_cron extension and run cron.schedule for 30 18 * * 0 manually if needed.';
END $$;

DROP POLICY IF EXISTS "service_role_all_users" ON public.users;
CREATE POLICY "service_role_all_users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_plants" ON public.plants;
CREATE POLICY "service_role_all_plants" ON public.plants FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_care_guidelines" ON public.care_guidelines;
CREATE POLICY "service_role_all_care_guidelines" ON public.care_guidelines FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_scanned_plants" ON public.scanned_plants;
CREATE POLICY "service_role_all_scanned_plants" ON public.scanned_plants FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_saved_plants" ON public.saved_plants;
CREATE POLICY "service_role_all_saved_plants" ON public.saved_plants FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_disease_diagnosis" ON public.disease_diagnosis;
CREATE POLICY "service_role_all_disease_diagnosis" ON public.disease_diagnosis FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_reminders" ON public.reminders;
CREATE POLICY "service_role_all_reminders" ON public.reminders FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_contact_messages" ON public.contact_messages;
CREATE POLICY "service_role_all_contact_messages" ON public.contact_messages FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Private Supabase Storage buckets (accessed via backend service_role + signed URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    ('plant-identifications', 'plant-identifications', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif']),
    ('disease-diagnoses', 'disease-diagnoses', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif']),
    ('user-profiles', 'user-profiles', FALSE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

-- Supabase manages storage.objects ownership (supabase_storage_admin) and enables RLS by default.
-- Do NOT run ALTER TABLE storage.objects here. Apply restrictive client guard if current role owns storage.objects.
DO $$
BEGIN
    DROP POLICY IF EXISTS "Deny anon reads on GreenGuard private buckets" ON storage.objects;
    DROP POLICY IF EXISTS "Restrict client access on GreenGuard private buckets" ON storage.objects;
    CREATE POLICY "Restrict client access on GreenGuard private buckets"
        ON storage.objects
        AS RESTRICTIVE
        FOR ALL
        TO anon, authenticated
        USING (bucket_id NOT IN ('plant-identifications', 'disease-diagnoses', 'user-profiles'))
        WITH CHECK (bucket_id NOT IN ('plant-identifications', 'disease-diagnoses', 'user-profiles'));
EXCEPTION
    WHEN insufficient_privilege THEN
        RAISE NOTICE 'Skipped storage.objects policy change: Supabase manages storage.objects ownership; private buckets (public=false) already block anon/authenticated reads and service_role uses signed URLs.';
END $$;
