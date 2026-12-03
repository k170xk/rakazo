-- Forward-compatible migration: isolated non-staff accounts (e.g. App Review demo)
-- cannot access Evolve, company skills, company vault items, staff apps, or admin controls.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "isolated" BOOLEAN NOT NULL DEFAULT false;
