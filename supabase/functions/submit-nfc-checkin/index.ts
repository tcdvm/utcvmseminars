import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { uid, event_id, reader_id } = await req.json()

    if (!uid || !event_id) {
      return respond({ status: 'error', message: 'uid and event_id are required' }, 400)
    }

    // Service-role client to bypass RLS
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const cleanUid = uid.trim().toUpperCase()

    // ── 1. Resolve badge UID to user ──────────────────────────────────────
    const { data: badge } = await supabase
      .from('badge_assignments')
      .select('*, users(*)')
      .eq('uid', cleanUid)
      .eq('active', true)
      .single()

    if (!badge) {
      await supabase.from('attendance_events').insert({
        event_id,
        badge_uid: cleanUid,
        reader_id: reader_id ?? null,
        method: 'nfc',
        status: 'unknown_badge',
        metadata: { raw_uid: uid }
      })
      return respond({ status: 'unknown_badge', message: 'Badge not registered' })
    }

    const user = badge.users

    // ── 2. Validate event ─────────────────────────────────────────────────
    const { data: event } = await supabase
      .from('events')
      .select('*')
      .eq('id', event_id)
      .single()

    if (!event || !event.active) {
      return respond({ status: 'error', message: 'Event not found or inactive' }, 404)
    }

    // Allow check-in from 30 min before start to 60 min after end
    const now = new Date()
    const windowStart = new Date(new Date(event.starts_at).getTime() - 30 * 60_000)
    const windowEnd   = new Date(new Date(event.ends_at).getTime()   + 60 * 60_000)

    if (now < windowStart || now > windowEnd) {
      await supabase.from('attendance_events').insert({
        event_id,
        user_id: user.id,
        badge_uid: cleanUid,
        reader_id: reader_id ?? null,
        method: 'nfc',
        status: 'outside_window'
      })
      return respond({ status: 'outside_window', message: 'Check-in window not open' })
    }

    // ── 3. Check for duplicate credit ─────────────────────────────────────
    const { data: existing } = await supabase
      .from('attendance_credits')
      .select('id')
      .eq('event_id', event_id)
      .eq('user_id', user.id)
      .single()

    if (existing) {
      await supabase.from('attendance_events').insert({
        event_id,
        user_id: user.id,
        badge_uid: cleanUid,
        reader_id: reader_id ?? null,
        method: 'nfc',
        status: 'duplicate'
      })
      return respond({
        status: 'duplicate',
        message: 'Already checked in',
        user_name: user.full_name
      })
    }

    // ── 4. Record attempt + credit ────────────────────────────────────────
    const [attemptRes, creditRes] = await Promise.all([
      supabase.from('attendance_events').insert({
        event_id,
        user_id: user.id,
        badge_uid: cleanUid,
        reader_id: reader_id ?? null,
        method: 'nfc',
        status: 'accepted'
      }),
      supabase.from('attendance_credits').insert({
        event_id,
        user_id: user.id,
        credited_method: 'nfc'
      })
    ])

    if (creditRes.error) {
      // Race condition: another request may have inserted the credit
      if (creditRes.error.code === '23505') {
        return respond({ status: 'duplicate', user_name: user.full_name })
      }
      throw creditRes.error
    }

    return respond({
      status: 'accepted',
      user_name: user.full_name,
      method: 'nfc'
    })

  } catch (err) {
    console.error('submit-nfc-checkin error:', err)
    return respond({ status: 'error', message: String(err) }, 500)
  }
})

function respond(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
