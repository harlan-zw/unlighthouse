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
        trigger: 'text-highlighted hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-(--ui-border-accented)',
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
        base: 'w-full rounded-md bg-muted placeholder:text-dimmed focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'ring-default focus-visible:ring-accented',
          subtle: 'bg-muted ring-default focus-visible:ring-accented',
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
        base: 'w-full rounded-md focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'ring-default focus-visible:ring-accented',
          subtle: 'ring-default focus-visible:ring-accented',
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
        base: 'w-full rounded-md bg-muted placeholder:text-dimmed focus-visible:outline-2 focus-visible:outline-(--ui-border-accented)',
      },
      defaultVariants: {
        color: 'neutral',
      },
      variants: {
        variant: {
          outline: 'ring-default focus-visible:ring-accented',
          subtle: 'bg-muted ring-default focus-visible:ring-accented',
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
  },
})
