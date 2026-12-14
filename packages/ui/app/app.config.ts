export default defineAppConfig({
  ui: {
    colors: {
      primary: 'emerald',
      neutral: 'zinc',
      pro: 'emerald',
    },
    input: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg) placeholder:text-dimmed',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default',
          subtle: 'bg-(--ui-input-bg) ring-default',
        },
      },
    },
    textarea: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg) placeholder:text-dimmed',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default',
          subtle: 'bg-(--ui-input-bg) ring-default',
        },
      },
    },
    select: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg)',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default',
          subtle: 'bg-(--ui-input-bg) ring-default',
        },
      },
    },
  },
})
