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
    accordion: {
      slots: {
        trigger: 'text-highlighted hover:bg-(--ui-hover-bg) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
      },
    },
    tabs: {
      slots: {
        trigger: 'text-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
        content: 'w-full rounded-md focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
        indicator: 'rounded-full',
      },
      defaultVariants: {
        color: 'neutral',
      },
      compoundVariants: [
        {
          color: 'primary',
          variant: 'pill',
          class: {
            trigger: 'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
          },
        },
        {
          color: 'neutral',
          variant: 'pill',
          class: {
            trigger: 'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
          },
        },
        {
          color: 'primary',
          variant: 'link',
          class: {
            trigger: 'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
          },
        },
        {
          color: 'neutral',
          variant: 'link',
          class: {
            trigger: 'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
          },
        },
      ],
    },
    input: {
      slots: {
        root: 'w-full',
        base: 'w-full rounded-md bg-(--ui-input-bg) placeholder:text-dimmed focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default focus-visible:ring-accented',
          subtle: 'bg-(--ui-input-bg) ring-default focus-visible:ring-accented',
        },
      },
      compoundVariants: [
        {
          color: 'neutral',
          variant: ['outline', 'subtle'],
          class: 'outline-(--ui-border-accented) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented) focus-visible:ring-accented',
        },
      ],
    },
    select: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
        content: 'ui-popover-content bg-(--ui-overlay-bg) ring-accented',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg) focus-visible:ring-accented',
          subtle: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg) focus-visible:ring-accented',
        },
      },
      compoundVariants: [
        {
          color: 'neutral',
          variant: ['outline', 'subtle'],
          class: 'outline-(--ui-border-accented) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented) focus-visible:ring-accented',
        },
      ],
    },
    selectMenu: {
      slots: {
        base: 'w-full rounded-md bg-(--ui-input-bg) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
        content: 'ui-popover-content bg-(--ui-overlay-bg) ring-accented',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg) focus-visible:ring-accented',
          subtle: 'bg-(--ui-input-bg) ring-default hover:bg-(--ui-hover-bg) focus-visible:ring-accented',
        },
      },
      compoundVariants: [
        {
          color: 'neutral',
          variant: ['outline', 'subtle'],
          class: 'outline-(--ui-border-accented) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented) focus-visible:ring-accented',
        },
      ],
    },
    textarea: {
      slots: {
        root: 'w-full',
        base: 'w-full rounded-md bg-(--ui-input-bg) placeholder:text-dimmed focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'bg-(--ui-input-bg) ring-default focus-visible:ring-accented',
          subtle: 'bg-(--ui-input-bg) ring-default focus-visible:ring-accented',
        },
      },
      compoundVariants: [
        {
          color: 'neutral',
          variant: ['outline', 'subtle'],
          class: 'outline-(--ui-border-accented) focus-visible:outline-2 focus-visible:outline-(--ui-border-accented) focus-visible:ring-accented',
        },
      ],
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
    contextMenu: {
      slots: {
        content: 'ui-popover-content bg-(--ui-overlay-bg) ring-accented',
      },
    },
    modal: {
      slots: {
        content: 'bg-(--ui-card-bg)',
      },
    },
  },
})
