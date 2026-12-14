import type { NuxtLinkProps } from 'nuxt/app'
import type { AnchorHTMLAttributes, VNode } from 'vue'
import type { NavigationDestination } from '../shared/navigation'
import { createVNode } from 'vue'
import { NuxtLink } from '#components'

type LinkProps = Omit<NuxtLinkProps, 'to' | 'href'>
  & Omit<AnchorHTMLAttributes, keyof NuxtLinkProps>
  & { to?: NavigationDestination, href?: NavigationDestination }

// Check the destination before Vue expands the component's complete prop map.
export function renderLink(props: LinkProps, children: (() => unknown) | Record<string, () => unknown>): VNode {
  return createVNode(NuxtLink, props, typeof children === 'function'
    ? { default: children }
    : children)
}
