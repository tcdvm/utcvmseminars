<template>
  <div class="p-6 max-w-5xl mx-auto">
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-3xl font-bold">Users</h1>
      <button class="btn btn-primary" @click="openForm()">+ Add User</button>
    </div>

    <!-- Add / edit modal -->
    <dialog class="modal" :class="{ 'modal-open': showForm }">
      <div class="modal-box">
        <h3 class="font-bold text-lg mb-4">{{ editingId ? 'Edit User' : 'Add User' }}</h3>
        <form @submit.prevent="saveUser" class="flex flex-col gap-3">
          <div class="form-control">
            <label class="label"><span class="label-text">Full Name</span></label>
            <input v-model="form.full_name" type="text" class="input input-bordered" required placeholder="Jane Smith" />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">NetID</span></label>
            <input v-model="form.netid" type="text" class="input input-bordered font-mono" placeholder="jsmith" />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Email</span></label>
            <input v-model="form.email" type="email" class="input input-bordered" required placeholder="jsmith@utk.edu" />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Role</span></label>
            <select v-model="form.role" class="select select-bordered">
              <option value="attendee">Attendee</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div v-if="formError" class="alert alert-error text-sm py-2">{{ formError }}</div>
          <div class="modal-action">
            <button type="button" class="btn btn-ghost" @click="showForm = false">Cancel</button>
            <button type="submit" class="btn btn-primary" :disabled="saving">
              <span v-if="saving" class="loading loading-spinner loading-sm"></span>
              {{ editingId ? 'Save' : 'Add User' }}
            </button>
          </div>
        </form>
      </div>
      <form method="dialog" class="modal-backdrop"><button @click="showForm = false">close</button></form>
    </dialog>

    <!-- Search + filter -->
    <div class="mb-4 flex flex-wrap items-center gap-4">
      <input v-model="search" type="search" class="input input-bordered w-full max-w-sm" placeholder="Search by name, NetID or email…" />
      <label class="label cursor-pointer gap-2">
        <input v-model="kioskOnly" type="checkbox" class="checkbox checkbox-sm checkbox-warning" />
        <span class="label-text">Added at kiosk only ({{ kioskCount }})</span>
      </label>
    </div>

    <div v-if="loadError" class="alert alert-error mb-4">
      <span>Couldn't load the list: {{ loadError }}</span>
      <button class="btn btn-sm" @click="load">Retry</button>
    </div>

    <div class="card bg-base-100 shadow overflow-x-auto">
      <table class="table table-zebra">
        <thead>
          <tr>
            <th>Name</th>
            <th>NetID</th>
            <th>Email</th>
            <th>Role</th>
            <th>Badges</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="user in filtered" :key="user.id">
            <td class="font-medium">
              {{ user.full_name }}
              <div v-if="user.added_at_kiosk" class="badge badge-warning badge-sm ml-1">added at kiosk</div>
            </td>
            <td class="font-mono text-sm">{{ user.netid ?? '—' }}</td>
            <td>{{ user.email }}</td>
            <td>
              <div class="badge" :class="user.role === 'admin' ? 'badge-primary' : 'badge-ghost'">
                {{ user.role }}
              </div>
            </td>
            <td>{{ user.badge_assignments?.length ?? 0 }}</td>
            <td>
              <div class="badge" :class="user.active ? 'badge-success' : 'badge-error'">
                {{ user.active ? 'active' : 'inactive' }}
              </div>
            </td>
            <td>
              <div class="flex gap-1">
                <button class="btn btn-xs btn-ghost" @click="openForm(user)">Edit</button>
                <RouterLink :to="`/admin/users/${user.id}/badges`" class="btn btn-xs btn-outline">Badges</RouterLink>
                <button class="btn btn-xs btn-ghost" @click="toggleActive(user)">
                  {{ user.active ? 'Disable' : 'Enable' }}
                </button>
                <button
                  v-if="user.id !== auth.profile?.id"
                  class="btn btn-xs btn-ghost text-error"
                  @click="deleteUser(user)"
                >Delete</button>
              </div>
            </td>
          </tr>
          <tr v-if="loading && filtered.length === 0">
            <td colspan="7" class="text-center py-8"><span class="loading loading-spinner"></span></td>
          </tr>
          <tr v-else-if="!loadError && filtered.length === 0">
            <td colspan="7" class="text-center text-base-content/50 py-8">No users found.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()

const EMPTY_FORM = { full_name: '', netid: '', email: '', role: 'attendee' }

const users = ref([])
const loading = ref(true)
const loadError = ref('')
const search = ref('')
const kioskOnly = ref(false)
const showForm = ref(false)
const editingId = ref(null)
const saving = ref(false)
const formError = ref('')
const form = ref({ ...EMPTY_FORM })

const kioskCount = computed(() => users.value.filter(u => u.added_at_kiosk).length)

const filtered = computed(() => {
  const q = search.value.toLowerCase()
  return users.value.filter(u =>
    (!kioskOnly.value || u.added_at_kiosk) &&
    (!q || [u.full_name, u.email, u.netid].some(v => v?.toLowerCase().includes(q)))
  )
})

async function load() {
  loading.value = true
  const { data, error } = await supabase
    .from('users')
    .select('*, badge_assignments(id), attendance_credits(count)')
    .order('full_name')
  // Keep the last good list on failure, and say so instead of showing "none".
  loadError.value = error ? extractError(error) : ''
  if (data) users.value = data
  loading.value = false
}

function extractError(e) {
  return e?.message || e?.details || e?.hint || e?.code
    ? [e.message, e.details, e.code].filter(Boolean).join(' — ')
    : JSON.stringify(e)
}

function openForm(user = null) {
  editingId.value = user?.id ?? null
  form.value = user
    ? { full_name: user.full_name, netid: user.netid ?? '', email: user.email, role: user.role }
    : { ...EMPTY_FORM }
  formError.value = ''
  showForm.value = true
}

async function saveUser() {
  formError.value = ''
  saving.value = true
  const row = {
    full_name: form.value.full_name.trim(),
    netid: form.value.netid.trim().toLowerCase() || null,
    email: form.value.email.trim().toLowerCase(),
    role: form.value.role
  }
  try {
    const { error } = editingId.value
      // Saving an edit means an admin has checked the details.
      ? await supabase.from('users').update({ ...row, added_at_kiosk: false }).eq('id', editingId.value)
      : await supabase.from('users').insert({ ...row, active: true })
    if (error) throw error
    showForm.value = false
    await load()
  } catch (e) {
    formError.value = extractError(e) || 'Save failed — check your admin role and Supabase connection.'
  } finally {
    saving.value = false
  }
}

async function deleteUser(user) {
  const credits = user.attendance_credits?.[0]?.count ?? 0
  const badges = user.badge_assignments?.length ?? 0
  const lost = [credits && `${credits} check-in(s)`, badges && `${badges} badge(s)`].filter(Boolean)
  const warning = lost.length ? ` Their ${lost.join(' and ')} will be deleted too.` : ''
  if (!confirm(`Delete ${user.full_name}?${warning} This can't be undone.`)) return
  const { data, error } = await supabase.from('users').delete().eq('id', user.id).select('id')
  if (error) alert(`Could not delete user: ${extractError(error)}`)
  else if (!data?.length) alert('Nothing was deleted. Are you still logged in as an admin?')
  await load()
}

async function toggleActive(user) {
  const { error } = await supabase.from('users').update({ active: !user.active }).eq('id', user.id)
  if (error) {
    alert(`Could not update user: ${extractError(error)}`)
    return
  }
  await load()
}

onMounted(load)
</script>
