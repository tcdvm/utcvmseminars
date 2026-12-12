-- ============================================================
-- Simplify the kiosk: one page per event, card or NetID check-in.
--   * drop per-reader tracking and the QR fallback
--   * allow 'netid' as a check-in method
--   * mark users created at the kiosk so admins can review them
--   * let the (logged-out) kiosk read names of who has checked in
-- Requires 003_users_netid.sql. Dropped data cannot be recovered.
-- ============================================================

-- ── Readers and QR ───────────────────────────────────────────
alter table public.attendance_events drop column if exists reader_id;
drop table if exists public.event_readers;
drop table if exists public.readers;
alter table public.events drop column if exists qr_enabled;

-- ── Check-in methods ('qr' kept so past rows stay valid) ─────
alter table public.attendance_events
  drop constraint if exists attendance_events_method_check,
  add constraint attendance_events_method_check
    check (method in ('nfc', 'netid', 'qr'));

alter table public.attendance_credits
  drop constraint if exists attendance_credits_credited_method_check,
  add constraint attendance_credits_credited_method_check
    check (credited_method in ('nfc', 'netid', 'qr'));

-- ── Users created at the kiosk ───────────────────────────────
alter table public.users
  add column if not exists added_at_kiosk boolean not null default false;

-- ── Names for the kiosk's check-in list ──────────────────────
-- The users table is admin-only under RLS, so a logged-out kiosk can't
-- join to it. This returns just names and times for one event.
create or replace function public.event_checkins(p_event_id uuid)
returns table (id uuid, full_name text, credited_method text, credited_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, u.full_name, c.credited_method, c.credited_at
  from public.attendance_credits c
  join public.users u on u.id = c.user_id
  where c.event_id = p_event_id
  order by c.credited_at desc;
$$;

grant execute on function public.event_checkins(uuid) to anon, authenticated;
