import { useEffect, useState } from 'react'
import { api } from '@/api/client'

export const TABS = [
  { id: 'overview', label: '总览与估值拆解', hash: '' },
  { id: 'reserve', label: '第一曲线 · 储备与竞争', hash: '#crcl-reserve' },
  { id: 'transition', label: '第二曲线 · 转型证据', hash: '#crcl-transition' },
  { id: 'events', label: '里程碑与告警', hash: '#crcl-alerts' },
] as const
export type Tab = (typeof TABS)[number]['id']
export const tabFromHash = (hash: string): Tab => TABS.find((t) => hash === t.hash)?.id ?? 'overview'

// Reserve overlays need one server-aligned sampling grid: separately downsampled
// USDC and market totals can land on different dates. Reuse the complete group
// on a later overview visit. Arc, alert details and logs never load on overview.
const metrics = (keys: string, maxPoints?: number) => (signal: AbortSignal) =>
  api.getCrclMetrics(keys, { signal }, maxPoints).then((v) => v.metrics)
const loaders = {
  overview: (signal: AbortSignal) => api.getCrclOverview({ signal }),
  fundamentals: (signal: AbortSignal) => api.getCrclFundamentals({ signal, ttlMs: 0 }),
  price: metrics('crcl_close,usdc_circ,treasury_3m'),
  competition: metrics(
    'crcl_close,btc_close,usdc_circ,usdt_circ,stablecoin_total,treasury_3m,treasury_6m,treasury_1y',
    5000, // Detailed view: retain all currently stored days even when the reader zooms in.
  ),
  arc: metrics('arc_tvl,arc_stablecoins,arc_dex_volume', 5000),
  events: async (signal: AbortSignal) => {
    const v = await api.getCrclEvents({ signal, ttlMs: 0 })
    if ('error' in v) throw new Error('里程碑资料校验失败')
    return v
  },
  alerts: (signal: AbortSignal) => api.getCrclAlerts({ signal }),
  logs: (signal: AbortSignal) => api.getCrclLogs(60, { signal }),
}

// Retain successful reads while switching sections. Aborted or failed reads
// are never cached as successes. A completed refresh invalidates every part.
function usePart<T>(fetcher: (s: AbortSignal) => Promise<T>, enabled: boolean, epoch: number) {
  const [version, retry] = useState(0)
  const [state, set] = useState<{ epoch: number; version: number; data?: T; error?: string }>()
  const current = state?.epoch === epoch && state.version === version ? state : undefined
  const pending = enabled && !current
  useEffect(() => {
    if (!pending) return
    const controller = new AbortController()
    void fetcher(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) set({ epoch, version, data })
      },
      (e) => {
        if (!controller.signal.aborted) set({ epoch, version, error: e instanceof Error ? e.message : '读取失败' })
      },
    )
    return () => controller.abort()
  }, [pending, epoch, version, fetcher])
  return {
    data: current?.data,
    error: enabled ? current?.error : undefined,
    pending,
    retry: () => retry((n) => n + 1),
  }
}

export function useCircleData(tab: Tab, logsOpen: boolean, epoch: number) {
  const competition = usePart(loaders.competition, tab === 'reserve', epoch)
  const overviewPrice = usePart(loaders.price, tab === 'overview' && !competition.data, epoch)
  return {
    overview: usePart(loaders.overview, true, epoch),
    fundamentals: usePart(loaders.fundamentals, tab !== 'events', epoch),
    price: { ...overviewPrice, data: competition.data ?? overviewPrice.data },
    competition,
    arc: usePart(loaders.arc, tab === 'transition', epoch),
    events: usePart(loaders.events, tab === 'events', epoch),
    alerts: usePart(loaders.alerts, tab === 'events', epoch),
    logs: usePart(loaders.logs, tab === 'events' && logsOpen, epoch),
  }
}
export type Queries = ReturnType<typeof useCircleData>
export const sourceLabels: Record<keyof Queries, string> = {
  overview: '估值与采集摘要',
  fundamentals: '季度财报',
  price: '价格与流通量',
  competition: '稳定币竞争与利率',
  arc: 'Arc 日频指标',
  events: '里程碑',
  alerts: '告警明细',
  logs: '采集日志',
}
