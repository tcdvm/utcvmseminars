-- ============================================================
-- Easier testing:
--   * events.always_open skips the check-in time window, so one
--     permanent test event can be reused
--   * admins may delete check-in log rows ("Clear check-ins")
-- ============================================================

alter table public.events
  add column if not exists always_open boolean not null default false;

drop policy if exists "admin delete attendance_events" on public.attendance_events;
create policy "admin delete attendance_events" on public.attendance_events
  for delete using (public.is_admin());
