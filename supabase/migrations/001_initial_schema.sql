-- ============================================================
-- Friday Seminar Attendance — Initial Schema
-- ============================================================

-- Enable UUID extension (available by default in Supabase)
create extension if not exists "pgcrypto";

-- ── users ─────────────────────────────────────────────────────
-- Standalone user registry; auth_id links to auth.users when they sign in
create table if not exists public.users (
  id         uuid primary key default gen_random_uuid(),
  full_name  text        not null,
  email      text        not null unique,
  role       text        not null default 'attendee'
               check (role in ('attendee', 'admin')),
  active     boolean     not null default true,
  auth_id    uuid        unique,          -- set when they first sign in via Supabase Auth
  created_at timestamptz not null default now()
);

-- ── badge_assignments ─────────────────────────────────────────
create table if not exists public.badge_assignments (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid        not null references public.users(id) on delete cascade,
  uid        text        not null unique,
  active     boolean     not null default true,
  created_at timestamptz not null default now()
);
create index badge_assignments_uid_idx on public.badge_assignments(uid);

-- ── events ───────────────────────────────────────────────────
create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text        not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  location    text,
  active      boolean     not null default true,
  qr_enabled  boolean     not null default true,
  created_at  timestamptz not null default now()
);

-- ── readers ───────────────────────────────────────────────────
create table if not exists public.readers (
  id         uuid primary key default gen_random_uuid(),
  label      text    not null,
  kiosk_name text,
  location   text,
  active     boolean not null default true
);

-- ── event_readers ─────────────────────────────────────────────
create table if not exists public.event_readers (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references public.events(id) on delete cascade,
  reader_id uuid not null references public.readers(id) on delete cascade,
  unique(event_id, reader_id)
);

-- ── attendance_events (raw audit log) ────────────────────────
create table if not exists public.attendance_events (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid        references public.events(id),
  user_id    uuid        references public.users(id),
  badge_uid  text,
  reader_id  uuid        references public.readers(id),
  method     text        not null check (method in ('nfc', 'qr')),
  status     text        not null check (status in (
               'accepted', 'duplicate', 'unknown_badge',
               'invalid_token', 'outside_window', 'error')),
  created_at timestamptz not null default now(),
  metadata   jsonb
);
create index attendance_events_event_idx on public.attendance_events(event_id);
create index attendance_events_user_idx  on public.attendance_events(user_id);

-- ── attendance_credits (one credit per user per event) ───────
create table if not exists public.attendance_credits (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid        not null references public.events(id),
  user_id         uuid        not null references public.users(id),
  credited_method text        not null check (credited_method in ('nfc', 'qr')),
  credited_at     timestamptz not null default now(),
  unique(event_id, user_id)
);
create index attendance_credits_event_idx on public.attendance_credits(event_id);

-- ============================================================
-- Row Level Security
-- ============================================================

alter table public.users               enable row level security;
alter table public.badge_assignments   enable row level security;
alter table public.events              enable row level security;
alter table public.readers             enable row level security;
alter table public.event_readers       enable row level security;
alter table public.attendance_events   enable row level security;
alter table public.attendance_credits  enable row level security;

-- Helper function: is the calling user an admin?
create or replace function public.is_admin()
returns boolean language sql security definer as $$
  select exists (
    select 1 from public.users
    where auth_id = auth.uid() and role = 'admin' and active = true
  );
$$;

-- users: admins see all; users see themselves
create policy "admin read users" on public.users for select using (public.is_admin());
create policy "admin write users" on public.users for all using (public.is_admin());
create policy "self read" on public.users for select using (auth_id = auth.uid());

-- badge_assignments: admins only
create policy "admin badge_assignments" on public.badge_assignments for all using (public.is_admin());

-- events: public read; admin write
create policy "public read events" on public.events for select using (true);
create policy "admin write events" on public.events for all using (public.is_admin());

-- readers: admins only
create policy "admin readers" on public.readers for all using (public.is_admin());

-- event_readers: public read; admin write
create policy "public read event_readers" on public.event_readers for select using (true);
create policy "admin write event_readers" on public.event_readers for all using (public.is_admin());

-- attendance_events: admins see all; users see their own
create policy "admin read attendance_events" on public.attendance_events for select using (public.is_admin());
create policy "user read own attendance_events" on public.attendance_events for select
  using (user_id in (select id from public.users where auth_id = auth.uid()));

-- attendance_credits: public read (for dashboard); admin full access
create policy "public read attendance_credits" on public.attendance_credits for select using (true);
create policy "admin write attendance_credits" on public.attendance_credits for all using (public.is_admin());

-- ============================================================
-- Auth trigger: link auth.users → public.users on first sign-in
-- ============================================================

create or replace function public.handle_auth_user_signin()
returns trigger language plpgsql security definer as $$
begin
  -- Try to match by email and backfill auth_id
  update public.users
  set auth_id = new.id
  where email = new.email and auth_id is null;

  -- If no match, create a new public.users row for the auth user
  insert into public.users (auth_id, email, full_name, role)
  select new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    'attendee'
  where not exists (select 1 from public.users where email = new.email);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_auth_user_signin();

-- ============================================================
-- Seed: default admin (update email/password in Supabase dashboard)
-- ============================================================
-- NOTE: Create your first admin user via Supabase Auth dashboard,
-- then INSERT a row here with their auth_id:
--
-- insert into public.users (full_name, email, role, active)
-- values ('Admin Name', 'admin@yourdomain.com', 'admin', true);
-- (auth_id will be linked automatically on first login)
