import { RouterProvider } from '@tanstack/react-router'
import { useState, type MouseEvent } from 'react'
import type { Client } from './api.ts'
import { ClientContext } from './hooks.ts'
import { createAppRouter } from './router.tsx'

function skipToContent(event: MouseEvent<HTMLAnchorElement>): void {
  const main = document.getElementById('main')
  if (!main)
    return
  event.preventDefault()
  main.focus()
}

export function App({ client, hash = false }: { client: Client, hash?: boolean }) {
  const [router] = useState(() => createAppRouter(hash))
  return (
    <ClientContext value={client}>
      <a className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:ring-2 focus:ring-ring" href="#main" onClick={skipToContent}>Skip to content</a>
      <RouterProvider router={router} />
    </ClientContext>
  )
}
