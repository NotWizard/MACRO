import type { EChartsOption } from 'echarts'

type Axis = { data?: unknown[]; name?: string; type?: string }
type Series = { name?: string; type?: string; data?: unknown[]; silent?: boolean; yAxisIndex?: number }
const list = <T>(value: T | T[] | undefined): T[] => value == null ? [] : Array.isArray(value) ? value : [value]
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const valueText = (v: unknown) => typeof v !== 'number' || !Number.isFinite(v) ? '—'
  : v !== 0 && Math.abs(v) < 0.001 ? (v > 0 ? '<0.001' : '>−0.001') : number.format(v)

// ECharts mirrors category zoom as a percentage/index, NOT a calendar date.
// Link charts only when they actually have the same ordered observation dates.
export function calendarGroup(group: string | undefined, option: EChartsOption) {
  if (!group) return undefined
  const x = list(option.xAxis as Axis | Axis[])[0]
  if (x?.type !== 'category' || !x.data?.length) return undefined
  let hash = 2166136261
  for (const ch of x.data.join('|')) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619)
  return [group, x.data[0], x.data.at(-1), x.data.length, hash >>> 0].join(':')
}

// Read the same display-space values as the chart (including its unit conversion).
export function readingSeries(option: EChartsOption) {
  const x = list(option.xAxis as Axis | Axis[])[0]
  const ys = list(option.yAxis as Axis | Axis[])
  return list(option.series as Series | Series[]).filter(s => !s.silent && s.data?.length).map(s => {
    const y = ys[s.yAxisIndex ?? 0]
    const data = s.data!
    function row(i: number) {
      const raw = data[i]
      const v = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw
      if (s.type === 'radar' && Array.isArray(v)) {
        const radar = list(option.radar)[0]
        return { period: '当前', value: v.map((n, j) => (radar?.indicator?.[j]?.name ?? '') + ' ' + valueText(n)).join('；') }
      }
      if (s.type === 'scatter' && x?.type === 'value' && Array.isArray(v))
        return { period: String(v[2] ?? ('观测 ' + (i + 1))), value: (x?.name ?? '横轴') + ' ' + valueText(v[0]) + '；' + (y?.name ?? '纵轴') + ' ' + valueText(v[1]) }
      const coord = Array.isArray(v) ? v[0] : x?.data?.[i]
      const period = x?.type === 'time' && typeof coord === 'number' ? new Date(coord).toISOString().slice(0, 10) : String(coord ?? (i + 1))
      return { period, value: valueText(Array.isArray(v) ? v[1] : v) }
    }
    function coverage() {
      if (x?.type !== 'category' && x?.type !== 'time') return null
      let first = -1, last = -1, valid = 0
      const breaks: string[] = []
      data.forEach((item, i) => {
        const v = item && typeof item === 'object' && 'value' in item ? item.value : item
        if (!Number.isFinite(Array.isArray(v) ? v[1] : v)) return
        if (first < 0) first = i
        if (last >= 0 && i > last + 1) breaks.push(row(last).period + ' → ' + row(i).period)
        last = i
        valid++
      })
      // Count observations, not expected periods: trading days, monthly joint
      // releases and gap sentinels don't share a common publication calendar.
      return { valid, first: first < 0 ? null : row(first).period, last: last < 0 ? null : row(last).period, breaks }
    }
    return { name: String(s.name ?? '数值'), unit: y?.name ?? '', length: data.length, row, coverage }
  })
}
