import type { EChartsOption } from 'echarts'

type Axis = { data?: unknown[]; name?: string; type?: string }
type Series = { name?: string; type?: string; data?: unknown[]; silent?: boolean; yAxisIndex?: number }
const list = <T>(value: T | T[] | undefined): T[] => value == null ? [] : Array.isArray(value) ? value : [value]
const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 3 })
const valueText = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? number.format(v) : '—'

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
    return { name: String(s.name ?? '数值'), unit: y?.name ?? '', length: data.length, row }
  })
}
