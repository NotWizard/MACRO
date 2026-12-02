import { getJSON } from './client'

export interface ComputePoint {
  entity: string; metric: string; period_start: string | null; period_end: string
  value: number; kind: string; unit: string; currency: string | null; basis: string; scope: string
  frequency: string; source_url: string; source_urls?: string[]; source_locator: string
  source_excerpt: string; published_at: string; observed_at: string; method: string
  source_id: string; definition_version: string
}
export interface ComputeSeries {
  horizons?: {'4w':number|null; '13w':number|null}
  disclosure_note?: string
  id: string; entity: string; metric: string; kind: string; unit: string; currency: string | null
  basis: string; scope: string; frequency: string; points: Pick<ComputePoint, 'period_end' | 'value'>[]; stale?: boolean
}
export type ComputeEvidence = Omit<ComputeSeries, 'points'> & { points: ComputePoint[] }
interface EpsSnapshot { date: string; value: number; url: string }
export interface EpsPilot {
  target: string; period_end: string
  davis?: {target:string; period_end:string; status:string; reason:string; cohorts: {
    vendor:string; basis:string; scope:string; version:string; status:string; reason:string; count:number;
    previous:DavisPoint|null; latest:DavisPoint|null
  }[]}
  cohorts: { vendor: string; basis: string; scope: string; version: string; latest: EpsSnapshot; previous: EpsSnapshot | null; count: number; delta: number | null }[]
}
interface DavisPoint {date:string;eps:number;eps_url:string;close:number|null;close_url:string|null;pe:number|null}
export interface ComputeEntity { id: string; name: string; group: string; currency: string; note: string; tier: string }
export interface ComputeMetric { id: string; label: string; unit: string; description: string; derived: boolean }
export interface ComputeValuationSnapshot {
  forward_pe?: number
  trailing_pe?: number
  ev_to_ebitda?: number
  market_cap?: number
  as_of: string
  currency?: string | null
  source_url?: string
}
export interface ComputePulsePoint {
  value: number
  period_end: string
  unit: string
  currency: string | null
}
export interface ComputePulse {
  key_changes?: { panel: string; lens: string; entity: string; metric: string; series_id: string;
    date: string; previous_date: string; value: number; previous: number; unit: string; currency: string | null }[]
  hyperscaler_capex: {
    entity: string; name: string; currency: string
    cash_capex?: ComputePulsePoint | null
    capex_to_ocf?: ComputePulsePoint | null
    rpo?: ComputePulsePoint | null
  }[]
  earnings_leaders: {
    entity: string; name: string; currency: string
    revenue_yoy?: ComputePulsePoint | null
    gross_margin?: ComputePulsePoint | null
    forward_pe?: ComputePulsePoint | null
  }[]
  odm_momentum: {
    entity: string; name: string; currency: string
    monthly_revenue_3m_yoy?: ComputePulsePoint | null
    monthly_revenue?: ComputePulsePoint | null
  }[]
  rental_snapshot: {
    entity: string; name: string; metric: string
    value: number; unit: string; period_end: string
  }[]
}
export interface ComputePanel {
  lenses?: Record<string, {title: string; note: string; entities: string[]; charts: [string, string[]][]}>
  id: string; title: string; question: string; entities: string[]; charts: [string, string[]][]
  caveat: string; as_of: string | null; series: ComputeSeries[]
  eps_pilot?: Record<string, EpsPilot>
  valuation?: Record<string, ComputeValuationSnapshot>
}
export interface ComputeSource { id: string; name: string; method: string; url: string; cadence: string; history: string; status: string }
export interface ComputeInterpretation { headline: string; evidence: string; watch: string }
export interface ComputeOverview {
  as_of: string; observation_count: number; data_hash: string
  panels: Pick<ComputePanel, 'id' | 'title'>[]; entities: Record<string, ComputeEntity>; metrics: Record<string, ComputeMetric>
  sources: ComputeSource[]
  pulse?: ComputePulse
  analysis: { ts: string; model: string; stale: boolean; payload: { overall: string; panels: Record<string, ComputeInterpretation>; as_of: string; agent: string; summary: { id: string; headline: string; text: string; research_path?: string|null; focus_entity?: string|null }[]; sources: { title: string; url: string }[] } } | null
}
export const computeApi = {
  overview: (signal?: AbortSignal) => getJSON<ComputeOverview>('/compute/overview', { ttlMs: 0, signal }),
  panel: (id: string, version: string, signal: AbortSignal) => getJSON<ComputePanel>(`/compute/panels/${encodeURIComponent(id)}?version=${version}`, { ttlMs: 0, signal }),
  series: (panel: string, id: string, version: string, signal: AbortSignal) => getJSON<ComputeEvidence>(`/compute/panels/${encodeURIComponent(panel)}/series/${encodeURIComponent(id)}?version=${version}`, { ttlMs: 0, signal }),
}
