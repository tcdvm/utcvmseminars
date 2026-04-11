<template>
  <div class="p-6 max-w-5xl mx-auto">
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-3xl font-bold">Users</h1>
      <button class="btn btn-primary" @click="showCreate = true">+ Add User</button>
    </div>

    <!-- Create modal -->
    <dialog class="modal" :class="{ 'modal-open': showCreate }">
      <div class="modal-box">
        <h3 class="font-bold text-lg mb-4">Add User</h3>
        <form @submit.prevent="createUser" class="flex flex-col gap-3">
          <div class="form-control">
            <label class="label"><span class="label-text">Full Name</span></label>
            <input v-model="form.full_name" type="text" class="input input-bordered" required placeholder="Jane Smith" />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Email</span></label>
            <input v-model="form.email" type="email" class="input input-bordered" required placeholder="jane@hospital.org" />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Role</span></label>
            <select v-model="form.role" class="select select-bordered">
              <option value="attendee">Attendee</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          <div v-if="createError" class="alert alert-error text-sm py-2">{{ createError }}</div>
          <div class="modal-action">
            <button type="button" class="btn btn-ghost" @click="showCreate = false">Cancel</button>
            <button type="submit" class="btn btn-primary" :disabled="creating">
              <span v-if="creating" class="loading loading-spinner loading-sm"></span>
              Add User
            </button>
          </div>
        </form>
      </div>
      <form method="dialog" class="modal-backdrop"><button @click="showCreate = false">close</button></form>
    </dialog>

    <!-- Search -->
    <div class="mb-4">
      <input v-model="search" type="search" class="input input-bordered w-full max-w-sm" placeholder="Search by name or email…" />
    </div>

    <div class="card bg-base-100 shadow overflow-x-auto">
      <table class="table table-zebra">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Badges</th>
            <th>Status</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="user in filtered" :key="user.id">
            <td class="font-medium">{{ user.full_name }}</td>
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
                <RouterLink :to="`/admin/users/${user.id}/badges`" class="btn btn-xs btn-outline">Badges</RouterLink>
                <button class="btn btn-xs btn-ghost" @click="toggleActive(user)">
                  {{ user.active ? 'Disable' : 'Enable' }}
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="filtered.length === 0">
            <td colspan="6" class="text-center text-base-content/50 py-8">No users found.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { supabase } from '@/lib/supabase'

const users = ref([])
const search = ref('')
const showCreate = ref(false)
const creating = ref(false)
const createError = ref('')
const form = ref({ full_name: '', email: '', role: 'attendee' })

const filtered = computed(() => {
  const q = search.value.toLowerCase()
  if (!q) return users.value
  return users.value.filter(u =>
    u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
  )
})

async function load() {
  const { data } = await supabase
    .from('users')
    .select('*, badge_assignments(id)')
    .order('full_name')
  users.value = data ?? []
}

function extractError(e) {
  return e?.message || e?.details || e?.hint || e?.code
    ? [e.message, e.details, e.code].filter(Boolean).join(' — ')
    : JSON.stringify(e)
}

async function createUser() {
  createError.value = ''
  creating.value = true
  try {
    const { error } = await supabase.from('users').insert({
      full_name: form.value.full_name,
      email: form.value.email,
      role: form.value.role,
      active: true
    })
    if (error) throw error
    showCreate.value = false
    form.value = { full_name: '', email: '', role: 'attendee' }
    await load()
  } catch (e) {
    createError.value = extractError(e) || 'Insert failed — check your admin role and Supabase connection.'
  } finally {
    creating.value = false
  }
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
