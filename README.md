# Friday Seminar Attendance

Seminar attendance tracking: attendees tap their ID card on a kiosk, or type their NetID if the card doesn't work.

**Stack:** Vue 3 + Vite + TailwindCSS + DaisyUI · Supabase (Postgres + Auth + Edge Functions) · Schlage MT20 card reader (keyboard mode)

---

## Setup

### 1. Frontend

```bash
npm install
cp .env.example .env.local
# Fill in VITE_SUPABASE_PUBLISHABLE_KEY from your Supabase project
npm run dev
```

### 2. Supabase project

1. Create a project at [supabase.com](https://supabase.com)
2. Run the migrations in **SQL Editor**, in order:
   ```
   supabase/migrations/001_initial_schema.sql
   supabase/migrations/003_users_netid.sql
   supabase/migrations/004_simplify_kiosk.sql
   supabase/migrations/005_test_events.sql
   supabase/migrations/006_clear_event_checkins.sql
   supabase/migrations/007_delete_cascades.sql
   ```
   (`002_admin_setup.sql` is only notes on creating the first admin.)

### 3. Deploy Edge Functions

```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>

# The kiosk isn't logged in, so the check-in function skips JWT verification.
# It uses the service-role key internally for all DB access.
supabase functions deploy submit-checkin --no-verify-jwt
```

### 4. Create first admin

1. In Supabase Dashboard → **Authentication → Users**, create a user with email + password
2. In **SQL Editor**, run:
   ```sql
   INSERT INTO public.users (full_name, email, role, active)
   VALUES ('Your Name', 'you@example.com', 'admin', true);
   ```
   On first login the `auth_id` is linked automatically.

---

## Usage

### Admin

- Log in at `/login`
- Create events at `/admin/events`
- Add or edit users at `/admin/users`. Users created at the kiosk are marked **added at kiosk** until an admin edits them.
- Assign cards at `/admin/users/:id/badges` (tap the card or type its number), or bulk-import them with `tools/import_badges.py`
- Open an event's kiosk from Events or Event Detail

### Kiosk

URL: `/kiosk/:eventId`. Open the same URL on every kiosk laptop; they all share one check-in list.

- **Card:** the reader types the card number and Enter into the focused box, and the page checks the person in.
- **NetID:** anyone can type their NetID and press Enter. A NetID already on file checks in straight away. For one that isn't, the kiosk asks for first and last name and creates a new user (`netid@utk.edu`).
- Most of the screen shows the number of people checked in and their names. New arrivals are highlighted for 30 seconds. The list refreshes every 10 seconds and on each new check-in (Supabase realtime).
- Check-in is open from 30 minutes before the event starts until 60 minutes after it ends.

---

## Testing

- **Reusable test event:** turn on **Always open for check-in** for an event (when creating it, or on Event Detail) to skip the check-in time window. Use **Clear check-ins** on Event Detail to wipe its check-ins and log so you can check the same people in again.
- **Without a card reader:** type a card number (digits) and press Enter in the kiosk box. It's handled exactly like a tap.
- **The reader itself:** `python3 tools/reader-test/reader_test.py` shows what the reader types for each tap (see `tools/reader-test/README.md`).

---

## Deployment (Production)

- **Frontend:** Deploy to Vercel as a Vite app. This repo includes `vercel.json` so Vue Router history-mode routes like `/login`, `/kiosk/...`, and `/admin/...` rewrite to `index.html`.
- In Vercel, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as env vars (or `VITE_SUPABASE_ANON_KEY` if you are still using the older public key)
- **Backend:** Supabase Edge Functions are already deployed (see step 3 above)
- Add your production URL to Supabase Auth redirect list and site URL

---

## Data Model

| Table | Purpose |
|---|---|
| `users` | Attendee + admin registry (NetID, name, email) |
| `badge_assignments` | Card number → user mapping |
| `events` | Seminar events |
| `attendance_events` | Raw audit log of every attempt (`nfc` or `netid`) |
| `attendance_credits` | One credit per user per event (unique constraint) |

Every check-in attempt is logged in `attendance_events` regardless of outcome. Official credits only land in `attendance_credits`. This keeps the system fully auditable.
