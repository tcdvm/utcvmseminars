<template>
  <div class="min-h-screen bg-base-200 flex flex-col" data-theme="dark" @click="refocus">

    <!-- Header -->
    <div class="bg-base-100 border-b px-6 py-3 flex items-center justify-between">
      <div>
        <div class="font-bold text-lg">{{ event?.title ?? 'Loading…' }}</div>
        <div class="text-xs text-base-content/50">
          {{ event?.location }}
          <span v-if="event?.location && event?.starts_at"> · </span>
          {{ event ? `${fmt(event.starts_at)} – ${fmt(event.ends_at)}` : '' }}
        </div>
      </div>
      <div class="text-right">
        <div class="text-sm font-mono">{{ clock }}</div>
        <div class="text-xs text-base-content/50">Reader: {{ readerLabel }}</div>
      </div>
    </div>

    <!-- Main area -->
    <div class="flex-1 flex flex-col md:flex-row items-stretch">

      <!-- Left: scan status -->
      <div class="flex-1 flex flex-col items-center justify-center p-8 gap-6 min-h-80">

        <!-- Hidden keyboard-wedge capture input -->
        <input
          ref="captureInput"
          v-model="captureBuffer"
          class="sr-only"
          @keydown.enter.prevent="handleScan"
          @blur="refocus"
          autocomplete="off"
          aria-label="Badge scan capture"
        />

        <!-- Feedback display -->
        <div v-if="result" class="text-center animate-fade-in">
          <div class="text-8xl mb-4">{{ result.icon }}</div>
          <div class="text-4xl font-bold mb-2" :class="result.colorClass">{{ result.headline }}</div>
          <div class="text-xl text-base-content/70">{{ result.detail }}</div>
          <div v-if="result.method" class="badge badge-outline mt-3">{{ result.method }}</div>
        </div>

        <!-- Ready state -->
        <div v-else class="text-center">
          <div class="text-8xl mb-6">🏷️</div>
          <div class="text-4xl font-bold text-base-content/80">Ready to Scan</div>
          <div class="text-base-content/50 mt-2">Tap your badge on the reader</div>
          <div v-if="scanning" class="mt-4">
            <span class="loading loading-dots loading-lg text-primary"></span>
          </div>
        </div>

        <!-- Recent check-ins -->
        <div v-if="recentCredits.length > 0" class="w-full max-w-sm mt-4">
          <div class="text-xs text-base-content/40 mb-1 text-center">Recent check-ins</div>
          <div class="flex flex-col gap-1">
            <div
              v-for="c in recentCredits.slice(0, 5)"
              :key="c.id"
              class="flex items-center gap-2 bg-base-100/30 rounded px-3 py-1.5 text-sm"
            >
              <div class="badge badge-xs" :class="c.credited_method === 'nfc' ? 'badge-primary' : 'badge-info'">
                {{ c.credited_method }}
              </div>
              <span class="flex-1 truncate">{{ c.users?.full_name ?? 'Unknown' }}</span>
              <span class="text-xs text-base-content/40">{{ timeAgo(c.credited_at) }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Right: QR code panel -->
      <div v-if="event?.qr_enabled" class="bg-base-100 border-t md:border-t-0 md:border-l w-full md:w-64 flex flex-col items-center justify-center p-6 gap-3">
        <div class="text-sm font-medium text-base-content/60 text-center">QR Fallback</div>
        <QRDisplay v-if="qrUrl" :value="qrUrl" :size="160" alt="QR check-in" />
        <div v-else-if="qrError" class="w-40 flex flex-col items-center gap-2 text-center">
          <div class="text-3xl">⚠️</div>
          <div class="text-xs text-error leading-tight">{{ qrError }}</div>
        </div>
        <div v-else class="skeleton w-40 h-40 rounded-lg"></div>
        <div class="text-xs text-base-content/40 text-center">
          Scan with phone to check in<br />
          <span v-if="qrExpiresAt" class="font-mono">Refreshes {{ qrCountdown }}</span>
        </div>
        <button class="btn btn-xs btn-ghost" @click="refreshQR">Refresh QR</button>
      </div>
    </div>

    <!-- Debug / Simulate bar -->
    <div class="bg-base-300/50 border-t px-4 py-2 flex items-center gap-3">
      <span class="text-xs text-base-content/40 font-mono">DEBUG</span>
      <input
        v-model="simUid"
        type="text"
        class="input input-bordered input-xs font-mono flex-1 max-w-xs"
        placeholder="Simulate UID (e.g. A1B2C3D4)"
        @keydown.enter.prevent="simulateScan"
        autocomplete="off"
      />
      <button class="btn btn-xs btn-outline" @click="simulateScan" :disabled="!simUid.trim()">Simulate Scan</button>
      <button class="btn btn-xs btn-ghost" @click="simulateFast">Fast x5</button>
      <span class="text-xs text-base-content/30 ml-auto">
        /kiosk/{{ eventId }}/{{ readerId }}
      </span>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'
import QRDisplay from '@/components/QRDisplay.vue'

const route = useRoute()
const eventId = route.params.eventId
const readerId = route.params.readerId

const event = ref(null)
const readerLabel = ref(readerId)
const captureInput = ref(null)
const captureBuffer = ref('')
const result = ref(null)
const scanning = ref(false)
const recentCredits = ref([])
const simUid = ref('')
const clock = ref('')
const qrUrl = ref('')
const qrExpiresAt = ref(null)
const qrCountdown = ref('')
const qrError = ref('')

let resultTimer = null
let clockTimer = null
let qrRefreshTimer = null
let recentTimer = null

// ── Clock ──────────────────────────────────────────────────────────────────
function updateClock() {
  clock.value = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// ── Format helpers ─────────────────────────────────────────────────────────
function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

function timeAgo(ts) {
  const diff = Math.floor((Date.now() - new Date(ts)) / 1000)
  if (diff < 60) return `${diff}s ago`
  return `${Math.floor(diff / 60)}m ago`
}

// ── Focus management ───────────────────────────────────────────────────────
function refocus() {
  setTimeout(() => captureInput.value?.focus(), 50)
}

// ── Scan handling ──────────────────────────────────────────────────────────
async function handleScan() {
  const uid = captureBuffer.value.trim().toUpperCase()
  captureBuffer.value = ''
  if (!uid || scanning.value) return
  await submitCheckin(uid)
}

async function simulateScan() {
  const uid = simUid.value.trim().toUpperCase()
  if (!uid || scanning.value) return
  await submitCheckin(uid)
}

async function simulateFast() {
  const uid = simUid.value.trim().toUpperCase()
  if (!uid) return
  for (let i = 0; i < 5; i++) {
    await submitCheckin(uid)
    await new Promise(r => setTimeout(r, 300))
  }
}

async function submitCheckin(uid) {
  scanning.value = true
  clearResult()
  try {
    const { data, error } = await supabase.functions.invoke('submit-nfc-checkin', {
      body: { uid, event_id: eventId, reader_id: readerId }
    })
    if (error) throw error
    showResult(data)
    await loadRecent()
  } catch (e) {
    showResult({ status: 'error', message: e.message })
  } finally {
    scanning.value = false
    refocus()
  }
}

// ── Result display ─────────────────────────────────────────────────────────
function showResult(data) {
  const status = data?.status ?? 'error'
  const map = {
    accepted:      { icon: '✅', headline: 'Checked In!',       colorClass: 'text-success', detail: data?.user_name ?? '', method: data?.method },
    duplicate:     { icon: '⚠️',  headline: 'Already Checked In', colorClass: 'text-warning', detail: data?.user_name ?? 'Already recorded', method: null },
    unknown_badge: { icon: '❓',  headline: 'Badge Not Found',   colorClass: 'text-error',   detail: 'This badge is not registered', method: null },
    outside_window:{ icon: '⏰',  headline: 'Outside Window',    colorClass: 'text-error',   detail: 'Check-in not open for this event', method: null },
    error:         { icon: '❌',  headline: 'Error',             colorClass: 'text-error',   detail: data?.message ?? 'Unknown error', method: null }
  }
  result.value = map[status] ?? map.error
  clearTimeout(resultTimer)
  resultTimer = setTimeout(clearResult, 3500)
}

function clearResult() {
  result.value = null
}

// ── Recent check-ins ───────────────────────────────────────────────────────
async function loadRecent() {
  const { data } = await supabase
    .from('attendance_credits')
    .select('*, users(full_name)')
    .eq('event_id', eventId)
    .order('credited_at', { ascending: false })
    .limit(8)
  recentCredits.value = data ?? []
}

// ── QR token ──────────────────────────────────────────────────────────────
async function refreshQR() {
  qrUrl.value = ''
  qrError.value = ''
  try {
    const { data, error } = await supabase.functions.invoke('generate-qr-token', {
      body: { event_id: eventId }
    })
    if (error) {
      // error.message for FunctionsHttpError; fall back to stringifying
      qrError.value = error.message || `Edge function error (${error.context?.status ?? 'unknown status'})`
      console.error('QR refresh failed:', error)
      return
    }
    if (!data?.token) {
      qrError.value = 'Edge function returned no token — is generate-qr-token deployed?'
      console.error('QR refresh: empty response', data)
      return
    }
    const base = window.location.origin
    qrUrl.value = `${base}/checkin?token=${data.token}`
    qrExpiresAt.value = data.expires_at ? new Date(data.expires_at) : null

    // Auto-refresh before token expires
    clearTimeout(qrRefreshTimer)
    const ttl = qrExpiresAt.value ? (qrExpiresAt.value - Date.now() - 15000) : 300000
    qrRefreshTimer = setTimeout(refreshQR, Math.max(ttl, 30000))
  } catch (e) {
    qrError.value = e.message || 'Unknown error generating QR'
    console.error('QR refresh failed:', e)
  }
}

function updateQrCountdown() {
  if (!qrExpiresAt.value) { qrCountdown.value = ''; return }
  const secs = Math.max(0, Math.floor((qrExpiresAt.value - Date.now()) / 1000))
  const m = Math.floor(secs / 60)
  const s = secs % 60
  qrCountdown.value = `in ${m}:${String(s).padStart(2, '0')}`
}

// ── Init ──────────────────────────────────────────────────────────────────
onMounted(async () => {
  updateClock()
  clockTimer = setInterval(() => { updateClock(); updateQrCountdown() }, 1000)
  recentTimer = setInterval(loadRecent, 15000)

  // Load event + reader info
  const [evRes, rdRes] = await Promise.all([
    supabase.from('events').select('*').eq('id', eventId).single(),
    supabase.from('readers').select('label').eq('id', readerId).single()
  ])
  event.value = evRes.data
  if (rdRes.data) readerLabel.value = rdRes.data.label

  await Promise.all([loadRecent(), event.value?.qr_enabled ? refreshQR() : Promise.resolve()])
  refocus()
})

onUnmounted(() => {
  clearInterval(clockTimer)
  clearInterval(recentTimer)
  clearTimeout(resultTimer)
  clearTimeout(qrRefreshTimer)
})
</script>

<style scoped>
@keyframes fade-in {
  from { opacity: 0; transform: scale(0.95); }
  to   { opacity: 1; transform: scale(1); }
}
.animate-fade-in {
  animation: fade-in 0.2s ease-out;
}
</style>
