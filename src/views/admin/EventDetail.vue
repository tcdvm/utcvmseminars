<template>
  <div class="p-6 max-w-5xl mx-auto">
    <RouterLink to="/admin/events" class="btn btn-ghost btn-sm mb-4">← Events</RouterLink>

    <div v-if="loading" class="flex justify-center py-20">
      <span class="loading loading-spinner loading-lg"></span>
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
        </div>
        <div class="flex gap-2 flex-wrap">
          <a :href="`/dashboard/${event.id}`" target="_blank" class="btn btn-outline btn-sm">Public Dashboard</a>
          <button class="btn btn-sm btn-success" @click="exportCSV">Export CSV</button>
        </div>
      </div>

      <!-- Readers assigned to this event -->
      <div class="card bg-base-100 shadow mb-6">
        <div class="card-body">
          <div class="flex items-center justify-between">
            <h2 class="card-title text-base">Kiosk Readers</h2>
            <button class="btn btn-sm btn-ghost" @click="showAssignReader = !showAssignReader">
              + Assign Reader
            </button>
          </div>

          <div v-if="showAssignReader" class="flex gap-2 mt-2">
            <select v-model="selectedReaderId" class="select select-bordered select-sm flex-1">
              <option value="">Select reader…</option>
              <option v-for="r in availableReaders" :key="r.id" :value="r.id">{{ r.label }}</option>
            </select>
            <button class="btn btn-sm btn-primary" @click="assignReader" :disabled="!selectedReaderId">Assign</button>
          </div>

          <div class="divide-y mt-2">
            <div v-for="er in eventReaders" :key="er.id" class="py-2 flex items-center gap-3">
              <div>
                <span class="font-medium">{{ er.readers.label }}</span>
                <span v-if="er.readers.kiosk_name" class="text-sm text-base-content/60"> · {{ er.readers.kiosk_name }}</span>
              </div>
              <div class="ml-auto flex gap-2 items-center">
                <a
                  :href="`/kiosk/${event.id}/${er.reader_id}`"
                  target="_blank"
                  class="btn btn-xs btn-outline"
                >Open Kiosk ↗</a>
                <button class="btn btn-xs btn-ghost text-error" @click="removeReader(er.id)">Remove</button>
              </div>
            </div>
            <div v-if="eventReaders.length === 0" class="py-4 text-sm text-base-content/50">
              No readers assigned. Assign a reader to get a kiosk URL.
            </div>
          </div>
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
          <div class="stat-title">QR</div>
          <div class="stat-value">{{ credits.filter(c => c.credited_method === 'qr').length }}</div>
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
              <th>Email</th>
              <th>Method</th>
              <th>Credited At</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in credits" :key="c.id">
              <td>{{ c.users?.full_name ?? '—' }}</td>
              <td>{{ c.users?.email ?? '—' }}</td>
              <td>
                <div class="badge" :class="c.credited_method === 'nfc' ? 'badge-primary' : 'badge-info'">
                  {{ c.credited_method }}
                </div>
              </td>
              <td class="text-sm">{{ fmt(c.credited_at) }}</td>
            </tr>
            <tr v-if="credits.length === 0">
              <td colspan="4" class="text-center text-base-content/50 py-6">No credits yet.</td>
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
                <div class="badge badge-outline" :class="a.method === 'nfc' ? 'badge-primary' : 'badge-info'">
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
import { ref, onMounted, computed } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'

const route = useRoute()
const eventId = route.params.id

const loading = ref(true)
const event = ref(null)
const credits = ref([])
const attempts = ref([])
const eventReaders = ref([])
const allReaders = ref([])
const tab = ref('credits')
const showAssignReader = ref(false)
const selectedReaderId = ref('')

const availableReaders = computed(() => {
  const assigned = new Set(eventReaders.value.map(er => er.reader_id))
  return allReaders.value.filter(r => !assigned.has(r.id))
})

function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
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
  const [evRes, crRes, atRes, erRes, rdRes] = await Promise.all([
    supabase.from('events').select('*').eq('id', eventId).single(),
    supabase.from('attendance_credits').select('*, users(full_name, email)').eq('event_id', eventId).order('credited_at', { ascending: false }),
    supabase.from('attendance_events').select('*, users(full_name)').eq('event_id', eventId).order('created_at', { ascending: false }),
    supabase.from('event_readers').select('*, readers(label, kiosk_name)').eq('event_id', eventId),
    supabase.from('readers').select('*').order('label')
  ])
  event.value = evRes.data
  credits.value = crRes.data ?? []
  attempts.value = atRes.data ?? []
  eventReaders.value = erRes.data ?? []
  allReaders.value = rdRes.data ?? []
  loading.value = false
}

async function assignReader() {
  if (!selectedReaderId.value) return
  await supabase.from('event_readers').insert({ event_id: eventId, reader_id: selectedReaderId.value })
  selectedReaderId.value = ''
  showAssignReader.value = false
  await load()
}

async function removeReader(id) {
  await supabase.from('event_readers').delete().eq('id', id)
  await load()
}

function exportCSV() {
  const headers = ['Name', 'Email', 'Method', 'Credited At']
  const rows = credits.value.map(c => [
    c.users?.full_name ?? '',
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
