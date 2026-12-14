// sites.* commands — persistent multi-site registry managed by the host.
// Sites are user-curated targets surfaced in the dashboard; scans/history are
// joined against them by URL.

import { z } from 'zod'
import { UrlSchema } from '../types/atoms'
import { defineCommand } from './define'

export const SiteSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: UrlSchema,
  group: z.string().nullable(),
  createdAt: z.iso.datetime(),
})
export type Site = z.infer<typeof SiteSchema>

export const SitesList = defineCommand({
  name: 'sites.list',
  description: 'List stored sites managed by this host.',
  input: z.object({}),
  output: z.object({
    sites: z.array(SiteSchema),
  }),
})

export const SitesCreate = defineCommand({
  name: 'sites.create',
  description: 'Create or update a site by id.',
  input: z.object({
    name: z.string().optional(),
    url: UrlSchema,
    group: z.string().nullable().optional(),
  }),
  output: z.object({ site: SiteSchema }),
  // Persistent registry mutation. Adding ghost sites across restarts is a
  // hostile-agent vector; site setup belongs in the UI / CLI.
  mcp: { hidden: true },
})

export const SitesDelete = defineCommand({
  name: 'sites.delete',
  description: 'Delete a site by id.',
  input: z.object({
    id: z.string(),
  }),
  output: z.object({
    id: z.string(),
    deleted: z.literal(true),
  }),
  exitCodes: { SITE_NOT_FOUND: 64 },
  // Destructive — pairs with history.delete in the "agent has no business
  // deleting user data" category.
  mcp: { hidden: true },
})
