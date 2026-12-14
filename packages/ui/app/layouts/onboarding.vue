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
}
</style>
