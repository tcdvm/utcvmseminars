<template>
  <div class="min-h-screen bg-base-200">
    <AppNav v-if="showNav" />
    <RouterView />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import AppNav from '@/components/AppNav.vue'

const route = useRoute()
const auth = useAuthStore()
auth.init()

// Show nav only on admin pages
const showNav = computed(() =>
  route.path.startsWith('/admin') && auth.isLoggedIn
)
</script>
