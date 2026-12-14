import type { UnlighthouseRouteReport, ValidReportTypes } from '../index.ts'

export interface CliOptions {
  host?: string
  help?: boolean
  urls?: string
  auth?: string
  cookies?: string
  defaultQueryParams?: string
  extraHeaders?: string
  excludeUrls?: string
  includeUrls?: string
  site?: string
  outputPath?: string
  routerPrefix?: string
  throttle?: boolean
  desktop?: boolean
  mobile?: boolean
  device?: string
  cache?: boolean
  version?: boolean
  root?: string
  configFile?: string
  debug?: boolean
  samples?: number
  enableI18nPages?: boolean
  disableI18nPages?: boolean
  enableJavascript?: boolean
  disableJavascript?: boolean
  disableRobotsTxt?: boolean
  disableSitemap?: boolean
  disableDynamicSampling?: boolean
  sitemaps?: string
  userAgent?: string
  auditor?: string
  layer?: string
  history?: boolean
  assert?: boolean
}

export interface CiOptions extends CliOptions {
  budget?: number
  buildStatic?: boolean
  /** cac parses `--reporter false` as the string literal. */
  reporter?: ValidReportTypes | false | 'false'
  lhciHost?: string
  lhciBuildToken?: string
  lhciAuth?: string
  compare?: string | boolean
  compareOutput?: string
}

export type { UnlighthouseRouteReport }
