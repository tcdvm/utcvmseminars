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
            <input v-model="form.title" type="text" class="input input-bordered" required placeholder="Cardiology Grand Rounds" />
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
          <div class="form-control">
            <label class="label cursor-pointer justify-start gap-3">
              <input v-model="form.qr_enabled" type="checkbox" class="checkbox checkbox-primary" />
              <span class="label-text">Enable QR fallback</span>
            </label>
          </div>
          <div v-if="createError" class="alert alert-error text-sm py-2">{{ createError }}</div>
          <div class="modal-action mt-2">
            <button type="button" class="btn btn-ghost" @click="showCreate = false">Cancel</button>
            <button type="submit" class="btn btn-primary" :disabled="creating">
              <span v-if="creating" class="loading loading-spinner loading-sm"></span>
              Create
            </button>
          </div>
        </form>
      </div>
      <form method="dialog" class="modal-backdrop"><button @click="showCreate = false">close</button></form>
    </dialog>

    <!-- Reader management modal -->
    <dialog class="modal" :class="{ 'modal-open': showReaderModal }">
      <div class="modal-box">
        <h3 class="font-bold text-lg mb-4">Manage Readers</h3>
        <form @submit.prevent="createReader" class="flex gap-2 mb-2">
          <input v-model="newReaderLabel" type="text" class="input input-bordered flex-1" placeholder="Reader label (e.g. Door A)" required />
          <input v-model="newReaderKiosk" type="text" class="input input-bordered flex-1" placeholder="Kiosk name (optional)" />
          <button type="submit" class="btn btn-primary">Add</button>
        </form>
        <div v-if="readerError" class="alert alert-error text-sm py-2 mb-2">{{ readerError }}</div>
        <div class="divide-y">
          <div v-for="r in readers" :key="r.id" class="py-2 flex items-center gap-2">
            <span class="flex-1 font-medium">{{ r.label }}</span>
            <code class="text-xs text-base-content/40 hidden sm:inline">{{ r.id.slice(0,8) }}…</code>
            <button class="btn btn-xs btn-ghost text-error" @click="deleteReader(r.id)">Remove</button>
          </div>
          <div v-if="readers.length === 0" class="py-4 text-sm text-base-content/50">No readers yet.</div>
        </div>
        <div class="modal-action">
          <button class="btn" @click="showReaderModal = false">Close</button>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop"><button @click="showReaderModal = false">close</button></form>
    </dialog>

    <!-- Events list -->
    <div class="flex justify-end mb-3">
      <button class="btn btn-ghost btn-sm" @click="openReaderModal">Manage Readers</button>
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
            <th>QR</th>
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
              <div class="badge" :class="event.active ? 'badge-success' : 'badge-ghost'">
                {{ event.active ? 'active' : 'inactive' }}
              </div>
            </td>
            <td>
              <div class="badge" :class="event.qr_enabled ? 'badge-info badge-outline' : 'badge-ghost'">
                {{ event.qr_enabled ? 'on' : 'off' }}
              </div>
            </td>
            <td>
              <div class="flex gap-1">
                <RouterLink :to="`/admin/events/${event.id}`" class="btn btn-xs btn-ghost">Detail</RouterLink>
                <button class="btn btn-xs btn-ghost" @click="toggleActive(event)">
                  {{ event.active ? 'Deactivate' : 'Activate' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="events.length === 0">
            <td colspan="7" class="text-center text-base-content/50 py-8">No events yet.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'

const events = ref([])
const readers = ref([])
const showCreate = ref(false)
const showReaderModal = ref(false)
const creating = ref(false)
const createError = ref('')
const newReaderLabel = ref('')
const newReaderKiosk = ref('')
const readerError = ref('')

const form = ref({
  title: '',
  starts_at: '',
  ends_at: '',
  location: '',
  qr_enabled: true
})

function fmt(ts) {
  return new Date(ts).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })
}

async function load() {
  const { data } = await supabase.from('events').select('*').order('starts_at', { ascending: false })
  events.value = data ?? []
}

async function loadReaders() {
  const { data } = await supabase.from('readers').select('*').order('label')
  readers.value = data ?? []
}

async function openReaderModal() {
  await loadReaders()
  showReaderModal.value = true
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
    const { error } = await supabase.from('events').insert({
      title: form.value.title,
      starts_at: new Date(form.value.starts_at).toISOString(),
      ends_at: new Date(form.value.ends_at).toISOString(),
      location: form.value.location || null,
      qr_enabled: form.value.qr_enabled,
      active: true
    })
    if (error) throw error
    showCreate.value = false
    form.value = { title: '', starts_at: '', ends_at: '', location: '', qr_enabled: true }
    await load()
  } catch (e) {
    createError.value = extractError(e) || 'Insert failed — check your admin role and Supabase connection.'
  } finally {
    creating.value = false
  }
}

async function toggleActive(event) {
  const { error } = await supabase.from('events').update({ active: !event.active }).eq('id', event.id)
  if (error) {
    alert(`Could not update event: ${extractError(error)}`)
    return
  }
  await load()
}

async function createReader() {
  if (!newReaderLabel.value.trim()) return
  readerError.value = ''
  const { error } = await supabase.from('readers').insert({
    label: newReaderLabel.value.trim(),
    kiosk_name: newReaderKiosk.value.trim() || null,
    active: true
  })
  if (error) {
    readerError.value = extractError(error) || 'Could not create reader.'
    return
  }
  newReaderLabel.value = ''
  newReaderKiosk.value = ''
  await loadReaders()
}

async function deleteReader(id) {
  await supabase.from('readers').delete().eq('id', id)
  await loadReaders()
}

onMounted(load)
</script>
