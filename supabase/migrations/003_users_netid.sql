-- ============================================================
-- Add NetID to users, so card imports can match people by NetID.
-- Stored lower-case; null for users added by hand without one.
-- ============================================================

alter table public.users add column if not exists netid text unique;
