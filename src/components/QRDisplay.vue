<template>
  <div class="flex flex-col items-center gap-2">
    <img v-if="dataUrl" :src="dataUrl" :alt="alt" :width="size" :height="size" class="rounded-lg" />
    <div v-else class="skeleton" :style="{ width: size + 'px', height: size + 'px' }" />
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue'
import QRCode from 'qrcode'

const props = defineProps({
  value: { type: String, required: true },
  size: { type: Number, default: 200 },
  alt: { type: String, default: 'QR Code' }
})

const dataUrl = ref('')

async function generate() {
  if (!props.value) return
  dataUrl.value = await QRCode.toDataURL(props.value, {
    width: props.size,
    margin: 2,
    color: { dark: '#1a1a1a', light: '#ffffff' }
  })
}

onMounted(generate)
watch(() => props.value, generate)
</script>
