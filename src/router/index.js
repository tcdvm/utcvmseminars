import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const routes = [
  {
    path: '/',
    redirect: '/admin'
  },
  {
    path: '/login',
    component: () => import('@/views/Login.vue'),
    meta: { public: true }
  },
  {
    path: '/admin',
    component: () => import('@/views/admin/Dashboard.vue'),
    meta: { requiresAdmin: true }
  },
  {
    path: '/admin/events',
    component: () => import('@/views/admin/Events.vue'),
    meta: { requiresAdmin: true }
  },
  {
    path: '/admin/events/:id',
    component: () => import('@/views/admin/EventDetail.vue'),
    meta: { requiresAdmin: true }
  },
  {
    path: '/admin/users',
    component: () => import('@/views/admin/Users.vue'),
    meta: { requiresAdmin: true }
  },
  {
    path: '/admin/users/:id/badges',
    component: () => import('@/views/admin/BadgeAssignment.vue'),
    meta: { requiresAdmin: true }
  },
  {
    path: '/kiosk/:eventId/:readerId',
    component: () => import('@/views/Kiosk.vue'),
    meta: { public: true }
  },
  {
    path: '/checkin',
    component: () => import('@/views/MobileCheckin.vue'),
    meta: { public: true }
  },
  {
    path: '/dashboard/:eventId',
    component: () => import('@/views/PublicDashboard.vue'),
    meta: { public: true }
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()

  // Wait for initial auth load
  if (auth.loading) {
    await new Promise(resolve => {
      const unwatch = setInterval(() => {
        if (!auth.loading) {
          clearInterval(unwatch)
          resolve()
        }
      }, 50)
    })
  }

  if (to.meta.requiresAdmin) {
    if (!auth.isLoggedIn) return '/login'
    if (!auth.isAdmin) return '/login'
  }
})

export default router
