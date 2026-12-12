// Kiosk check-in, by card or by NetID.
//
//   { event_id, uid }                               card tapped on the reader
//   { event_id, netid }                             typed at the kiosk
//   { event_id, netid, first_name, last_name }      ...after 'needs_name'
//
// A known NetID checks in straight away. An unknown one returns 'needs_name';
// resubmitted with a name, it creates the user (netid@utk.edu,
// added_at_kiosk). A known NetID always keeps its stored name. Every attempt is logged in
// attendance_events; credits go in attendance_credits (one per user per event).
//
// Deploy with --no-verify-jwt: the kiosk is not logged in.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const EMAIL_DOMAIN = 'utk.edu'
const NETID_RE = /^[a-z0-9]{3,20}$/
// Check-in is open from 30 min before start to 60 min after end.
const OPENS_BEFORE_MS = 30 * 60_000
const CLOSES_AFTER_MS = 60 * 60_000

const supabase = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { autoRefreshToken: false, persistSession: false } }
)

type User = { id: string; full_name: string }

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json()
    const event_id: string | undefined = body.event_id
    const uid = typeof body.uid === 'string' ? body.uid.trim().toUpperCase() : ''
    const netid = typeof body.netid === 'string' ? body.netid.trim().toLowerCase() : ''
    const method = uid ? 'nfc' : 'netid'

    if (!event_id || (!uid && !netid)) {
      return respond({ status: 'error', message: 'event_id and a uid or netid are required' }, 400)
    }

    // Fields every attempt-log row for this request shares.
    const log = (status: string, user_id: string | null = null) =>
      supabase.from('attendance_events').insert({
        event_id, user_id, method, status,
        badge_uid: uid || null,
        metadata: netid ? { netid } : null,
      })

    // ── 1. Event must be active and open for check-in ─────────────────────
    const { data: event } = await supabase
      .from('events').select('*').eq('id', event_id).maybeSingle()
    if (!event || !event.active) {
      return respond({ status: 'error', message: 'Event not found or inactive' }, 404)
    }
    const now = Date.now()
    if (!event.always_open && (
        now < new Date(event.starts_at).getTime() - OPENS_BEFORE_MS ||
        now > new Date(event.ends_at).getTime() + CLOSES_AFTER_MS)) {
      await log('outside_window')
      return respond({ status: 'outside_window', message: 'Check-in window not open' })
    }

    // ── 2. Who is checking in ─────────────────────────────────────────────
    let user: User | null
    let newUser = false
    if (uid) {
      const { data: badge } = await supabase
        .from('badge_assignments').select('users(id, full_name)')
        .eq('uid', uid).eq('active', true).maybeSingle()
      user = (badge?.users as User | undefined) ?? null
      if (!user) {
        await log('unknown_badge')
        return respond({ status: 'unknown_badge', message: 'Card not recognized' })
      }
    } else {
      const firstName = String(body.first_name ?? '').trim()
      const lastName = String(body.last_name ?? '').trim()
      if (!NETID_RE.test(netid)) {
        return respond({ status: 'error', message: 'That doesn\'t look like a NetID' }, 400)
      }
      const fullName = firstName && lastName ? `${firstName} ${lastName}` : null
      const found = await findOrCreateByNetid(netid, fullName)
      if (!found) {
        // Unknown NetID and no name yet: the kiosk asks for one and resubmits.
        return respond({ status: 'needs_name', netid })
      }
      ;({ user, newUser } = found)
    }

    // ── 3. Credit, once per user per event ────────────────────────────────
    const { error: creditErr } = await supabase
      .from('attendance_credits')
      .insert({ event_id, user_id: user.id, credited_method: method })

    if (creditErr) {
      if (creditErr.code !== '23505') throw creditErr // 23505: already credited
      await log('duplicate', user.id)
      return respond({ status: 'duplicate', message: 'Already checked in', user_name: user.full_name })
    }

    await log('accepted', user.id)
    return respond({ status: 'accepted', user_name: user.full_name, method, new_user: newUser })

  } catch (err) {
    console.error('submit-checkin error:', err)
    return respond({ status: 'error', message: String((err as Error)?.message ?? err) }, 500)
  }
})

// Returns null when the NetID is new and no name was given.
async function findOrCreateByNetid(
  netid: string, fullName: string | null
): Promise<{ user: User; newUser: boolean } | null> {
  const byNetid = () =>
    supabase.from('users').select('id, full_name').eq('netid', netid).maybeSingle()

  const { data: existing } = await byNetid()
  if (existing) return { user: existing, newUser: false }

  // Someone added without a NetID (e.g. by hand) but with the matching email.
  const email = `${netid}@${EMAIL_DOMAIN}`
  const { data: linked } = await supabase
    .from('users').update({ netid })
    .eq('email', email).is('netid', null)
    .select('id, full_name').maybeSingle()
  if (linked) return { user: linked, newUser: false }
  if (!fullName) return null

  const { data: created, error } = await supabase
    .from('users')
    .insert({ netid, email, full_name: fullName, role: 'attendee', active: true, added_at_kiosk: true })
    .select('id, full_name').single()
  if (created) return { user: created, newUser: true }

  // Lost a race with another check-in for the same NetID.
  if (error?.code === '23505') {
    const { data: raced } = await byNetid()
    if (raced) return { user: raced, newUser: false }
  }
  throw error ?? new Error('Could not create user')
}

function respond(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
