<template>
  <div class="min-h-screen flex items-center justify-center bg-base-200">
    <div class="card w-full max-w-sm bg-base-100 shadow-xl">
      <div class="card-body">
        <h2 class="card-title text-2xl mb-2">Admin Login</h2>
        <p class="text-base-content/60 text-sm mb-4">Friday Seminar Attendance</p>

        <form @submit.prevent="handleLogin" class="flex flex-col gap-3">
          <div class="form-control">
            <label class="label"><span class="label-text">Email</span></label>
            <input
              v-model="email"
              type="email"
              placeholder="admin@example.com"
              class="input input-bordered"
              required
              autocomplete="email"
            />
          </div>
          <div class="form-control">
            <label class="label"><span class="label-text">Password</span></label>
            <input
              v-model="password"
              type="password"
              placeholder="••••••••"
              class="input input-bordered"
              required
              autocomplete="current-password"
            />
          </div>

          <div v-if="error" class="alert alert-error text-sm py-2">
            {{ error }}
          </div>

          <button
            type="submit"
            class="btn btn-primary mt-2"
            :class="{ loading: submitting }"
            :disabled="submitting"
          >
            Sign In
          </button>
        </form>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = useRouter()
const auth = useAuthStore()

const email = ref('')
const password = ref('')
const error = ref('')
const submitting = ref(false)

async function handleLogin() {
  error.value = ''
  submitting.value = true
  try {
    await auth.signIn(email.value, password.value)
    await auth.fetchProfile()
    if (!auth.isAdmin) {
      await auth.signOut()
      error.value = 'This account does not have admin access.'
      return
    }
    router.push('/admin')
  } catch (e) {
    error.value = e.message || 'Login failed'
  } finally {
    submitting.value = false
  }
}
</script>
