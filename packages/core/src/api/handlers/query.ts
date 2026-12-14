// query.routes handler — cross-scan route query.

import type { ScanRoute } from '@unlighthouse/contracts/types/atoms'
import type { Handler } from './types'
import { QueryRoutes, QuerySql } from '@unlighthouse/contracts/commands'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import {
  DEFAULT_SQL_LIMIT,
  prepareReadOnlySql,
  sanitizeSqlErrorMessage,
  UNLIGHTHOUSE_SQL_NOTES,
} from '../../storage/sql-guard'
import {
  applyRouteFilter,
  applyRouteRegexFallback,
  applyRouteSort,
  compileUrlPattern,
  listScanRoutes,
  projectRoute,
  routeFilterForStorage,
} from './route-results'

// INTERNAL: not used by the UI; kept for power users and test coverage (d029).
export const queryRoutes: Handler<typeof QueryRoutes> = {
  command: QueryRoutes,
  async run(input, ctx) {
    // Validate regex syntax upfront so invalid patterns fail consistently with INPUT_INVALID.
    compileUrlPattern(input.urlPattern)

    const projection = input.projection
    // Single-scan path: push the filter / sort / pagination straight to
    // storage. The drizzle adapter emits real SQL — a 10k-route scan
    // filtered to 50 reads 50 rows from disk, not 10k. When urlPattern is a
    // regex, pagination is applied after regex filtering so pages are exact.
    if (input.scanId) {
      const page = await listScanRoutes(ctx.storage.routes, input.scanId, {
        page: input.page,
        pageSize: input.pageSize,
        device: input.device,
        filter: input.filter,
        urlPattern: input.urlPattern,
        sort: input.sort,
      })

      let items = page.items
      if (projection?.length)
        items = items.map(route => projectRoute(route, projection))
      return QueryRoutes.output.parse({
        items,
        total: page.total,
        page: input.page,
        pageSize: input.pageSize,
      })
    }

    // Cross-scan path: aggregate rows from every matching scan, then
    // filter/sort/page in JS. Push-down doesn't help here because the
    // result is a union across scans — SQL would need a UNION ALL
    // query the storage port doesn't expose. Multi-device scans store the
    // primary device on `scans.device` (e.g. 'mobile') while containing
    // desktop rows in `scan_routes`, so only filter device at the route layer.
    let pool: ScanRoute[] = []
    const scans = await ctx.storage.scans.list({
      site: input.site,
      branch: input.branch,
      pageSize: 500,
    })
    const filterForStorage = routeFilterForStorage(input.filter, input.urlPattern)
    for (const scan of scans.items) {
      const res = await ctx.storage.routes.listForScan(scan.scanId, {
        page: 1,
        pageSize: 10_000,
        device: input.device,
        filter: filterForStorage,
      })
      pool.push(...res.items)
    }

    pool = applyRouteRegexFallback(pool, input.urlPattern, filterForStorage)

    let filtered = applyRouteSort(applyRouteFilter(pool, input.filter), input.sort)

    if (projection?.length)
      filtered = filtered.map(route => projectRoute(route, projection))

    const start = (input.page - 1) * input.pageSize
    const items = filtered.slice(start, start + input.pageSize)
    return QueryRoutes.output.parse({
      items,
      total: filtered.length,
      page: input.page,
      pageSize: input.pageSize,
    })
  },
}

export const querySql: Handler<typeof QuerySql> = {
  command: QuerySql,
  async run(input, ctx) {
    const executor = ctx.storage.sql
    if (!executor) {
      throw new UnlighthouseError({
        code: ErrorCodes.NOT_SUPPORTED,
        message: 'SQL queries require a SQLite or libSQL storage backend.',
      })
    }

    if (input.schema && input.sql) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: 'Pass either `schema: true` or `sql`, not both.',
      })
    }

    if (input.schema) {
      try {
        const tables = await executor.schema()
        return QuerySql.output.parse({
          mode: 'schema',
          engine: executor.engine,
          tables,
          notes: [...UNLIGHTHOUSE_SQL_NOTES],
        })
      }
      catch (err) {
        if (err instanceof UnlighthouseError)
          throw err
        throw new UnlighthouseError({
          code: ErrorCodes.INPUT_INVALID,
          message: sanitizeSqlErrorMessage(err),
          cause: err,
        })
      }
    }

    if (!input.sql) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: 'Provide a read-only `sql` query or set `schema: true` to inspect tables.',
      })
    }

    const preparedSql = prepareReadOnlySql(input.sql)
    const limit = input.limit ?? DEFAULT_SQL_LIMIT

    try {
      const result = await executor.query(preparedSql, { limit })
      return QuerySql.output.parse({
        mode: 'query',
        columns: result.columns,
        rows: result.rows,
        meta: {
          rowCount: result.rowCount,
          truncated: result.truncated,
          queryMs: result.queryMs,
          engine: result.engine,
        },
      })
    }
    catch (err) {
      if (err instanceof UnlighthouseError)
        throw err
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: sanitizeSqlErrorMessage(err),
        cause: err,
      })
    }
  },
}
