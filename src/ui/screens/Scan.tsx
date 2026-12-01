import { useCallback, useEffect, useState } from 'react'
import { ErrorState, isActive, Skeleton } from '../components/controls.tsx'
import { Pad, TopBar } from '../components/layout.tsx'
import { useScope } from '../scope.tsx'
import { IssuesPage } from './Issues.tsx'
import { LiveScanPage } from './LiveScan.tsx'

export function ScanPage() {
  const { scan, error } = useScope()
  const [live, setLive] = useState(false)
  const [left, setLeft] = useState(false)
  const leave = useCallback(() => setLeft(true), [])
  const active = scan ? isActive(scan.status) : false
  useEffect(() => {
    if (active)
      setLive(true)
  }, [active])

  if (error && !scan)
    return <><TopBar crumbs={[{ label: 'Scan' }]} /><ErrorState error={error} /></>
  if (!scan)
    return <><TopBar crumbs={[{ label: '…' }]} /><Pad><Skeleton lines={6} height={44} /></Pad></>
  if ((active || live) && !left)
    return <LiveScanPage onLeave={leave} />
  return <IssuesPage />
}
