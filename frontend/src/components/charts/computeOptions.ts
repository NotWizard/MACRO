import type { EChartsOption } from 'echarts'
import type { ComputeSeries, ComputeMetric, ComputeEntity } from '@/api/compute'
import { chartTheme } from '@/design/echarts.theme'

const currencies: Record<string, string> = { USD: '美元', TWD: '新台币', EUR: '欧元', KRW: '韩元' }
function unitLabel(unit: string, currency?: string | null): string {
  const money = currencies[currency ?? ''] ?? currency ?? ''
  return ({ currency: `亿${money}`, 'currency/share': `${money}/股`, 'USD/GPU-hour': '美元/GPU时',
    'USD/chip': '美元/颗', 'USD/die': '美元/颗裸晶', 'USD/100 par': '美元/百元面值',
    bp: 'bp', days: '天', ratio: '倍' } as Record<string, string>)[unit] ?? unit
}

export function formatCompute(value: number, unit: string, currency?: string | null): string {
  const scaled = value / (unit === 'currency' ? 1e8 : 1)
  return `${scaled.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}${unit === '%' ? '' : ' '}${unitLabel(unit, currency)}`
}

// A periodically captured listing/valuation is evidence for that day only.
const isSnapshot = (s: ComputeSeries) => s.frequency === 'event' || s.metric.startsWith('bond_') || s.metric === 'treasury_matched_yield' ||
  (s.frequency === 'daily' && (s.metric === 'gpu_hour_price' || s.scope === 'market-snapshot'))
function traceStyle(s: ComputeSeries) {
  return {
    type: isSnapshot(s) ? 'scatter' as const : 'line' as const,
    symbol: s.kind === 'guidance' ? 'diamond' : s.kind === 'consensus' ? 'triangle' : 'circle',
    showSymbol: isSnapshot(s) || s.frequency !== 'daily' || s.kind !== 'actual' || s.points.length === 1,
    symbolSize: 5, connectNulls: false, lineStyle: { width: 2, type: 'solid' as const },
  }
}

export function chartPoints(series: ComputeSeries): [string, number | null][] {
  const result: [string, number | null][] = []
  let previous: string | undefined
  for (const point of series.points) {
    if (previous && !isSnapshot(series)) {
      const days = (Date.parse(point.period_end) - Date.parse(previous)) / 86400000
      const limit = series.frequency === 'weekly' ? 10 : series.frequency === 'monthly' ? 45 : ['quarterly', 'ttm'].includes(series.frequency) ? 115 : series.frequency === 'daily' ? 1 : 410
      const weekend = (series.metric === 'price_to_book' || series.metric.startsWith('pb_')) && days === 3 && new Date(previous).getUTCDay() === 5
      if (days > limit && !weekend) result.push([new Date(Date.parse(previous) + 86400000).toISOString().slice(0, 10), null])
    }
    result.push([point.period_end, point.value / (series.unit === 'currency' ? 1e8 : 1)])
    previous = point.period_end
  }
  return result
}

export function computeOption(series: ComputeSeries[], metrics: Record<string, ComputeMetric>, compactLegend = false): EChartsOption {
  const theme = chartTheme()
  const t = { palette: theme.palette, textMuted: theme.colors.text3, border: theme.colors.grid }
  const units = [...new Set(series.map(s => `${s.unit}:${s.currency ?? ''}`))]
  const dates = [...new Set(series.flatMap(s => s.points.map(p => p.period_end)))]
  const singleDate = dates.length === 1
  const nameOf = (s:ComputeSeries) => /^(GETDEPLOYING|SEMIANALYSIS)_/.test(s.entity)
    ? s.entity.replace(/^(GETDEPLOYING|SEMIANALYSIS)_/, '')
    : (metrics[s.metric]?.label ?? s.metric) + (compactLegend && series.filter(x=>x.metric===s.metric).length===1 ? '' : shortScope(s))
      + (s.kind === 'actual' ? '' : s.kind === 'guidance' ? ' · 指引' : s.kind === 'consensus' ? ' · 共识' : ' · 估计')
  const low=series.find(s=>s.metric==='pb_p20_5y'), high=series.find(s=>s.metric==='pb_p80_5y')
  const band = low && high ? (() => {
    const upper = new Map(chartPoints(high))
    const base = chartPoints(low)
    const common = { type:'line' as const, stack:'pb-band', silent:true, z:0, showSymbol:false,
      connectNulls:false, lineStyle:{opacity:0}, tooltip:{show:false}, emphasis:{disabled:true} }
    return [
      {...common, data:base, areaStyle:{opacity:0}},
      {...common, data:base.map(([d,v])=>[d,v!=null && upper.get(d)!=null ? upper.get(d)!-v : null]), areaStyle:{color:t.palette[0],opacity:.10}},
    ]
  })() : []
  return {
    animation: false,
    aria: { enabled: true },
    color: t.palette,
    tooltip: { trigger: 'axis', confine: true, renderMode: 'richText', valueFormatter: v => typeof v === 'number' ? v.toLocaleString('zh-CN', { maximumFractionDigits: 3 }) : String(v ?? '未披露') },
    legend: { type: 'plain', data:series.map(nameOf), bottom: 0, itemGap: 10, textStyle: { color: t.textMuted, fontSize: 10 } },
    grid: { left: 14, right: 16, top: 30, bottom: 75, containLabel: true },
    xAxis: { type: singleDate ? 'category' : 'time', ...(singleDate ? { data: dates } : {}), axisLabel: { color: t.textMuted, fontSize: 10, hideOverlap: true }, axisLine: { lineStyle: { color: t.border } }, splitLine: { show: false } },
    yAxis: units.slice(0, 2).map((key, i) => {
      const [unit, currency] = key.split(':')
      return { type: 'value' as const, name: unitLabel(unit!, currency),
        position: i === 0 ? 'left' as const : 'right' as const, scale: true,
        nameTextStyle: { color: t.textMuted, fontSize: 10, align: 'left' }, axisLabel: { color: t.textMuted, fontSize: 10 },
        splitLine: { show: i === 0, lineStyle: { color: t.border, type: 'dashed' as const } } }
    }),
    series: [...series.map(s => ({ id: s.id, name: nameOf(s),
      ...traceStyle(s),
      yAxisIndex: units.indexOf(`${s.unit}:${s.currency ?? ''}`),
      tooltip: { valueFormatter: (v: unknown) => typeof v === 'number' ? formatCompute(v * (s.unit === 'currency' ? 1e8 : 1), s.unit, s.currency) : '未披露' },
      data: singleDate ? chartPoints(s).map(p => p[1]) : chartPoints(s),
    })),...band],
  }
}

function shortScope(s: ComputeSeries): string {
  const scope = s.scope
  if (scope.includes('Electrical Americas')) return ` · 美洲${scope.includes('rolling') ? 'TTM' : '期末'}`
  if (scope.includes('Electrical Global')) return ` · 全球${scope.includes('rolling') ? 'TTM' : '期末'}`
  if (scope.includes('Combined Electrical')) return ' · 电气合计TTM'
  if (scope.includes('100% share')) return ' · 100%组合'
  if (s.metric === 'gpu_hour_price') return ''
  // Keep differently filed statements separately toggleable in the legend
  // (e.g. Taiwan consolidated TIFRS vs. the issuer's historical IFRS series).
  const basis = ['non-GAAP', 'IFRS', 'TIFRS'].includes(s.basis) ? ' · ' + s.basis : ''
  if (scope === 'consolidated') return `${basis}${s.frequency === 'annual' ? ' · 全年' : ''}`
  const short = scope.split(/[;；]/)[0]!.trim()
  return `${basis} · ${short.length > 18 ? short.slice(0, 17) + '…' : short}`
}

export function compareOption(
  seriesList: ComputeSeries[],
  entities: Record<string, ComputeEntity>,
  metricMeta?: ComputeMetric,
): EChartsOption {
  const theme = chartTheme()
  const t = { palette: theme.palette, textMuted: theme.colors.text3, border: theme.colors.grid }
  const first = seriesList[0]
  const unit = first?.unit ?? metricMeta?.unit ?? ''
  const currency = first?.currency ?? null
  const dates = [...new Set(seriesList.flatMap(s => s.points.map(p => p.period_end)))].sort()
  const singleDate = dates.length === 1
  return {
    animation: false,
    aria: { enabled: true },
    color: t.palette,
    tooltip: {
      trigger: 'axis',
      confine: true,
      renderMode: 'richText',
      valueFormatter: v => typeof v === 'number' ? v.toLocaleString('zh-CN', { maximumFractionDigits: 3 }) : String(v ?? '未披露'),
    },
    legend: { type: 'plain', bottom: 0, itemGap: 12, textStyle: { color: t.textMuted, fontSize: 10 } },
    grid: { left: 14, right: 16, top: 30, bottom: 75, containLabel: true },
    xAxis: {
      type: singleDate ? 'category' : 'time',
      ...(singleDate ? { data: dates } : {}),
      axisLabel: { color: t.textMuted, fontSize: 10, hideOverlap: true },
      axisLine: { lineStyle: { color: t.border } },
      splitLine: { show: false },
    },
    yAxis: [{
      type: 'value',
      name: unitLabel(unit, currency),
      scale: true,
      nameTextStyle: { color: t.textMuted, fontSize: 10, align: 'left' },
      axisLabel: { color: t.textMuted, fontSize: 10 },
      splitLine: { show: true, lineStyle: { color: t.border, type: 'dashed' } },
    }],
    series: seriesList.map(s => {
      const entityName = entities[s.entity]?.name ?? s.entity
      const dupEntity = seriesList.filter(x => x.entity === s.entity).length > 1
      const scopeHint = dupEntity ? shortScope(s) : ''
      const kindHint = s.kind === 'actual' ? '' : s.kind === 'guidance' ? ' · 指引' : s.kind === 'consensus' ? ' · 共识' : ' · 估计'
      return {
        id: s.id,
        name: `${entityName}${scopeHint}${kindHint}`,
        ...traceStyle(s),
        tooltip: {
          valueFormatter: v => typeof v === 'number'
            ? formatCompute(v * (s.unit === 'currency' ? 1e8 : 1), s.unit, s.currency)
            : '未披露',
        },
        data: singleDate ? chartPoints(s).map(p => p[1]) : chartPoints(s),
      }
    }),
  }
}

export function preferredSeries(series: ComputeSeries[]): ComputeSeries[] {
  return series.filter(s => s.frequency !== 'annual' || !series.some(q => q.entity === s.entity && q.metric === s.metric && q.scope === s.scope && q.frequency === 'quarterly'))
}
