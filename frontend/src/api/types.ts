// API types — mirror backend Pydantic schemas (regenerable via `npm run gen:api`).

export interface DerivedFrame {
  table: string
  columns: string[]
  records: Array<Record<string, string | number | null>>
}

export interface CycleFrame {
  series: Array<Record<string, string | number | null>>
  latest_phase: string | null
  latest_value: number | null
  value_col: string | null
}

export interface MacroScorePart {
  name: string
  label: string
  value: number | null
  score: number | null
  weight: number
  unit: string
  as_of: string | null
}

export interface MacroScoreComponent {
  key: string
  label: string
  score: number | null
  weight: number
  contribution: number | null
  available: boolean
  parts: MacroScorePart[]
  as_of: string | null
}

export interface MacroScoreAxis {
  key: string
  label: string
  role: string
  weight: number
  score: number | null
  contribution: number | null
  available: boolean
  component_keys: string[]
  as_of: string | null
}

export interface MacroScore {
  version: string
  score: number | null
  label: string
  structure: string
  comparison: { period: string; score: number; snapshot_at: string; change: number
    components: Record<string, { previous_score: number; score_change: number; previous_contribution: number; contribution_change: number }>
  } | null
  pressure: number | null
  pressure_components: Record<string, number | null>
  price_regime?: string
  data_reliability?: number
  divergence?: number
  confidence: number
  freshness: number
  agreement: number
  coverage: number
  dimension_coverage: number
  as_of: string | null
  axes?: Record<string, MacroScoreAxis>
  components: Record<string, MacroScoreComponent>
  positives: string[]
  negatives: string[]
  warnings: string[]
  weights: Record<string, number>
  method: string
}

export interface SignalSummary {
  merrill: Record<string, unknown>
  credit: Record<string, unknown>
  inventory: Record<string, unknown>
  debt: Record<string, unknown>
  macro_score?: MacroScore | null
  cross_lags: Record<string, unknown>
}

export interface RefreshResult {
  status: 'ok' | 'busy' | 'error' | 'unknown'
  msg: string
  ts: string | null
  updated: string[]
  kept_previous: string[]
  busy?: boolean
  // F12：原 detail 会外泄子进程 traceback 与绝对路径，已改为只回 8 位 error_id，
  // 完整详情留在服务端日志里按 id 检索。
  error_id?: string | null
}

export interface SourceHealth {
  attempted?: boolean
  changes?: Record<string, {previous: string | null; latest: string | null; advanced: boolean; revised: boolean}> | null
  table: string
  channel: string
  ok: boolean
  elapsed_s: number | null
  error: string | null
  consecutive_failures: number
  last_success: string | null
  warning: string | null
}

export interface SourcesHealth {
  status: 'green' | 'yellow' | 'red' | 'unknown'
  updated_at: string | null
  sources: SourceHealth[]
}

export interface RealEstateAssessment {
  leverage_space_score?: number
  price_momentum_score?: number
  rate_env_score?: number
  composite_score?: number
  summary?: string
}

export interface RealEstateResponse {
  assessment?: RealEstateAssessment
  [k: string]: unknown
}

export interface CommentaryProvenance {
  model: string | null
  endpoint: string | null
  template_hash: string | null
  data_as_of: Record<string, string | null> | null
  profile: string | null
  generated_at: string | null
}

// M4 批次形状（overall + 6 板块 sections + 出处）；regenerating=true 表示生成在途、
// 展示的是上一批（F10 语义）。
export interface Commentary {
  status: 'ok' | 'generating' | 'empty' | 'error'
  msg: string | null
  hint: string | null
  stale: boolean
  regenerating: boolean
  overall: string
  sections: Record<string, string>
  report: string
  report_status: 'ready' | 'missing'
  report_msg: string | null
  provenance: CommentaryProvenance | null
}

export interface AiProfile {
  name: string
  preset: 'dashscope' | 'deepseek' | 'openrouter' | 'custom'
  endpoint: 'chat_completions' | 'responses'
  base_url: string
  model: string
  temperature: number | null
  source: 'user' | 'env'
  has_key: boolean
}

export interface AiProfileList {
  active_profile: string | null
  profiles: AiProfile[]
}

export interface AiTestResult {
  ok: boolean
  latency_ms: number | null
  error: string | null
}

export interface AiTemplatesOut {
  defaults: Record<string, string>
  overrides: Record<string, string>
  template_hash: string
}

export interface AiTemplatesSaved {
  overrides: Record<string, string>
  template_hash: string
}

export interface CommentaryHistoryItem {
  generated_at: string
  model: string | null
  profile: string | null
  template_hash: string | null
  status: string
  stale: boolean
  overall_preview: string
  report_available: boolean
}

export interface CommentaryHistoryIndex {
  items: CommentaryHistoryItem[]
}

export interface PhaseFlip {
  framework: string            // merrill | credit | inventory | debt
  prev: string | null
  curr: string | null
}

export interface SignalHistoryRow {
  ts: string
  data_as_of: string | null
  macro_score: number | null
  macro_label: string | null
  macro_pressure: number | null
  macro_confidence: number | null
  score_version: string | null
  merrill: string | null
  credit: string | null
  inventory: string | null
  debt: string | null
  flips: PhaseFlip[]
}

export interface SignalHistory {
  items: SignalHistoryRow[]
}

// ---------- CRCL 监控 ----------
export interface CrclPoint { date: string; value: number }

export interface CrclMetric {
  label: string
  unit: string
  source: string
  freq: string
  points: CrclPoint[]
}

export interface CrclOverview {
  snapshots: Record<string, Record<string, number | string | null>>
  alert_summary: {
    triggered: Array<{ rule: string; level: string; status: string; message: string }>
    levels: Record<string, string>
    rule_count: number
  }
  last_run: { run_id: string; source: string; status: string; message: string; duration_ms: number; ts: string } | null
  metric_labels: Record<string, [string, string, string, string]>
}

export interface CrclEvent {
  date: string
  category: string
  title: string
  detail: string
  source: string
  status: string
}

export interface CrclAlertRule {
  rule: string
  level: string
  description: string
  status: string
  message: string
  ts: string | null
}

export interface CrclLogRow {
  run_id: string
  source: string
  status: string
  message: string
  duration_ms: number
  ts: string
}

export interface CrclFundamentals {
  updated_at?: string
  flags?: Record<string, boolean>
  quarters?: Array<Record<string, number | string | null>>
  annual?: Array<Record<string, number | string | null>>
  presale?: Record<string, number>
  arc?: {
    as_of: string
    assets_b?: number | null
    usdc_volume_min_b?: number | null
    daily_transactions_approx?: number | null
    source: string
  } | null
  second_curve?: {
    arc_gas?: Array<{ month: string; network_fees_usdc: number; circle_fees_usdc?: number | null; source: string }>
    arc_gas_reference?: { month: string; average_daily_usdc: number; days_covered: number; source: string } | null
    arc_rwa?: { as_of: string; balance_m: number; scope?: 'provider_sample' | 'verified_assets'; coverage: string; source: string } | null
    institutions?: Array<{ as_of: string; institution: string; product: string; stage: string; evidence: string; source: string; source_label: string }>
    b2b_payments?: { period: string; verified_b2b_m: number; classified_payments_m: number; coverage: string; source: string } | null
  } | null
  error?: string
}
