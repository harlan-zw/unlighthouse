import type { RouteLocationAsPathGeneric, RouteLocationAsRelative } from 'vue-router'

// Keep named routes and their params typed. URL paths stay open, like string URLs.
// Vue props cannot expand every generated path variant in a large RouteMap.
export type NavigationDestination = string | RouteLocationAsRelative | RouteLocationAsPathGeneric
