import type { CrclFundamentals, CrclPoint } from '@/api/types'

export type Quarter = NonNullable<CrclFundamentals['quarters']>[number]
export const fmtNum = (v: number | null | undefined, digits = 2) => (v == null ? '—' : v.toFixed(digits))
export const fmtTs = (ts: string | null | undefined) => (ts ? ts.replace('T', ' ').replace('Z', '') : '—')

interface TileDelta {
  text: string
  dir?: 'up' | 'down' | 'flat'
}

export function seriesDelta(pts: CrclPoint[] | undefined, daysBack: number): number | null {
  if (!pts || pts.length < 2) return null
  const last = pts[pts.length - 1]
  const target = new Date(last.date).getTime() - daysBack * 86400000
  let best = pts[0]
  let bestDiff = Math.abs(new Date(best.date).getTime() - target)
  for (const pt of pts) {
    const diff = Math.abs(new Date(pt.date).getTime() - target)
    if (diff < bestDiff) {
      best = pt
      bestDiff = diff
    }
  }
  if (best.value <= 0 || bestDiff > 7 * 86400000) return null
  return (last.value / best.value - 1) * 100
}
export const pctChip = (label: string, v: number | null): TileDelta =>
  v == null
    ? { text: `${label} —` }
    : { text: `${label} ${v >= 0 ? '+' : ''}${v.toFixed(1)}%`, dir: v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat' }

export const num = (q: Record<string, number | string | null> | null | undefined, k: string): number | null => {
  const v = q?.[k]
  return typeof v === 'number' ? v : null
}

export const scaled = (q: Quarter | undefined, key: string, scale = 1) => {
  const value = num(q, key)
  return value == null ? null : value * scale
}
export function priorQuarter(qs: Quarter[]) {
  const ord = (p: unknown) =>
    typeof p === 'string' && /^\d{4}Q[1-4]$/.test(p) ? Number(p.slice(0, 4)) * 4 + Number(p.slice(-1)) : NaN
  const last = qs.at(-1),
    prior = qs.at(-2)
  return last && prior && ord(last.period) - ord(prior.period) === 1 ? prior : undefined
}
export function priorDisclosure(q: Quarter | undefined, k: string, scale: number, digits: number, unit: string) {
  const v = scaled(q, k, scale)
  return { text: v == null ? '上季无可比值' : q?.period + '：' + fmtNum(v, digits) + unit }
}
export function revenue(q: Quarter | undefined) {
  const other = num(q, 'other_revenue_m'),
    total = num(q, 'total_revenue_m'),
    oneOff = num(q, 'nonreserve_one_off_m') ?? 0
  const adjusted = other != null && oneOff <= other ? other - oneOff : null
  const share = num(q, 'adjusted_nonreserve_share_pct')
  const tip =
    adjusted != null && total != null && total > oneOff && share != null
      ? `本季金额均为百万美元。分子：其他收入 ${other} − 已知一次性 ${oneOff} = ${Number(adjusted.toFixed(3))}；分母：总收入 ${total} − 同一笔 ${oneOff} = ${Number((total - oneOff).toFixed(3))}。两者相除 × 100% = ${fmtNum(share)}%。这不是经常性服务收入的占比。`
      : '分子是扣掉已知一次性项目后的其他收入；分母是扣掉同一笔金额后的总收入。未单列的经常性服务收入不能用这个比例推算。'
  return { other, total, oneOff, adjusted, share, tip }
}
export function estimate(
  usdcB: number | null,
  mcapB: number | null,
  baseYield: number | null,
  distRatio: number | null,
  annualOpexB: number | null,
  rateDeltaBp: number,
  multipleX: number,
  deductOpex: boolean,
) {
  if (usdcB == null || baseYield == null || distRatio == null) return null
  const scenarioYield = Math.max(0, baseYield + rateDeltaBp / 100)
  const grossReserveRevB = usdcB * (scenarioYield / 100)
  const netAfterDistB = grossReserveRevB * (1 - distRatio / 100)
  const annualBaseEarningsB = deductOpex && annualOpexB != null ? netAfterDistB - annualOpexB : netAfterDistB
  const reserveImpliedValueB = Math.max(0, annualBaseEarningsB) * multipleX
  const optionPremiumB = mcapB != null ? mcapB - reserveImpliedValueB : null
  const optionSharePct =
    mcapB != null && mcapB > 0 && optionPremiumB != null ? (optionPremiumB / mcapB) * 100 : null
  const per25bpGrossB = usdcB * 0.0025
  const per25bpNetB = per25bpGrossB * (1 - distRatio / 100)

  return {
    usdcB,
    mcapB,
    baseYield,
    scenarioYield,
    distRatio,
    annualOpexB,
    grossReserveRevB,
    netAfterDistB,
    annualBaseEarningsB,
    reserveImpliedValueB,
    optionPremiumB,
    optionSharePct,
    per25bpGrossB,
    per25bpNetB,
  }
}

export const LEVEL_STYLE: Record<string, { ring: string; badge: string; label: string }> = {
  yellow: { ring: 'border-warn', badge: 'bg-warn-soft text-warn', label: '黄色警报' },
  red: { ring: 'border-down', badge: 'bg-down-soft text-down', label: '红色警报' },
  confirm: { ring: 'border-up', badge: 'bg-up-soft text-up', label: '确认信号' },
}
export const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  triggered: { text: '已触发', cls: 'bg-down-soft text-down' },
  ok: { text: '未触发', cls: 'bg-card text-text-2 border border-border' },
  not_due: { text: '未到检查点', cls: 'bg-card text-text-2 border border-border' },
  insufficient_data: { text: '数据不足', cls: 'bg-warn-soft text-warn' },
  not_evaluated: { text: '未评估', cls: 'bg-card text-text-3 border border-border' },
}
export const CATEGORY_CLS: Record<string, string> = {
  财报: 'bg-accent-soft text-accent',
  监管: 'bg-warn-soft text-warn',
  宏观: 'bg-surface text-info border border-border',
  里程碑: 'bg-up-soft text-up',
  合作: 'bg-surface text-text-2 border border-border',
  检查点: 'bg-down-soft text-down',
}
export const EVENT_STATUS_CLS: Record<string, string> = {
  已发生: 'text-text-4',
  进行中: 'text-info',
  待观察: 'text-warn',
  待验证: 'text-up',
  计划: 'text-text-3',
}
