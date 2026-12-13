// D-049: every scan link lands directly on the scan root (`/sites/{slug}/scans/{id}`),
// regardless of status — live progress and completed overview share the same view,
// and `/overview` redirects here for existing bookmarks.

export function scanLinkPath(siteSlug: string, scanId: string): string {
  return `/sites/${siteSlug}/scans/${scanId}`
}
