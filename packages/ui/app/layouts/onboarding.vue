<template>
  <UiFocusedSurface id="main-content" tabindex="-1" :show-exit="false" class="onboarding-surface min-h-dvh">
    <div class="relative z-10 w-full max-w-xl">
      <slot />
    </div>
  </UiFocusedSurface>
</template>

<style scoped>
.onboarding-surface {
  --greydient-twilight: var(--greydient-ash);
  --ui-card-bg: color-mix(in oklab, var(--ui-bg-elevated) 35%, var(--ui-bg));
  --ui-card-bg-emphasis: color-mix(in oklab, var(--ui-bg-elevated) 45%, var(--ui-bg));
}
</style>
