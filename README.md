# Friday Seminar Attendance

Seminar attendance tracking with NFC badge tap (primary) and QR-code fallback.

**Stack:** Vue 3 + Vite + TailwindCSS + DaisyUI · Supabase (Postgres + Auth + Edge Functions)

---

## Setup

### 1. Frontend

```bash
npm install
cp .env.example .env
# Fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY from your Supabase project
npm run dev
```

### 2. Supabase project

1. Create a project at [supabase.com](https://supabase.com)
2. Run the migration in **SQL Editor**:
   ```
   supabase/migrations/001_initial_schema.sql
   ```
3. In **Authentication → URL Configuration**, add `http://localhost:5173/checkin` to redirect URLs (and your prod URL)

### 3. Deploy Edge Functions

```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>

# Set the QR token secret (use any long random string)
supabase secrets set QR_TOKEN_SECRET=<your-random-secret>

# Kiosk functions: --no-verify-jwt because they are called from unauthenticated
# kiosk pages. The new sb_publishable_... key is not a JWT, so the default JWT
# verification rejects it with 401. These functions use the service-role key
# internally for all DB access, so caller auth is not needed.
supabase functions deploy submit-nfc-checkin --no-verify-jwt
supabase functions deploy generate-qr-token --no-verify-jwt

# Mobile check-in function: keep JWT verification ON — it reads the attendee's
# Supabase session from the Authorization header to identify the user.
supabase functions deploy submit-qr-checkin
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
- Add users at `/admin/users`
- Assign NFC badges at `/admin/users/:id/badges` (tap badge or type UID)
- Assign readers to events in the Event Detail page
- Open kiosk URLs from Event Detail

### Kiosk

URL: `/kiosk/:eventId/:readerId`

- Stays open full-screen on the seminar laptop
- NFC reader (keyboard-wedge) types UID into hidden input → auto-submits
- QR code shown on-screen for phone fallback (refreshes every 10 min)
- **Debug bar** at bottom: type any UID to simulate a scan
  - "Fast ×5" button sends the same UID 5 times rapidly to test duplicate prevention

### Multi-kiosk

Open `/kiosk/:eventId/:readerId` in multiple browser windows or tabs with **different** `readerId` values. Each window operates independently. Assign each physical reader in the Event Detail page first.

### Public Dashboard

URL: `/dashboard/:eventId`

- Large-screen display showing all checked-in attendees
- Refreshes every 10 seconds + real-time Supabase subscription
- New check-ins highlighted with a green ring for 30 seconds

### QR Flow (Mobile)

1. User scans QR code from kiosk screen with phone camera
2. Opens `/checkin?token=<signed-jwt>`
3. If not logged in: enter email → receive magic link → tap link on phone
4. Confirm check-in button → backend validates token, records attendance
5. Token expires after 10 minutes (prevents screenshot sharing)

---

## Testing Without Hardware

Use the **Debug bar** at the bottom of the kiosk page:

1. Open `/kiosk/<eventId>/<readerId>` (get IDs from Event Detail page)
2. Type a UID that's been assigned to a user in the simulate input
3. Press Enter or click "Simulate Scan"
4. Test duplicate by submitting same UID twice
5. Test unknown badge with a random UID
6. Open multiple browser windows with different reader IDs for multi-kiosk testing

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
| `users` | Attendee + admin registry |
| `badge_assignments` | NFC UID → user mapping |
| `events` | Seminar events |
| `readers` | Physical NFC reader registry |
| `event_readers` | Which readers serve which event |
| `attendance_events` | Raw audit log of every attempt |
| `attendance_credits` | One credit per user per event (unique constraint) |

Every check-in attempt is logged in `attendance_events` regardless of outcome. Official credits only land in `attendance_credits`. This keeps the system fully auditable.
