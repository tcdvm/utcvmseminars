import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const TOKEN_TTL_MINUTES = 10

// ── JWT helpers using Web Crypto (available in Deno) ──────────────────────

function b64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

function b64urlEncode(obj: object): string {
  return b64url(new TextEncoder().encode(JSON.stringify(obj)))
}

async function signJWT(payload: object, secret: string): Promise<string> {
  const header  = b64urlEncode({ alg: 'HS256', typ: 'JWT' })
  const body    = b64urlEncode(payload)
  const sigInput = `${header}.${body}`
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(sigInput))
  return `${sigInput}.${b64url(sig)}`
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
  // Decode signature from base64url
  const sigBytes = Uint8Array.from(atob(sig.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
  const valid = await crypto.subtle.verify('HMAC', key, sigBytes, new TextEncoder().encode(sigInput))
  if (!valid) return null

  // Decode payload
  const payloadJson = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  const payload = JSON.parse(payloadJson) as Record<string, unknown>

  // Check expiry
  if (payload.exp && typeof payload.exp === 'number' && Date.now() / 1000 > payload.exp) return null

  return payload
}

// ── Main handler ──────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json()
    const secret = Deno.env.get('QR_TOKEN_SECRET') || Deno.env.get('SUPABASE_JWT_SECRET') || 'dev-secret'

    // ── "peek" action: validate token and return event info ───────────────
    if (body.action === 'peek' && body.token) {
      const payload = await verifyJWT(body.token, secret)
      if (!payload) {
        return respond({ status: 'invalid' })
      }

      const supabase = createClient(
        Deno.env.get('SUPABASE_URL')!,
        Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
        { auth: { autoRefreshToken: false, persistSession: false } }
      )
      const { data: event } = await supabase
        .from('events')
        .select('title, starts_at, ends_at')
        .eq('id', payload.event_id)
        .single()

      return respond({
        status: 'valid',
        event_id: payload.event_id,
        event_title: event?.title ?? 'Seminar',
        expires_at: new Date((payload.exp as number) * 1000).toISOString()
      })
    }

    // ── Generate new token ────────────────────────────────────────────────
    const { event_id } = body
    if (!event_id) {
      return respond({ status: 'error', message: 'event_id required' }, 400)
    }

    const now = Math.floor(Date.now() / 1000)
    const exp = now + TOKEN_TTL_MINUTES * 60

    const token = await signJWT({ event_id, iat: now, exp }, secret)
    return respond({
      token,
      expires_at: new Date(exp * 1000).toISOString(),
      ttl_minutes: TOKEN_TTL_MINUTES
    })

  } catch (err) {
    console.error('generate-qr-token error:', err)
    return respond({ status: 'error', message: String(err) }, 500)
  }
})

function respond(body: object, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
  })
}
