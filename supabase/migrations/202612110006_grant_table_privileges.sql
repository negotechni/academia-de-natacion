-- Migration 0006: Grant base table/sequence privileges to authenticated role (RLS enforces row & role access)

GRANT USAGE ON SCHEMA public TO anon, authenticated;

-- Grant table privileges to authenticated only; anon keeps zero direct table access.
-- All 13 tables have Row Level Security (RLS) enabled and role-scoped policies.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
