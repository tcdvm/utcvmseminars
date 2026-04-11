<template>
  <div class="p-6 max-w-3xl mx-auto">
    <RouterLink to="/admin/users" class="btn btn-ghost btn-sm mb-4">← Users</RouterLink>

    <div v-if="loading" class="flex justify-center py-20">
      <span class="loading loading-spinner loading-lg"></span>
    </div>

    <div v-else-if="!user" class="alert alert-error">User not found.</div>

    <div v-else>
      <h1 class="text-3xl font-bold mb-1">Badge Assignment</h1>
      <p class="text-base-content/60 mb-6">{{ user.full_name }} · {{ user.email }}</p>

      <!-- Scan new badge -->
      <div class="card bg-base-100 shadow mb-6">
        <div class="card-body">
          <h2 class="card-title text-base">Assign New Badge</h2>
          <p class="text-sm text-base-content/60">
            Tap the NFC badge on the reader (it will type the UID), or enter the UID manually below. Press Enter to assign.
          </p>

          <!-- Hidden keyboard-wedge capture input -->
          <input
            ref="hiddenInput"
            v-model="captureBuffer"
            class="sr-only"
            @keydown.enter.prevent="handleCapture"
            @blur="refocusCapture"
            autocomplete="off"
            aria-label="UID capture"
          />

          <div class="flex gap-2 mt-3">
            <input
              v-model="manualUid"
              type="text"
              class="input input-bordered flex-1 font-mono"
              placeholder="UID (e.g. A1B2C3D4) — type or tap badge"
              @keydown.enter.prevent="assignManual"
              autocomplete="off"
            />
            <button class="btn btn-primary" @click="assignManual" :disabled="!manualUid.trim() || assigning">
              <span v-if="assigning" class="loading loading-spinner loading-sm"></span>
              Assign
            </button>
          </div>

          <div v-if="assignResult" class="alert mt-3 text-sm py-2"
            :class="assignResult.ok ? 'alert-success' : 'alert-error'">
            {{ assignResult.message }}
          </div>
        </div>
      </div>

      <!-- Current badges -->
      <div class="card bg-base-100 shadow">
        <div class="card-body">
          <h2 class="card-title text-base">Assigned Badges ({{ badges.length }})</h2>
          <div class="divide-y">
            <div v-for="b in badges" :key="b.id" class="py-3 flex items-center gap-3">
              <div>
                <code class="font-mono font-semibold">{{ b.uid }}</code>
                <div class="text-xs text-base-content/50 mt-0.5">Assigned {{ fmtDate(b.created_at) }}</div>
              </div>
              <div class="ml-auto flex gap-2 items-center">
                <div class="badge" :class="b.active ? 'badge-success' : 'badge-error'">
                  {{ b.active ? 'active' : 'inactive' }}
                </div>
                <button class="btn btn-xs btn-ghost" @click="toggleBadge(b)">
                  {{ b.active ? 'Deactivate' : 'Activate' }}
                </button>
                <button class="btn btn-xs btn-ghost text-error" @click="deleteBadge(b.id)">Remove</button>
              </div>
            </div>
            <div v-if="badges.length === 0" class="py-6 text-sm text-base-content/50">
              No badges assigned yet. Tap a badge or enter UID above.
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { supabase } from '@/lib/supabase'

const route = useRoute()
const userId = route.params.id

const loading = ref(true)
const user = ref(null)
const badges = ref([])
const manualUid = ref('')
const captureBuffer = ref('')
const hiddenInput = ref(null)
const assigning = ref(false)
const assignResult = ref(null)

function fmtDate(ts) {
  return new Date(ts).toLocaleDateString()
}

function refocusCapture() {
  // Re-focus after a short delay to avoid fighting with clicks
  setTimeout(() => hiddenInput.value?.focus(), 100)
}

async function handleCapture() {
  const uid = captureBuffer.value.trim()
  captureBuffer.value = ''
  if (!uid) return
  manualUid.value = uid
  await doAssign(uid)
}

async function assignManual() {
  const uid = manualUid.value.trim()
  if (!uid) return
  await doAssign(uid)
}

async function doAssign(uid) {
  assigning.value = true
  assignResult.value = null
  try {
    // Check if UID already exists for any user
    const { data: existing } = await supabase
      .from('badge_assignments')
      .select('*, users(full_name)')
      .eq('uid', uid)
      .single()

    if (existing) {
      if (existing.user_id === userId) {
        assignResult.value = { ok: false, message: `UID ${uid} is already assigned to this user.` }
      } else {
        assignResult.value = { ok: false, message: `UID ${uid} is already assigned to ${existing.users?.full_name ?? 'another user'}.` }
      }
      return
    }

    const { error } = await supabase.from('badge_assignments').insert({
      user_id: userId,
      uid: uid.toUpperCase(),
      active: true
    })
    if (error) throw error
    assignResult.value = { ok: true, message: `Badge ${uid} assigned successfully.` }
    manualUid.value = ''
    await loadBadges()
  } catch (e) {
    assignResult.value = { ok: false, message: e.message }
  } finally {
    assigning.value = false
    setTimeout(() => { assignResult.value = null }, 5000)
  }
}

async function toggleBadge(badge) {
  await supabase.from('badge_assignments').update({ active: !badge.active }).eq('id', badge.id)
  await loadBadges()
}

async function deleteBadge(id) {
  if (!confirm('Remove this badge assignment?')) return
  await supabase.from('badge_assignments').delete().eq('id', id)
  await loadBadges()
}

async function loadBadges() {
  const { data } = await supabase
    .from('badge_assignments')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  badges.value = data ?? []
}

onMounted(async () => {
  loading.value = true
  const { data } = await supabase.from('users').select('*').eq('id', userId).single()
  user.value = data
  await loadBadges()
  loading.value = false
  hiddenInput.value?.focus()
})

onUnmounted(() => {})
</script>
