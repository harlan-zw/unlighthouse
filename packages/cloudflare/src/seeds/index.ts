import type { SeedSource } from '@unlighthouse/contracts/ports'
import type { Seed } from '@unlighthouse/contracts/types/atoms'
import { normaliseUrl } from '@unlighthouse/core/util/i18n'

export * from './sitemap'

/**
 * Fuse multiple SeedSources into one, dropping URLs already yielded.
 *
 * Finite-seed consumers do not have Crawlee's request-queue deduplication, and
 * `manualSeeds([site])` overlaps the site root that `workerSitemapSeeds` also
 * emits. Dedup here so the homepage is not audited twice per scan.
 */
export function fuseSeedsDedup(sources: SeedSource[]): SeedSource {
  return {
    async* seeds(): AsyncIterable<Seed> {
      const seen = new Set<string>()
      for (const src of sources) {
        for await (const seed of src.seeds()) {
          const canonical = normaliseUrl(seed.url) ?? seed.url
          if (seen.has(canonical))
            continue
          seen.add(canonical)
          yield { ...seed, url: canonical }
        }
      }
    },
  }
}
