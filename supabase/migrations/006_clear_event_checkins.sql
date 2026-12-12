-- ============================================================
-- "Clear check-ins" on Event Detail, done in one place.
-- Deleting through the table API fails silently when RLS blocks it
-- (0 rows, no error). This function checks the caller is an admin,
-- deletes credits and the attempt log together, and returns the counts.
-- ============================================================

create or replace function public.clear_event_checkins(p_event_id uuid)
returns json
language plpgsql security definer set search_path = public as $$
declare
  n_credits int;
  n_attempts int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can clear check-ins';
  end if;

  delete from public.attendance_credits where event_id = p_event_id;
  get diagnostics n_credits = row_count;

  delete from public.attendance_events where event_id = p_event_id;
  get diagnostics n_attempts = row_count;

  return json_build_object('credits', n_credits, 'attempts', n_attempts);
end;
$$;

revoke execute on function public.clear_event_checkins(uuid) from public, anon;
grant execute on function public.clear_event_checkins(uuid) to authenticated;
