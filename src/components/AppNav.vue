<template>
  <div class="navbar bg-base-100 shadow-sm border-b px-4">
    <div class="navbar-start">
      <RouterLink to="/admin" class="text-lg font-bold text-primary">
        UTCVM Seminars
      </RouterLink>
    </div>
    <div class="navbar-center hidden md:flex">
      <ul class="menu menu-horizontal px-1 gap-1">
        <li><RouterLink to="/admin/events" active-class="active">Events</RouterLink></li>
        <li><RouterLink to="/admin/users" active-class="active">Users</RouterLink></li>
      </ul>
    </div>
    <div class="navbar-end gap-2">
      <span class="text-sm text-base-content/60 hidden sm:inline">{{ auth.userEmail }}</span>
      <button class="btn btn-sm btn-ghost" @click="handleLogout">Logout</button>
    </div>
  </div>
</template>

<script setup>
import { useAuthStore } from '@/stores/auth'
import { useRouter } from 'vue-router'

const auth = useAuthStore()
const router = useRouter()

async function handleLogout() {
  await auth.signOut()
  router.push('/login')
}
</script>
