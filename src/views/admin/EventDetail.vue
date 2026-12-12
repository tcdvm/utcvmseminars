<template>
  <div class="p-6 max-w-5xl mx-auto">
    <RouterLink to="/admin/events" class="btn btn-ghost btn-sm mb-4">← Events</RouterLink>

    <div v-if="loading" class="flex justify-center py-20">
      <span class="loading loading-spinner loading-lg"></span>
    </div>

    <div v-else-if="loadError" class="alert alert-error">
      Couldn't load this event: {{ loadError }}
      <button class="btn btn-sm" @click="load">Retry</button>
    </div>

    <div v-else-if="!event" class="alert alert-error">Event not found.</div>

    <div v-else>
      <div class="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div>
          <h1 class="text-3xl font-bold">{{ event.title }}</h1>
          <p class="text-base-content/60 mt-1">
            {{ fmt(event.starts_at) }} – {{ fmt(event.ends_at) }}
            <span v-if="event.location"> · {{ event.location }}</span>
          </p>
          <label class="label cursor-pointer justify-start gap-2 mt-2">
            <input type="checkbox" class="toggle toggle-warning toggle-sm" :checked="event.always_open" @change="toggleAlwaysOpen" />
            <span class="label-text">Always open for check-in (for testing)</span>
          </label>
        </div>
        <div class="flex gap-2 flex-wrap">
          <a :href="`/kiosk/${event.id}`" target="_blank" class="btn btn-primary btn-sm">Open Kiosk ↗</a>
          <button class="btn btn-sm btn-success" @click="exportCSV">Export CSV</button>
          <button class="btn btn-sm btn-outline btn-error" @click="clearCheckins" :disabled="clearing">Clear check-ins</button>
        </div>
      </div>

      <!-- Attendance summary -->
      <div class="stats shadow w-full mb-6">
        <div class="stat">
          <div class="stat-title">Credits Issued</div>
          <div class="stat-value text-primary">{{ credits.length }}</div>
        </div>
        <div class="stat">
          <div class="stat-title">NFC</div>
          <div class="stat-value">{{ credits.filter(c => c.credited_method === 'nfc').length }}</div>
        </div>
        <div class="stat">
          <div class="stat-title">NetID</div>
          <div class="stat-value">{{ credits.filter(c => c.credited_method === 'netid').length }}</div>
        </div>
        <div class="stat">
          <div class="stat-title">All Attempts</div>
          <div class="stat-value">{{ attempts.length }}</div>
        </div>
      </div>

      <!-- Tabs -->
      <div role="tablist" class="tabs tabs-bordered mb-4">
        <a role="tab" class="tab" :class="{ 'tab-active': tab === 'credits' }" @click="tab = 'credits'">Credits</a>
        <a role="tab" class="tab" :class="{ 'tab-active': tab === 'attempts' }" @click="tab = 'attempts'">All Attempts</a>
      </div>

      <!-- Credits table -->
      <div v-if="tab === 'credits'" class="card bg-base-100 shadow overflow-x-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>Name</th>
              <th>NetID</th>
              <th>Email</th>
              <th>Method</th>
              <th>Credited At</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in credits" :key="c.id">
              <td>{{ c.users?.full_name ?? '—' }}</td>
              <td class="font-mono text-sm">{{ c.users?.netid ?? '—' }}</td>
              <td>{{ c.users?.email ?? '—' }}</td>
              <td>
                <div class="badge" :class="methodClass(c.credited_method)">
                  {{ c.credited_method }}
                </div>
              </td>
              <td class="text-sm">{{ fmt(c.credited_at) }}</td>
            </tr>
            <tr v-if="credits.length === 0">
              <td colspan="5" class="text-center text-base-content/50 py-6">No credits yet.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <!-- Attempts table -->
      <div v-if="tab === 'attempts'" class="card bg-base-100 shadow overflow-x-auto">
        <table class="table table-sm">
          <thead>
            <tr>
              <th>Time</th>
              <th>Method</th>
              <th>Status</th>
              <th>User</th>
              <th>Badge UID</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="a in attempts" :key="a.id">
              <td class="text-sm">{{ fmt(a.created_at) }}</td>
              <td>
                <div class="badge badge-outline" :class="methodClass(a.method)">
                  {{ a.method }}
                </div>
              </td>
              <td>
                <div class="badge badge-sm" :class="statusClass(a.status)">{{ a.status }}</div>
              </td>
              <td>{{ a.users?.full_name ?? '—' }}</td>
              <td class="font-mono text-xs">{{ a.badge_uid ?? '—' }}</td>
            </tr>
            <tr v-if="attempts.length === 0">
              <td colspan="5" class="text-center text-base-content/50 py-6">No attempts yet.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'

const route = useRoute()
const eventId = route.params.id

const loading = ref(true)
const event = ref(null)
const credits = ref([])
const attempts = ref([])
const tab = ref('credits')
const clearing = ref(false)
const loadError = ref('')

function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

function methodClass(method) {
  return { nfc: 'badge-primary', netid: 'badge-secondary' }[method] ?? 'badge-info'
}

function statusClass(status) {
  return {
    accepted: 'badge-success',
    duplicate: 'badge-warning',
    unknown_badge: 'badge-error',
    invalid_token: 'badge-error',
    outside_window: 'badge-error',
    error: 'badge-error'
  }[status] ?? 'badge-ghost'
}

async function load() {
  loading.value = true
  const [evRes, crRes, atRes] = await Promise.all([
    supabase.from('events').select('*').eq('id', eventId).single(),
    supabase.from('attendance_credits').select('*, users(full_name, email, netid)').eq('event_id', eventId).order('credited_at', { ascending: false }),
    supabase.from('attendance_events').select('*, users(full_name)').eq('event_id', eventId).order('created_at', { ascending: false })
  ])
  // Show a failed load as an error, never as an empty (falsely "cleared") list.
  loadError.value = [evRes, crRes, atRes].map(r => r.error?.message).filter(Boolean).join(' · ')
  event.value = evRes.data
  credits.value = crRes.data ?? []
  attempts.value = atRes.data ?? []
  loading.value = false
}

async function toggleAlwaysOpen() {
  const always_open = !event.value.always_open
  const { error } = await supabase.from('events').update({ always_open }).eq('id', eventId)
  if (error) return alert(`Could not update event: ${error.message}`)
  event.value.always_open = always_open
}

async function clearCheckins() {
  const n = credits.value.length
  if (!confirm(`Delete all ${n} check-in(s) and the attempt log for "${event.value.title}"? This can't be undone.`)) return
  clearing.value = true
  const { data, error } = await supabase.rpc('clear_event_checkins', { p_event_id: eventId })
  clearing.value = false
  if (error) alert(`Could not clear check-ins: ${error.message}`)
  else alert(`Cleared ${data.credits} check-in(s) and ${data.attempts} log row(s).`)
  await load()
}

function exportCSV() {
  const headers = ['Name', 'NetID', 'Email', 'Method', 'Credited At']
  const rows = credits.value.map(c => [
    c.users?.full_name ?? '',
    c.users?.netid ?? '',
    c.users?.email ?? '',
    c.credited_method,
    fmt(c.credited_at)
  ])
  const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob([csv], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `attendance-${event.value?.title?.replace(/\s+/g, '-') ?? eventId}-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

onMounted(load)
</script>
