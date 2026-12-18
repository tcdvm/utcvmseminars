<template>
  <div class="min-h-screen bg-base-200 flex flex-col" data-theme="dark" @click="refocus">

    <!-- Header -->
    <div class="bg-base-100 border-b px-6 py-3 flex items-center justify-between">
      <div>
        <div class="font-bold text-2xl">{{ event?.title ?? 'Loading…' }}</div>
        <div class="text-sm text-base-content/50">
          {{ event ? `${fmt(event.starts_at)} – ${fmt(event.ends_at)}` : '' }}
          <span v-if="event?.location"> · {{ event.location }}</span>
        </div>
      </div>
      <div class="text-right">
        <div class="text-2xl font-mono">{{ clock }}</div>
        <div v-if="!wakeLockOn" class="text-xs text-warning" title="The browser couldn't keep the screen awake; the screen saver may start.">
          Screen may sleep
        </div>
      </div>
    </div>

    <div class="flex-1 flex flex-col lg:flex-row min-h-0">

      <!-- Check-in panel -->
      <div class="lg:w-[28rem] shrink-0 bg-base-100/40 border-b lg:border-b-0 lg:border-r flex flex-col items-center justify-center p-8 gap-6">

        <!-- Result of the last check-in -->
        <div v-if="result" class="text-center animate-fade-in">
          <div class="text-7xl mb-3">{{ result.icon }}</div>
          <div class="text-3xl font-bold mb-1" :class="result.colorClass">{{ result.headline }}</div>
          <div class="text-lg text-base-content/70">{{ result.detail }}</div>
        </div>
        <div v-else-if="step === 'scan'" class="text-center">
          <div class="text-7xl mb-3">🏷️</div>
          <div class="text-3xl font-bold text-base-content/80">Tap your card</div>
          <div class="text-base-content/50 mt-1">No card? Type your NetID and press Enter</div>
        </div>

        <!-- Step 1: card tap or NetID -->
        <input
          v-if="step === 'scan'"
          ref="mainInput"
          v-model="entry"
          class="input input-bordered input-lg w-full max-w-xs text-center font-mono"
          placeholder="NetID"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          :disabled="submitting"
          @keydown.enter.prevent="handleEntry"
          @blur="refocus"
        />

        <!-- Step 2: name for NetID check-in -->
        <form
          v-else
          ref="nameForm"
          class="w-full max-w-xs flex flex-col gap-3"
          @submit.prevent="submitNetid"
          @input="armNameTimeout"
          @keydown.esc="resetToScan"
        >
          <div class="text-center">
            <div class="text-base-content/60 text-sm">Checking in as</div>
            <div class="text-2xl font-mono font-bold">{{ pendingNetid }}</div>
          </div>
          <input ref="firstNameInput" v-model="firstName" class="input input-bordered input-lg" placeholder="First name" autocomplete="off" required />
          <input v-model="lastName" class="input input-bordered input-lg" placeholder="Last name" autocomplete="off" required />
          <div class="flex gap-2">
            <button type="button" class="btn btn-ghost flex-1" @click="resetToScan">Cancel</button>
            <button type="submit" class="btn btn-primary flex-1" :disabled="submitting">
              <span v-if="submitting" class="loading loading-spinner loading-sm"></span>
              Check in
            </button>
          </div>
        </form>

        <span v-if="submitting && step === 'scan'" class="loading loading-dots loading-lg text-primary"></span>
      </div>

      <!-- Who's here -->
      <div class="flex-1 p-6 overflow-auto">
        <div class="flex items-baseline gap-3 mb-4">
          <div class="text-6xl font-bold text-emerald-400">{{ checkins.length }}</div>
          <div class="text-xl text-base-content/60">checked in</div>
        </div>
        <div class="columns-2 sm:columns-3 xl:columns-4 gap-3 space-y-3">
          <div
            v-for="c in checkins"
            :key="c.id"
            class="break-inside-avoid bg-base-100/80 rounded-lg px-4 py-3 flex items-center gap-3 border border-base-content/10"
            :class="{ 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-base-200': isNew(c.credited_at) }"
          >
            <div class="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0"
              :class="c.credited_method === 'netid' ? 'bg-teal-600' : 'bg-blue-600'">
              {{ initials(c.full_name) }}
            </div>
            <div class="min-w-0">
              <div class="font-medium text-sm truncate">{{ c.full_name }}</div>
              <div class="text-xs text-base-content/50">{{ timeAgo(c.credited_at) }}</div>
            </div>
          </div>
        </div>
        <div v-if="checkins.length === 0" class="text-center text-base-content/40 py-20 text-xl">
          No check-ins yet.
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'

const RESULT_MS = 1800
const NAME_IDLE_MS = 60000
const NEW_THRESHOLD_MS = 30000

const eventId = useRoute().params.eventId

const event = ref(null)
const checkins = ref([])
const clock = ref('')
const now = ref(Date.now())

const step = ref('scan') // 'scan' | 'name'
const entry = ref('')
const pendingNetid = ref('')
const firstName = ref('')
const lastName = ref('')
const submitting = ref(false)
const result = ref(null)

const mainInput = ref(null)
const nameForm = ref(null)
const firstNameInput = ref(null)

let resultTimer, nameTimer, clockTimer, refreshTimer, channel, wakeLock

// ── Keep the screen awake ───────────────────────────────────────────────────
// Stops the display sleeping and the idle screen saver from starting, like a
// playing video does. The browser drops the lock whenever the page is hidden,
// so it's requested again each time the kiosk comes back into view.
const wakeLockOn = ref(true)

async function keepAwake() {
  if (document.visibilityState !== 'visible' || wakeLock) return
  try {
    wakeLock = await navigator.wakeLock.request('screen')
    wakeLockOn.value = true
    wakeLock.addEventListener('release', () => {
      wakeLock = null
      wakeLockOn.value = false
    })
  } catch {
    wakeLockOn.value = false
  }
}

// After the tablet wakes or the tab is shown again: re-lock, catch up on
// check-ins missed while asleep, and put the cursor back in the input.
function onVisible() {
  if (document.visibilityState !== 'visible') return
  keepAwake()
  loadCheckins()
  refocus()
}

// ── Formatting ─────────────────────────────────────────────────────────────
function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

function timeAgo(ts) {
  const diff = Math.max(0, Math.floor((now.value - new Date(ts)) / 1000))
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  return `${Math.floor(diff / 3600)}h ago`
}

function initials(name) {
  if (!name) return '?'
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

function isNew(ts) {
  return now.value - new Date(ts).getTime() < NEW_THRESHOLD_MS
}

function tick() {
  now.value = Date.now()
  clock.value = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// ── Focus: keep the card reader's keystrokes landing in the main input ─────
function refocus() {
  setTimeout(() => {
    if (step.value === 'scan') mainInput.value?.focus()
    else if (!nameForm.value?.contains(document.activeElement)) firstNameInput.value?.focus()
  }, 50)
}

// ── Check-in flow ──────────────────────────────────────────────────────────
function handleEntry() {
  const value = entry.value.trim()
  entry.value = ''
  if (!value || submitting.value) return

  if (/^\d+$/.test(value)) {
    submit({ uid: value }) // the reader types digits only
  } else if (/^[a-z0-9]{3,20}$/i.test(value)) {
    submit({ netid: value }) // known NetIDs check in; unknown ones come back as needs_name
  } else {
    showResult({ status: 'error', message: 'That doesn\'t look like a NetID' })
  }
}

function askForName(netid) {
  pendingNetid.value = netid
  firstName.value = ''
  lastName.value = ''
  clearResult()
  step.value = 'name'
  armNameTimeout()
  refocus()
}

function submitNetid() {
  const first = firstName.value.trim()
  const last = lastName.value.trim()
  if (!first || !last || submitting.value) return
  submit({ netid: pendingNetid.value, first_name: first, last_name: last })
}

async function submit(payload) {
  submitting.value = true
  try {
    const { data, error } = await supabase.functions.invoke('submit-checkin', {
      body: { event_id: eventId, ...payload }
    })
    // Non-2xx responses still carry a JSON body with a message.
    const body = error ? await error.context?.json?.().catch(() => null) : data
    submitting.value = false
    if (body?.status === 'needs_name') return askForName(body.netid)
    showResult(body ?? { status: 'error', message: error?.message })
    if (body?.status === 'accepted') loadCheckins()
  } catch (e) {
    showResult({ status: 'error', message: e.message })
  }
  submitting.value = false
  resetToScan(false)
}

function resetToScan(clear = true) {
  clearTimeout(nameTimer)
  step.value = 'scan'
  if (clear) entry.value = ''
  nextTick(refocus)
}

function armNameTimeout() {
  clearTimeout(nameTimer)
  nameTimer = setTimeout(resetToScan, NAME_IDLE_MS)
}

function showResult(data) {
  const name = data?.user_name ?? ''
  const map = {
    accepted:       { icon: '✅', headline: 'Checked in!',        colorClass: 'text-success', detail: name },
    duplicate:      { icon: '👍', headline: 'Already checked in', colorClass: 'text-warning', detail: name },
    unknown_badge:  { icon: '❓', headline: 'Card not recognized', colorClass: 'text-error',  detail: 'Type your NetID below and press Enter' },
    outside_window: { icon: '⏰', headline: 'Check-in closed',    colorClass: 'text-error',   detail: 'Check-in isn\'t open for this seminar right now' },
    error:          { icon: '❌', headline: 'Something went wrong', colorClass: 'text-error', detail: data?.message ?? 'Please try again' }
  }
  result.value = map[data?.status] ?? map.error
  clearTimeout(resultTimer)
  resultTimer = setTimeout(clearResult, RESULT_MS)
}

function clearResult() {
  result.value = null
}

// ── Check-in list ──────────────────────────────────────────────────────────
async function loadCheckins() {
  const { data } = await supabase.rpc('event_checkins', { p_event_id: eventId })
  if (data) checkins.value = data
}

onMounted(async () => {
  tick()
  clockTimer = setInterval(tick, 1000)

  const { data } = await supabase.from('events').select('*').eq('id', eventId).single()
  event.value = data
  await loadCheckins()
  refreshTimer = setInterval(loadCheckins, 10000)

  // Instant updates when another kiosk checks someone in.
  channel = supabase
    .channel(`kiosk-${eventId}`)
    .on('postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'attendance_credits', filter: `event_id=eq.${eventId}` },
      loadCheckins)
    .subscribe()

  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onVisible)
  keepAwake()
  refocus()
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', onVisible)
  window.removeEventListener('focus', onVisible)
  wakeLock?.release()
  clearInterval(clockTimer)
  clearInterval(refreshTimer)
  clearTimeout(resultTimer)
  clearTimeout(nameTimer)
  if (channel) supabase.removeChannel(channel)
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
