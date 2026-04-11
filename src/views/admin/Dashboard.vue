<template>
  <div class="p-6 max-w-5xl mx-auto">
    <h1 class="text-3xl font-bold mb-2">Dashboard</h1>
    <p class="text-base-content/60 mb-8">Friday Seminar Attendance System</p>

    <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
      <div class="stat bg-base-100 rounded-box shadow">
        <div class="stat-title">Total Events</div>
        <div class="stat-value text-primary">{{ stats.events }}</div>
        <div class="stat-desc">
          <RouterLink to="/admin/events" class="link link-primary">Manage events →</RouterLink>
        </div>
      </div>
      <div class="stat bg-base-100 rounded-box shadow">
        <div class="stat-title">Registered Users</div>
        <div class="stat-value text-secondary">{{ stats.users }}</div>
        <div class="stat-desc">
          <RouterLink to="/admin/users" class="link link-secondary">Manage users →</RouterLink>
        </div>
      </div>
      <div class="stat bg-base-100 rounded-box shadow">
        <div class="stat-title">Total Check-ins</div>
        <div class="stat-value">{{ stats.credits }}</div>
        <div class="stat-desc">Credited attendances</div>
      </div>
    </div>

    <div class="card bg-base-100 shadow mb-6">
      <div class="card-body">
        <h2 class="card-title">Active Events</h2>
        <div v-if="activeEvents.length === 0" class="text-base-content/50 text-sm">
          No active events right now.
        </div>
        <div v-for="event in activeEvents" :key="event.id" class="flex items-center justify-between py-2 border-b last:border-0">
          <div>
            <div class="font-medium">{{ event.title }}</div>
            <div class="text-sm text-base-content/60">
              {{ formatTime(event.starts_at) }} – {{ formatTime(event.ends_at) }}
              <span v-if="event.location"> · {{ event.location }}</span>
            </div>
          </div>
          <div class="flex gap-2">
            <RouterLink :to="`/admin/events/${event.id}`" class="btn btn-sm btn-ghost">Detail</RouterLink>
            <a :href="`/dashboard/${event.id}`" target="_blank" class="btn btn-sm btn-outline">Dashboard</a>
          </div>
        </div>
      </div>
    </div>

    <div class="card bg-base-100 shadow">
      <div class="card-body">
        <h2 class="card-title">Readers</h2>
        <div v-if="readers.length === 0" class="text-base-content/50 text-sm">
          No readers configured. Add one in Events → Reader setup.
        </div>
        <div v-for="reader in readers" :key="reader.id" class="flex items-center gap-3 py-2 border-b last:border-0">
          <div class="badge" :class="reader.active ? 'badge-success' : 'badge-ghost'">
            {{ reader.active ? 'active' : 'inactive' }}
          </div>
          <div>
            <span class="font-medium">{{ reader.label }}</span>
            <span v-if="reader.kiosk_name" class="text-sm text-base-content/60"> · {{ reader.kiosk_name }}</span>
          </div>
          <code class="text-xs text-base-content/40 ml-auto">{{ reader.id }}</code>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'

const stats = ref({ events: 0, users: 0, credits: 0 })
const activeEvents = ref([])
const readers = ref([])

function formatTime(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

onMounted(async () => {
  const [eventsRes, usersRes, creditsRes, activeRes, readersRes] = await Promise.all([
    supabase.from('events').select('id', { count: 'exact', head: true }),
    supabase.from('users').select('id', { count: 'exact', head: true }),
    supabase.from('attendance_credits').select('id', { count: 'exact', head: true }),
    supabase.from('events').select('*').eq('active', true).order('starts_at'),
    supabase.from('readers').select('*').order('label')
  ])
  stats.value = {
    events: eventsRes.count ?? 0,
    users: usersRes.count ?? 0,
    credits: creditsRes.count ?? 0
  }
  activeEvents.value = activeRes.data ?? []
  readers.value = readersRes.data ?? []
})
</script>
