<script setup lang="ts">
const { variant = 'mono', size = 'md' } = defineProps<{
  variant?: 'mono' | 'beacon' | 'active'
  size?: 'sm' | 'md' | 'lg'
}>()

const sizeClass = computed(() => {
  switch (size) {
    case 'sm': return 'size-5'
    case 'lg': return 'size-10'
    case 'md':
    default: return 'size-7'
  }
})

const arcOpacities = computed(() => {
  if (variant === 'mono')
    return ['opacity-65', 'opacity-40', 'opacity-20'] as const
  return ['opacity-90', 'opacity-60', 'opacity-35'] as const
})
</script>

<template>
  <svg
    viewBox="0 0 48 48"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    class="shrink-0 text-highlighted"
    :class="sizeClass"
  >
    <!-- Concentric beacon arcs around the lantern window -->
    <g stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
      <path
        d="M16.91 25.54 A9 9 0 1 1 31.09 25.54"
        :class="[arcOpacities[0], variant === 'active' ? 'brand-arc brand-arc-1' : '']"
      />
      <path
        d="M13.76 28 A13 13 0 1 1 34.24 28"
        :class="[arcOpacities[1], variant === 'active' ? 'brand-arc brand-arc-2' : '']"
      />
      <path
        d="M10.6 30.47 A17 17 0 1 1 37.4 30.47"
        :class="[arcOpacities[2], variant === 'active' ? 'brand-arc brand-arc-3' : '']"
      />
    </g>

    <!-- Lighthouse roof and lantern room -->
    <path d="M24 13.2 L29.6 16.9 H18.4 Z" fill="currentColor" />
    <path
      fill-rule="evenodd"
      clip-rule="evenodd"
      d="M20.4 17.5 H27.6 V22.6 H20.4 Z M24 18.1 A1.9 1.9 0 1 0 24 21.9 A1.9 1.9 0 1 0 24 18.1 Z"
      fill="currentColor"
    />
    <path d="M19 22.6 H29 V24 H19 Z" fill="currentColor" />

    <!-- Tapering tower with diagonal stripes and arched doorway -->
    <path d="M19.8 24 H28.2 L28.74 27.6 L18.92 29.8 Z" fill="currentColor" />
    <path d="M18.65 31.6 L29.02 29.4 L29.62 33.4 L18.05 35.6 Z" fill="currentColor" />
    <path
      fill-rule="evenodd"
      clip-rule="evenodd"
      d="M17.78 37.4 L29.89 35.2 L30.8 41.2 H17.2 Z M22.3 41.2 V38.9 A1.7 1.7 0 0 1 25.7 38.9 V41.2 Z"
      fill="currentColor"
    />

    <!-- Horizon base -->
    <path
      d="M8.5 43.2 Q24 39.4 39.5 43.2 Q24 41.4 8.5 43.2 Z"
      fill="currentColor"
      class="opacity-40"
    />
  </svg>
</template>

<style scoped>
@media (prefers-reduced-motion: no-preference) {
  .brand-arc {
    animation: brand-arc-pulse 2.4s ease-in-out infinite;
  }

  .brand-arc-1 {
    animation-delay: 0ms;
  }

  .brand-arc-2 {
    animation-delay: 260ms;
  }

  .brand-arc-3 {
    animation-delay: 520ms;
  }
}

@keyframes brand-arc-pulse {
  0%,
  100% {
    opacity: 0.25;
  }
  50% {
    opacity: 0.95;
  }
}
</style>
