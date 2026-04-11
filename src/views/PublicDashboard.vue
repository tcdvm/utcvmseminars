<template>
  <div class="min-h-screen bg-gray-950 text-white flex flex-col" data-theme="dark">
    <div class="bg-gray-900 border-b border-gray-800 px-8 py-4 flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold">{{ event?.title ?? 'Loading…' }}</h1>
        <p class="text-gray-400 text-sm">
          {{ event ? `${fmt(event.starts_at)} – ${fmt(event.ends_at)}` : '' }}
          <span v-if="event?.location"> · {{ event.location }}</span>
        </p>
      </div>
      <div class="text-right">
        <div class="text-4xl font-bold text-emerald-400">{{ credits.length }}</div>
        <div class="text-gray-400 text-sm">checked in</div>
      </div>
    </div>

    <div class="flex-1 p-6 overflow-hidden">
      <div v-if="loading" class="flex justify-center items-center h-64">
        <span class="loading loading-spinner loading-lg text-primary"></span>
      </div>

      <div v-else class="columns-2 sm:columns-3 md:columns-4 lg:columns-5 gap-3 space-y-3">
        <div
          v-for="c in credits"
          :key="c.id"
          class="break-inside-avoid bg-gray-800/80 rounded-lg px-4 py-3 flex items-center gap-3 border border-gray-700/50"
          :class="{ 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-gray-950': isNew(c.credited_at) }"
        >
          <div class="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
            :class="c.credited_method === 'nfc' ? 'bg-blue-600' : 'bg-teal-600'">
            {{ initials(c.users?.full_name) }}
          </div>
          <div class="min-w-0">
            <div class="font-medium text-sm truncate">{{ c.users?.full_name ?? 'Unknown' }}</div>
            <div class="text-xs text-gray-500">{{ timeAgo(c.credited_at) }}</div>
          </div>
        </div>
        <div v-if="credits.length === 0" class="col-span-full text-center text-gray-500 py-20 text-xl">
          No check-ins yet.
        </div>
      </div>
    </div>

    <div class="bg-gray-900 border-t border-gray-800 px-8 py-2 flex items-center justify-between text-xs text-gray-600">
      <span>Friday Seminar Attendance · Public Dashboard</span>
      <span>Refreshes every 10s · {{ clock }}</span>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'

const route = useRoute()
const eventId = route.params.eventId

const event = ref(null)
const credits = ref([])
const loading = ref(true)
const clock = ref('')

const NEW_THRESHOLD_MS = 30000

let refreshTimer = null
let clockTimer = null

function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

function timeAgo(ts) {
  const diff = Math.floor((Date.now() - new Date(ts)) / 1000)
  if (diff < 60) return `${diff}s ago`
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  return `${Math.floor(diff / 3600)}h ago`
}

function initials(name) {
  if (!name) return '?'
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
}

function isNew(ts) {
  return Date.now() - new Date(ts).getTime() < NEW_THRESHOLD_MS
}

function updateClock() {
  clock.value = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

async function loadData() {
  const [evRes, crRes] = await Promise.all([
    supabase.from('events').select('*').eq('id', eventId).single(),
    supabase
      .from('attendance_credits')
      .select('*, users(full_name)')
      .eq('event_id', eventId)
      .order('credited_at', { ascending: false })
  ])
  event.value = evRes.data
  credits.value = crRes.data ?? []
  loading.value = false
}

onMounted(async () => {
  updateClock()
  clockTimer = setInterval(updateClock, 1000)
  await loadData()
  refreshTimer = setInterval(loadData, 10000)

  // Real-time subscription for instant updates
  const channel = supabase
    .channel(`dashboard-${eventId}`)
    .on('postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'attendance_credits', filter: `event_id=eq.${eventId}` },
      () => loadData()
    )
    .subscribe()

  onUnmounted(() => {
    clearInterval(refreshTimer)
    clearInterval(clockTimer)
    supabase.removeChannel(channel)
  })
})
</script>
