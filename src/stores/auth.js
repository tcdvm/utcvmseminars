import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { supabase } from '@/lib/supabase'

export const useAuthStore = defineStore('auth', () => {
  const session = ref(null)
  const profile = ref(null)
  const loading = ref(true)

  const isLoggedIn = computed(() => !!session.value)
  const isAdmin = computed(() => profile.value?.role === 'admin')
  const userEmail = computed(() => session.value?.user?.email)

  async function init() {
    loading.value = true
    const { data } = await supabase.auth.getSession()
    session.value = data.session
    if (session.value) await fetchProfile()
    loading.value = false

    // Must stay synchronous: the callback runs inside Supabase's auth lock, and
    // awaiting a query here deadlocks every later request until a page reload.
    // Fetch the profile on the next tick, after the lock is released.
    supabase.auth.onAuthStateChange((_event, newSession) => {
      session.value = newSession
      if (newSession) {
        setTimeout(fetchProfile, 0)
      } else {
        profile.value = null
      }
    })
  }

  async function fetchProfile() {
    if (!session.value?.user?.email) return
    const { data } = await supabase
      .from('users')
      .select('*')
      .eq('email', session.value.user.email)
      .single()
    profile.value = data
  }

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
  }

  async function signInWithMagicLink(email) {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true }
    })
    if (error) throw error
  }

  async function signOut() {
    await supabase.auth.signOut()
    session.value = null
    profile.value = null
  }

  return { session, profile, loading, isLoggedIn, isAdmin, userEmail, init, signIn, signInWithMagicLink, signOut, fetchProfile }
})
