<template>
  <div class="p-6 max-w-5xl mx-auto">
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-3xl font-bold">Events</h1>
      <button class="btn btn-primary" @click="showCreate = true">+ New Event</button>
    </div>

    <!-- Create modal -->
    <dialog class="modal" :class="{ 'modal-open': showCreate }">
      <div class="modal-box w-full max-w-lg">
        <h3 class="font-bold text-lg mb-4">Create Event</h3>
        <form @submit.prevent="createEvent" class="flex flex-col gap-3">
          <div class="form-control">
            <label class="label"><span class="label-text">Title</span></label>
            <input v-model="form.title" type="text" class="input input-bordered" required placeholder="Seminar title" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div class="form-control">
              <label class="label"><span class="label-text">Start</span></label>
              <input v-model="form.starts_at" type="datetime-local" class="input input-bordered" required />
            </div>
            <div class="form-control">
              <label class="label"><span class="label-text">End</span></label>
              <input v-model="form.ends_at" type="datetime-local" class="input input-bordered" required />
            </div>
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Location</span></label>
            <input v-model="form.location" type="text" class="input input-bordered" placeholder="Lecture Hall A" />
          </div>
          <div class="flex flex-wrap items-center gap-3">
            <label class="label cursor-pointer justify-start gap-3">
              <input v-model="form.repeat" type="checkbox" class="checkbox checkbox-primary" />
              <span class="label-text">Repeat weekly</span>
            </label>
            <label v-if="form.repeat" class="flex items-center gap-2 text-sm">
              for
              <input v-model.number="form.weeks" type="number" min="2" max="52" class="input input-bordered input-sm w-20" required />
              weeks
            </label>
          </div>
          <div v-if="form.repeat && occurrences.length > 1" class="text-sm text-base-content/60 -mt-1">
            Creates {{ occurrences.length }} events, weekly from {{ fmtDate(occurrences[0].starts_at) }}
            to {{ fmtDate(occurrences.at(-1).starts_at) }}.
          </div>
          <label class="label cursor-pointer justify-start gap-3">
            <input v-model="form.always_open" type="checkbox" class="checkbox checkbox-warning" />
            <span class="label-text">Always open for check-in (for testing)</span>
          </label>
          <div v-if="createError" class="alert alert-error text-sm py-2">{{ createError }}</div>
          <div class="modal-action mt-2">
            <button type="button" class="btn btn-ghost" @click="showCreate = false">Cancel</button>
            <button type="submit" class="btn btn-primary" :disabled="creating">
              <span v-if="creating" class="loading loading-spinner loading-sm"></span>
              Create{{ form.repeat && occurrences.length > 1 ? ` ${occurrences.length} events` : '' }}
            </button>
          </div>
        </form>
      </div>
      <form method="dialog" class="modal-backdrop"><button @click="showCreate = false">close</button></form>
    </dialog>

    <div v-if="loadError" class="alert alert-error mb-4">
      <span>Couldn't load the list: {{ loadError }}</span>
      <button class="btn btn-sm" @click="load">Retry</button>
    </div>

    <div class="card bg-base-100 shadow overflow-x-auto">
      <table class="table table-zebra">
        <thead>
          <tr>
            <th>Title</th>
            <th>Start</th>
            <th>End</th>
            <th>Location</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="event in events" :key="event.id">
            <td class="font-medium">{{ event.title }}</td>
            <td class="text-sm">{{ fmt(event.starts_at) }}</td>
            <td class="text-sm">{{ fmt(event.ends_at) }}</td>
            <td class="text-sm">{{ event.location || '—' }}</td>
            <td>
              <div class="flex flex-wrap gap-1">
                <div class="badge whitespace-nowrap" :class="event.active ? 'badge-success' : 'badge-ghost'">
                  {{ event.active ? 'active' : 'inactive' }}
                </div>
                <div v-if="event.always_open" class="badge badge-warning badge-outline whitespace-nowrap">always open</div>
              </div>
            </td>
            <td>
              <div class="flex gap-1">
                <RouterLink :to="`/admin/events/${event.id}`" class="btn btn-xs btn-ghost">Detail</RouterLink>
                <a :href="`/kiosk/${event.id}`" target="_blank" class="btn btn-xs btn-ghost">Kiosk ↗</a>
                <button class="btn btn-xs btn-ghost" @click="toggleActive(event)">
                  {{ event.active ? 'Deactivate' : 'Activate' }}
                </button>
                <button class="btn btn-xs btn-ghost text-error" @click="deleteEvent(event)">Delete</button>
              </div>
            </td>
          </tr>
          <tr v-if="loading && events.length === 0">
            <td colspan="6" class="text-center py-8"><span class="loading loading-spinner"></span></td>
          </tr>
          <tr v-else-if="!loadError && events.length === 0">
            <td colspan="6" class="text-center text-base-content/50 py-8">No events yet.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'

const events = ref([])
const loading = ref(true)
const loadError = ref('')
const showCreate = ref(false)
const creating = ref(false)
const createError = ref('')

const EMPTY_FORM = {
  title: '',
  starts_at: '',
  ends_at: '',
  location: '',
  always_open: false,
  repeat: false,
  weeks: 10
}
const form = ref({ ...EMPTY_FORM })

// One { starts_at, ends_at } per week. Adding days in local time keeps the
// same clock time across daylight-saving changes.
const occurrences = computed(() => {
  const { starts_at, ends_at, repeat, weeks } = form.value
  if (!starts_at || !ends_at) return []
  const count = repeat ? Math.min(Math.max(weeks || 1, 1), 52) : 1
  return Array.from({ length: count }, (_, i) => {
    const start = new Date(starts_at)
    const end = new Date(ends_at)
    start.setDate(start.getDate() + 7 * i)
    end.setDate(end.getDate() + 7 * i)
    return { starts_at: start.toISOString(), ends_at: end.toISOString() }
  })
})

function fmtDate(ts) {
  return new Date(ts).toLocaleDateString([], { dateStyle: 'medium' })
}

function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

async function load() {
  loading.value = true
  const { data, error } = await supabase
    .from('events')
    .select('*, attendance_credits(count)')
    .order('starts_at', { ascending: false })
  // Keep the last good list on failure, and say so instead of showing "none".
  loadError.value = error ? extractError(error) : ''
  if (data) events.value = data
  loading.value = false
}

function extractError(e) {
  // PostgREST errors often have an empty `message` but a meaningful `details` or `code`.
  // Fall back through all available fields so the user always sees something actionable.
  return e?.message || e?.details || e?.hint || e?.code
    ? [e.message, e.details, e.code].filter(Boolean).join(' — ')
    : JSON.stringify(e)
}

async function createEvent() {
  createError.value = ''
  creating.value = true
  try {
    if (new Date(form.value.ends_at) <= new Date(form.value.starts_at)) {
      throw new Error('End must be after start.')
    }
    const { error } = await supabase.from('events').insert(
      occurrences.value.map(({ starts_at, ends_at }) => ({
        title: form.value.title,
        starts_at,
        ends_at,
        location: form.value.location || null,
        always_open: form.value.always_open,
        active: true
      }))
    )
    if (error) throw error
    showCreate.value = false
    form.value = { ...EMPTY_FORM }
    await load()
  } catch (e) {
    createError.value = extractError(e) || 'Insert failed — check your admin role and Supabase connection.'
  } finally {
    creating.value = false
  }
}

async function deleteEvent(event) {
  const n = event.attendance_credits?.[0]?.count ?? 0
  const warning = n ? ` Its ${n} check-in(s) and attempt log will be deleted too.` : ''
  if (!confirm(`Delete "${event.title}"?${warning} This can't be undone.`)) return
  const { data, error } = await supabase.from('events').delete().eq('id', event.id).select('id')
  if (error) alert(`Could not delete event: ${extractError(error)}`)
  else if (!data?.length) alert('Nothing was deleted. Are you still logged in as an admin?')
  await load()
}

async function toggleActive(event) {
  const { error } = await supabase.from('events').update({ active: !event.active }).eq('id', event.id)
  if (error) {
    alert(`Could not update event: ${extractError(error)}`)
    return
  }
  await load()
}

onMounted(load)
</script>
