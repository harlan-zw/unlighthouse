export default defineAppConfig({
  designSystem: {
    atmosphere: {
      grain: true,
      bloomMask: true,
    },
  },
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
          outline: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg)',
          subtle: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg)',
        },
      },
    },
    accordion: {
      slots: {
        trigger: 'text-highlighted hover:bg-(--ui-hover-bg)',
      },
    },
    tooltip: {
      slots: {
        content: 'bg-(--ui-overlay-bg) text-highlighted ring-default rounded-lg',
        arrow: 'fill-[var(--ui-overlay-bg)]',
      },
    },
    popover: {
      slots: {
        content: 'ui-popover-content bg-(--ui-overlay-bg) ring-accented',
      },
    },
    dropdownMenu: {
      slots: {
        content: 'ui-popover-content bg-(--ui-overlay-bg) ring-accented',
      },
    },
    selectMenu: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg)',
        content: 'bg-(--ui-overlay-bg) ring-accented ui-popover-content',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg)',
          subtle: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg)',
        },
      },
    },
    modal: {
      slots: {
        content: 'bg-(--ui-card-bg)',
      },
    },
  },
})
