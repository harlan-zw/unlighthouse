// Report extraction and route-contract helpers. Cross-route analysis flows
// through the pack system (see core/packs/).

export {
  assertLighthouseResult,
  buildRiplhLhrAttachment,
  decompressLhr,
  type ExtractedRiplhProvenance,
  extractExecutionMetadata,
  extractRiplhProvenance,
  extractRouteData,
  extractRouteMetrics,
  reconcileRoute,
  reconcileToContract,
} from './extract'
export { loadRouteContract, parseRouteContract, type RouteContract, routeContractBlobKey, routeContractBlobKeyForReport } from './route-contracts'
export * from './types'
