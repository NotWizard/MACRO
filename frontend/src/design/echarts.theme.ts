// ECharts theme — "Ink & Newsprint" 双主题（暗 Deep Warm Charcoal / 亮 FT Newsprint Cream）。
// COLORS/PALETTE 等颜色随主题切换：全部经 chartTheme() 按当前主题即时取值（调用方为纯函数，
// 页面 option computed 依赖 themeVersion 触发重建）。

import { isLight } from '@/stores/theme'

const DARK = {
  colors: {
    bg: '#111110',
    card: '#1c1b19',
    grid: 'rgba(235, 229, 218, 0.06)',
    gridHi: 'rgba(235, 229, 218, 0.11)',
    border: 'rgba(235, 229, 218, 0.14)',
    text: '#efece6',
    text2: '#b5b0a6',
    text3: '#948e84',
    text4: '#8a857b',
    accent: '#49a6ad',
    accentHi: '#68bcc2',
    accentInk: '#0b1718',
    accentSoft: 'rgba(73, 166, 173, 0.13)',
    up: '#46b889',
    down: '#e06c65',
    warn: '#dfa34d',
    info: '#7ba4d9',
    tooltipBg: 'rgba(20, 19, 17, 0.94)',
    zoomTrack: 'rgba(235, 229, 218, 0.045)',
    zoomFill: 'rgba(73, 166, 173, 0.14)',
    zoomHandle: '#49a6ad',
    zoomMove: 'rgba(73, 166, 173, 0.35)',
    zoomDataLine: 'rgba(181, 176, 166, 0.25)',
    zoomDataArea: 'rgba(181, 176, 166, 0.07)',
    pointer: 'rgba(73, 166, 173, 0.38)',
  },
  // The same ten series identities in both themes; never borrow the UI accent or status green.
  palette: ['#729aff', '#ffb35f', '#b599ff', '#46d5a2', '#ff8dba', '#55ccdc', '#ff8275', '#c7ce75', '#b6c1d5', '#d7a5d3'],
}

const LIGHT = {
  colors: {
    bg: '#f6f2eb',
    card: '#fcfaf6',
    grid: 'rgba(38, 33, 27, 0.08)',
    gridHi: 'rgba(38, 33, 27, 0.14)',
    border: 'rgba(38, 33, 27, 0.15)',
    text: '#1c1a17',
    text2: '#433e37',
    text3: '#635d54',
    text4: '#6c665d',
    accent: '#0d6e75',
    accentHi: '#095257',
    accentInk: '#fcfaf6',
    accentSoft: 'rgba(13, 110, 117, 0.10)',
    up: '#187953',
    down: '#c0392b',
    warn: '#a86412',
    info: '#2d5f9a',
    tooltipBg: 'rgba(252, 250, 246, 0.96)',
    zoomTrack: 'rgba(38, 33, 27, 0.06)',
    zoomFill: 'rgba(13, 110, 117, 0.12)',
    zoomHandle: '#0d6e75',
    zoomMove: 'rgba(13, 110, 117, 0.30)',
    zoomDataLine: 'rgba(99, 93, 84, 0.30)',
    zoomDataArea: 'rgba(99, 93, 84, 0.08)',
    pointer: 'rgba(13, 110, 117, 0.35)',
  },
  palette: ['#2f5bff', '#b45309', '#7c3aed', '#047857', '#be185d', '#087c98', '#cb342c', '#68751e', '#475569', '#96568a'],
}

export type ChartTheme = { colors: typeof DARK.colors; palette: string[] }

/** 当前主题的图表色板（暗/亮）。 */
export function chartTheme(): ChartTheme {
  return isLight() ? LIGHT : DARK
}

// Common axis style — equivalent to CHART_DEFAULTS.xaxis (spike crosshair etc.)
export const baseAxis = (extra: Record<string, unknown> = {}) => ({
  axisLine: { lineStyle: { color: chartTheme().colors.border } },
  axisTick: { show: false },
  axisLabel: { color: chartTheme().colors.text3, fontSize: 11 },
  splitLine: { show: true, lineStyle: { color: chartTheme().colors.grid, type: 'dashed' as const } },
  ...extra,
})

// Format a date-ish axis value to YYYY-MM-DD (drop any time component).
// Tolerates Date objects, ISO strings, and plain date strings; passes through
// anything that isn't date-like (so value axes / scatter are unaffected).
export function fmtDate(v: unknown): string {
  if (v == null) return ''
  const s = v instanceof Date ? v.toISOString() : String(v)
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s
}

// 轴刻度日期按时间跨度抽稀：>8 年标年份，且标在「每年第一个出现的类目」上——
// 不能写死 1 月：NBS 月度财政等序列 1 月不发布（无 2019-01 类目），写死会整年丢标签。
// interval 必须为 0（让 formatter 看到每个类目；auto 抽样会漏掉首月）。空串标签零宽度。
// 2.5–8 年标到月（月月唯一）；更短保留全日。tooltip 表头始终全日。
function axisDateFormatter(data: unknown[]): (v: unknown) => string {
  const ts = data.map((d) => Date.parse(String(d))).filter((t) => !Number.isNaN(t))
  const spanYears = ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / (365.25 * 864e5) : 0
  const idxOf = new Map(data.map((d, i) => [fmtDate(d), i]))
  return (v: unknown) => {
    const s = fmtDate(v)
    if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return s
    if (spanYears > 8) {
      const i = idxOf.get(s) ?? 0
      const prev = i > 0 ? String(fmtDate(data[i - 1])) : ''
      return prev.slice(0, 4) === s.slice(0, 4) ? '' : s.slice(0, 4)
    }
    if (spanYears > 2.5) return s.slice(0, 7)
    return s
  }
}

/** >8 年跨度走 interval:0 + formatter 门控（见 axisDateFormatter 注释）。 */
function isLongSpan(data: unknown[]): boolean {
  const ts = data.map((d) => Date.parse(String(d))).filter((t) => !Number.isNaN(t))
  return ts.length > 1 && (Math.max(...ts) - Math.min(...ts)) / (365.25 * 864e5) > 8
}

// Axis tooltip formatter — forces the date header to YYYY-MM-DD (no H:M:S,
// which ECharts can otherwise inject when the category looks date-like) and
// renders each series with a clean number. Only used for trigger:'axis'.
function fmtNum(v: unknown): string {
  if (v == null || v === '' || (typeof v === 'number' && Number.isNaN(v))) return '—'
  if (typeof v === 'number' && v !== 0 && Math.abs(v) < 0.005) return v > 0 ? '<0.01' : '>−0.01'
  return typeof v === 'number' ? v.toFixed(2) : String(v)
}
export const axisTooltipFormatter = (params: any): string => {
  const arr = Array.isArray(params) ? params : [params]
  if (!arr.length) return ''
  const p0 = arr[0]
  const header = fmtDate(p0.axisValue ?? p0.name)
  let html = `<div style="font-weight:600;margin-bottom:4px">${header}</div>`
  for (const p of arr) {
    const v = (Array.isArray(p.value) ? p.value[p.value.length - 1] : p.value)
    const name = p.seriesName ?? ''
    const unitMatch = name.match(/ \((%|‰|pp|亿元|亿美元|美元|万人)\)$/)
    const unit = unitMatch?.[1] ?? ''
    const value = fmtNum(v)
    const suffix = value === '—' || !unit ? '' : unit === 'pp' ? ' pp' : unit
    html += `<div>${p.marker ?? ''} ${unitMatch ? name.slice(0, -unitMatch[0].length) : name}: <b>${value}${suffix}</b></div>`
  }
  return html
}

// Default dataZoom — slider (bottom) + inside (drag on chart). Applied only to
// category (time) axes so scatter/radar are unaffected.
const dataZoomForCategory = (option: Record<string, any>) => {
  const xa = option.xAxis
  const isCategory = Array.isArray(xa) ? xa.some((x) => x?.type === 'category') : xa?.type === 'category'
  if (!isCategory) return undefined
  const C = chartTheme().colors
  return [
    {
      type: 'slider', xAxisIndex: 0, bottom: 6, height: 14,
      borderColor: 'transparent', backgroundColor: C.zoomTrack,
      fillerColor: C.zoomFill,
      handleStyle: { color: C.zoomHandle, borderColor: 'transparent' },
      moveHandleStyle: { color: C.zoomMove },
      dataBackground: { lineStyle: { color: C.zoomDataLine }, areaStyle: { color: C.zoomDataArea } },
      textStyle: { color: C.text3, fontSize: 9 },
      labelFormatter: (v: unknown) => fmtDate(v),
    },
    // inside: drag-to-pan/zoom stays, but the mouse wheel is disabled so it
    // can't be triggered by accident while scrolling the page. Zoom via the
    // slider (below) or a click-drag on the chart instead.
    {
      type: 'inside', xAxisIndex: 0,
      zoomOnMouseWheel: false, moveOnMouseWheel: false,
    },
  ]
}

// Force category axes whose data looks date-like to render with span-aware labels.
const applyDateFormat = (merged: Record<string, any>) => {
  const xa = merged.xAxis
  const fmt = (ax: any) => {
    if (!ax || ax.type !== 'category' || !Array.isArray(ax.data) || !ax.data.length) return
    if (!/^\d{4}-\d{2}-\d{2}/.test(String(ax.data[0]))) return
    // 日期类目轴一律关闭纵向 splitLine（避免 >8 年 interval:0 画出密集竖栅格）
    ax.splitLine = { ...(ax.splitLine || {}), show: false }
    ax.axisLabel = {
      ...(ax.axisLabel || {}),
      formatter: axisDateFormatter(ax.data),
      // interval:0 让 formatter 看到每个类目（auto 抽样会跳过首月导致整年丢标签）；
      // hideOverlap 再把过密的年份标签抽稀（空串零宽度不参与重叠计算）。
      ...(isLongSpan(ax.data) ? { interval: 0 } : {}),
      hideOverlap: true,
    }
  }
  if (Array.isArray(xa)) xa.forEach(fmt)
  else fmt(xa)
}

// Chart "layout" defaults merged into every chart option (≈ _apply_layout).
// tooltip / legend are deep-merged so a builder that sets its own tooltip
// (e.g. scatter trigger:'item') keeps the theme's colors/confine.
export function applyTheme(option: Record<string, any>): Record<string, any> {
  const C = chartTheme().colors
  const seriesCount = Array.isArray(option.series) ? option.series.filter((s: any) => s?.name).length : 0
  const legendHidden = option.legend?.show === false
  const topSpace = legendHidden ? 36 : (seriesCount >= 4 && seriesCount <= 6 ? 62 : seriesCount > 6 ? 48 : 42)
  const base = {
    backgroundColor: 'transparent',
    color: chartTheme().palette,
    textStyle: { color: C.text2, fontFamily: 'inherit', fontSize: 12 },
    grid: { left: 52, right: 24, top: topSpace, bottom: 60 },   // +bottom room for dataZoom, +top clears 1–2 row legends
    tooltip: {
      trigger: 'axis',
      confine: true,        // keep tooltip inside the chart container (fix: clipped tooltips)
      appendToBody: true,    // render to <body> so ancestor overflow can't clip it
      backgroundColor: C.tooltipBg,
      borderColor: C.border,
      borderWidth: 1,
      padding: [8, 12],
      extraCssText: 'border-radius:10px;backdrop-filter:blur(6px);box-shadow:0 8px 24px rgba(0,0,0,0.25);font-variant-numeric:tabular-nums;',
      textStyle: { color: C.text, fontSize: 12 },
      axisPointer: {
        type: 'cross',
        lineStyle: { color: C.pointer, type: 'dashed' },
        crossStyle: { color: C.pointer, type: 'dashed' },
        label: { backgroundColor: C.tooltipBg, borderColor: C.border, color: C.text2 },
      },
    },
    legend: {
      textStyle: { color: C.text2, fontSize: 11 },
      top: 0,
      // Let ECharts draw the series glyph (stroke, bar or diamond), not identical dots.
      itemWidth: 22,
      itemHeight: 8,
      inactiveColor: C.text4,
    },
    aria: {
      enabled: true,
      label: { description: '时间序列图表，详见 tooltip 与图例' },
    },
  }
  const merged: Record<string, any> = { ...base, ...option }
  merged.tooltip = { ...base.tooltip, ...(option.tooltip || {}) }
  merged.legend = {
    ...base.legend,
    ...(seriesCount > 6 && !option.legend?.type ? {
      type: 'scroll',
      pageIconColor: C.text2,
      pageIconInactiveColor: C.text4,
      pageTextStyle: { color: C.text3, fontSize: 10 },
    } : {}),
    ...(option.legend || {}),
  }
  merged.dataZoom = option.dataZoom ?? dataZoomForCategory(option)
  // force the date header (no H:M:S) in axis tooltips + the crosshair axis label
  if (merged.tooltip?.trigger === 'axis' && !option.tooltip?.formatter) {
    merged.tooltip.formatter = axisTooltipFormatter
  }
  if (merged.tooltip?.axisPointer) {
    merged.tooltip.axisPointer.label = {
      ...(merged.tooltip.axisPointer.label || {}),
      formatter: ({ value }: { value: unknown }) =>
        typeof value === 'number' && !Number.isInteger(value) ? fmtNum(value) : fmtDate(value),
    }
  }
  applyDateFormat(merged)
  // A solid stroke cannot show an observation surrounded by nulls. Mark just
  // those isolated values (including zero), without joining across a gap.
  for (const trace of Array.isArray(merged.series) ? merged.series : []) {
    if (trace.type !== 'line' || trace.connectNulls || !Array.isArray(trace.data)) continue
    if (trace.showSymbol !== false && trace.symbol !== 'none') continue
    const observed = (i: number) => Number.isFinite(trace.data[i])
    const isolated = new Set<number>()
    for (let i = 0; i < trace.data.length; i++) {
      if (observed(i) && !observed(i - 1) && !observed(i + 1)) isolated.add(i)
    }
    if (isolated.size) {
      trace.symbol = 'circle'
      trace.showSymbol = true
      trace.showAllSymbol = true
      trace.symbolSize = (_: unknown, p: { dataIndex: number }) => isolated.has(p.dataIndex) ? 5 : 0
    }
  }
  return merged
}
