<template>
  <div class="min-h-screen flex items-center justify-center bg-base-200 p-4">
    <div class="card w-full max-w-sm bg-base-100 shadow-xl">
      <div class="card-body items-center text-center">

        <!-- Loading -->
        <div v-if="phase === 'loading'" class="py-8">
          <span class="loading loading-spinner loading-lg text-primary"></span>
          <p class="mt-4 text-base-content/60">Loading…</p>
        </div>

        <!-- Invalid token -->
        <div v-else-if="phase === 'invalid'" class="py-8">
          <div class="text-5xl mb-4">❌</div>
          <h2 class="text-xl font-bold text-error">Link Expired</h2>
          <p class="text-base-content/60 mt-2 text-sm">This QR code has expired. Please scan a fresh code from the kiosk.</p>
        </div>

        <!-- Not logged in — show magic link -->
        <div v-else-if="phase === 'auth'" class="w-full">
          <div class="text-4xl mb-3">🔐</div>
          <h2 class="text-xl font-bold mb-1">Sign In to Check In</h2>
          <p class="text-base-content/60 text-sm mb-4">
            Enter your email to receive a sign-in link.<br />
            <strong>{{ eventName }}</strong>
          </p>
          <form @submit.prevent="sendMagicLink" class="flex flex-col gap-3">
            <input
              v-model="email"
              type="email"
              class="input input-bordered w-full"
              placeholder="your@email.com"
              required
              autocomplete="email"
            />
            <div v-if="authError" class="alert alert-error text-sm py-2">{{ authError }}</div>
            <button type="submit" class="btn btn-primary w-full" :disabled="sending">
              <span v-if="sending" class="loading loading-spinner loading-sm"></span>
              Send Sign-In Link
            </button>
          </form>
        </div>

        <!-- Magic link sent -->
        <div v-else-if="phase === 'magic-sent'" class="py-8">
          <div class="text-5xl mb-4">📧</div>
          <h2 class="text-xl font-bold mb-2">Check Your Email</h2>
          <p class="text-base-content/60 text-sm">
            We sent a sign-in link to <strong>{{ email }}</strong>.<br />
            Open it on your phone to complete check-in.
          </p>
        </div>

        <!-- Confirm check-in -->
        <div v-else-if="phase === 'confirm'" class="w-full">
          <div class="text-5xl mb-3">🎫</div>
          <h2 class="text-xl font-bold mb-1">Confirm Attendance</h2>
          <p class="text-base-content/60 text-sm mb-1">Signed in as <strong>{{ userEmail }}</strong></p>
          <div class="badge badge-outline badge-lg mb-6">{{ eventName }}</div>

          <div v-if="confirmError" class="alert alert-error text-sm py-2 mb-3">{{ confirmError }}</div>

          <button
            class="btn btn-primary btn-lg w-full"
            @click="confirmCheckin"
            :disabled="confirming"
          >
            <span v-if="confirming" class="loading loading-spinner loading-sm"></span>
            Confirm Check-In
          </button>
          <button class="btn btn-ghost btn-sm mt-2 w-full" @click="auth.signOut().then(() => { phase = 'auth' })">
            Sign out
          </button>
        </div>

        <!-- Success -->
        <div v-else-if="phase === 'success'" class="py-8">
          <div class="text-7xl mb-4">✅</div>
          <h2 class="text-2xl font-bold text-success mb-2">Checked In!</h2>
          <p class="text-base-content/60">{{ eventName }}</p>
          <p class="text-sm text-base-content/40 mt-1">Your attendance has been recorded.</p>
        </div>

        <!-- Already credited -->
        <div v-else-if="phase === 'duplicate'" class="py-8">
          <div class="text-7xl mb-4">⚠️</div>
          <h2 class="text-2xl font-bold text-warning mb-2">Already Checked In</h2>
          <p class="text-base-content/60">{{ eventName }}</p>
          <p class="text-sm text-base-content/40 mt-1">You've already been credited for this event.</p>
        </div>

      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const auth = useAuthStore()

const token = route.query.token
const phase = ref('loading')
const eventName = ref('')
const email = ref('')
const authError = ref('')
const confirmError = ref('')
const sending = ref(false)
const confirming = ref(false)
const userEmail = ref('')

async function init() {
  // Validate token by calling the edge function with a GET-like call
  if (!token) {
    phase.value = 'invalid'
    return
  }

  // Try to peek at the token to extract event name (edge function returns event info)
  try {
    const { data, error } = await supabase.functions.invoke('generate-qr-token', {
      body: { action: 'peek', token }
    })
    if (error || data?.status === 'invalid') {
      phase.value = 'invalid'
      return
    }
    eventName.value = data?.event_title ?? 'Seminar'
  } catch {
    phase.value = 'invalid'
    return
  }

  // Check if user is already logged in
  await auth.init()
  if (auth.isLoggedIn) {
    userEmail.value = auth.userEmail ?? ''
    phase.value = 'confirm'
  } else {
    phase.value = 'auth'
  }
}

async function sendMagicLink() {
  authError.value = ''
  sending.value = true
  try {
    // Encode token in redirect URL so it survives the magic link flow
    const redirectTo = `${window.location.origin}/checkin?token=${encodeURIComponent(token)}`
    await supabase.auth.signInWithOtp({ email: email.value, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } })
    phase.value = 'magic-sent'
  } catch (e) {
    authError.value = e.message
  } finally {
    sending.value = false
  }
}

async function confirmCheckin() {
  confirming.value = true
  confirmError.value = ''
  try {
    const { data, error } = await supabase.functions.invoke('submit-qr-checkin', {
      body: { token }
    })
    if (error) throw error
    if (data?.status === 'duplicate') {
      phase.value = 'duplicate'
    } else if (data?.status === 'accepted') {
      phase.value = 'success'
    } else {
      confirmError.value = data?.message ?? 'Check-in failed. Please try again.'
    }
  } catch (e) {
    confirmError.value = e.message
  } finally {
    confirming.value = false
  }
}

onMounted(init)
</script>
