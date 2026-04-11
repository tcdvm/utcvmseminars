import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

async function verifyJWT(token: string, secret: string): Promise<Record<string, unknown> | null> {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  const [header, body, sig] = parts
  const sigInput = `${header}.${body}`
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
  )
  const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(sigInput))
  if (!valid) return null

  const payloadJson = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  const payload = JSON.parse(payloadJson) as Record<string, unknown>
  if (payload.exp && typeof payload.exp === 'number' && Date.now() / 1000 > payload.exp) return null

  return payload
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const { token } = await req.json()
    if (!token) {
      return respond({ status: 'error', message: 'token required' }, 400)
    }

    // ── 1. Authenticate the calling user ──────────────────────────────────
    const authHeader = req.headers.get('authorization')
    if (!authHeader) {
      return respond({ status: 'error', message: 'Not authenticated' }, 401)
    }

    // Use anon client to resolve the JWT to a user
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { authorization: authHeader } } }
    )
    const { data: { user: authUser }, error: authError } = await userClient.auth.getUser()
    if (authError || !authUser) {
      return respond({ status: 'error', message: 'Invalid session' }, 401)
    }

    // Service-role client for all DB writes
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    // ── 2. Verify QR token ────────────────────────────────────────────────
    const secret = Deno.env.get('QR_TOKEN_SECRET') || Deno.env.get('SUPABASE_JWT_SECRET') || 'dev-secret'
    const payload = await verifyJWT(token, secret)
    if (!payload) {
      await supabase.from('attendance_events').insert({
        method: 'qr',
        status: 'invalid_token',
        metadata: { auth_user_id: authUser.id, email: authUser.email }
      })
      return respond({ status: 'invalid_token', message: 'QR code has expired or is invalid' })
    }

    const event_id = payload.event_id as string

    // ── 3. Validate event ─────────────────────────────────────────────────
    const { data: event } = await supabase
      .from('events')
      .select('*')
      .eq('id', event_id)
      .single()

    if (!event || !event.active || !event.qr_enabled) {
      return respond({ status: 'error', message: 'Event not found or QR disabled' }, 404)
    }

    // Check-in window: 30 min before start to 60 min after end
    const now = new Date()
    const windowStart = new Date(new Date(event.starts_at).getTime() - 30 * 60_000)
    const windowEnd   = new Date(new Date(event.ends_at).getTime()   + 60 * 60_000)

    if (now < windowStart || now > windowEnd) {
      return respond({ status: 'outside_window', message: 'Check-in window not open for this event' })
    }

    // ── 4. Resolve auth user to public.users ──────────────────────────────
    const { data: publicUser } = await supabase
      .from('users')
      .select('*')
      .eq('email', authUser.email)
      .single()

    let userId: string
    if (publicUser) {
      userId = publicUser.id
      // Backfill auth_id if missing
      if (!publicUser.auth_id) {
        await supabase.from('users').update({ auth_id: authUser.id }).eq('id', publicUser.id)
      }
    } else {
      // Auto-create public.users row for first-time QR users
      const { data: newUser, error: insertErr } = await supabase
        .from('users')
        .insert({
          email: authUser.email,
          full_name: authUser.user_metadata?.full_name ?? authUser.email.split('@')[0],
          role: 'attendee',
          active: true,
          auth_id: authUser.id
        })
        .select()
        .single()
      if (insertErr) throw insertErr
      userId = newUser.id
    }

    // ── 5. Check for duplicate credit ─────────────────────────────────────
    const { data: existing } = await supabase
      .from('attendance_credits')
      .select('id')
      .eq('event_id', event_id)
      .eq('user_id', userId)
      .single()

    if (existing) {
      await supabase.from('attendance_events').insert({
        event_id,
        user_id: userId,
        method: 'qr',
        status: 'duplicate'
      })
      return respond({ status: 'duplicate', message: 'Already checked in for this event' })
    }

    // ── 6. Insert attempt + credit ────────────────────────────────────────
    await Promise.all([
      supabase.from('attendance_events').insert({
        event_id,
        user_id: userId,
        method: 'qr',
        status: 'accepted'
      }),
      supabase.from('attendance_credits').insert({
        event_id,
        user_id: userId,
        credited_method: 'qr'
      })
    ])

    return respond({
      status: 'accepted',
      message: 'Checked in successfully',
      event_title: event.title
    })

  } catch (err) {
    console.error('submit-qr-checkin error:', err)
    return respond({ status: 'error', message: String(err) }, 500)
  }
})

function respond(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
