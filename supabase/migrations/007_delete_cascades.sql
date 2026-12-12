-- ============================================================
-- Let admins delete events and users.
-- Deleting an event or user now also deletes its check-ins and
-- attempt-log rows (badges already cascaded with their user).
-- Cascades run regardless of RLS, so one delete cleans up fully.
-- ============================================================

alter table public.attendance_credits
  drop constraint if exists attendance_credits_event_id_fkey,
  add constraint attendance_credits_event_id_fkey
    foreign key (event_id) references public.events(id) on delete cascade,
  drop constraint if exists attendance_credits_user_id_fkey,
  add constraint attendance_credits_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade;

alter table public.attendance_events
  drop constraint if exists attendance_events_event_id_fkey,
  add constraint attendance_events_event_id_fkey
    foreign key (event_id) references public.events(id) on delete cascade,
  drop constraint if exists attendance_events_user_id_fkey,
  add constraint attendance_events_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade;
