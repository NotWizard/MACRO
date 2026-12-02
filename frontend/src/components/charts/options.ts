// ECharts option builders — one per chart family. Pure functions: records in,
// option out. Each applies the Terminal Fintech theme (≈ _apply_layout).

import { applyTheme, axisTooltipFormatter, baseAxis, chartTheme } from '@/design/echarts.theme'
import { phaseColor, phaseLabel } from '@/design/phases'
import { hexA, mergePhaseSegments } from './utils'
import type { EChartsOption, LineSeriesOption, ScatterSeriesOption } from 'echarts'

type Rec = Record<string, string | number | null>

// applyTheme lives in echarts.theme.ts and is typed Record<string, any>, so a
// mistyped option key passed straight to it is invisible. Wrap it once with an
// EChartsOption-typed parameter: every builder now runs its option literal
// through this seam, so `markLine`→`marklLine` (and friends) is a compile error,
// and each builder can honestly return EChartsOption.
const themed = (option: EChartsOption): EChartsOption => applyTheme(option)

/** 列 key → 中文图例名（NBS / 央行 / NIFD 官方术语；CPI/PPI/M2/PMI/LPR/GDP 等
 *  特有名词保留英文缩语）。未收录的 key 原样回退。 */
const COL_ZH: Record<string, string> = {
  cpi_yoy: 'CPI同比', cpi_mom: 'CPI环比',
  ppi_yoy: 'PPI同比', ppi_mom: 'PPI环比',
  m2_yoy: 'M2同比', m1_yoy: 'M1同比', m0_yoy: 'M0同比',
  m2_m1_spread: 'M2-M1剪刀差',
  pmi_official: '官方PMI', pmi_caixin: '财新PMI',
  pmi_non_mfg: '非制造业PMI', pmi_caixin_svc: '财新服务业PMI',
  ip_yoy: '工业增加值同比', gdp_yoy: 'GDP同比',
  household: '居民部门', non_fin_corp: '非金融企业部门',
  gov_total: '政府部门', gov_central: '中央政府', gov_local: '地方政府',
  real_economy: '实体经济部门',
  lpr_1y: 'LPR 1年', lpr_5y: 'LPR 5年', real_rate: '实际利率', bond_10y: '10年期国债',
  total: '社融增量', sf_stock_yoy: '近12月社融增量同比',
  new_rmb_loan: '新增人民币贷款', loan_yoy: '新增贷款同比',
  urbanization_rate: '城镇化率', population: '年末总人口',
  birth_rate: '出生率', natural_growth_rate: '自然增长率',
  credit_impulse: '信贷脉冲',
  revenue_cum: '财政收入(累计)', revenue_cum_yoy: '财政收入累计同比',
  expenditure_cum: '财政支出(累计)', expenditure_cum_yoy: '财政支出累计同比',
  exports_yoy: '出口同比(美元)', imports_yoy: '进口同比(美元)',
  trade_balance: '贸易差额', us_ism_pmi: '美国ISM制造业PMI',
}
const zh = (col: string): string => COL_ZH[col] ?? col
const withUnit = (name: string, unit: string) => unit ? `${name} (${unit})` : name
const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const bottomXAxis = () => {
  const axis = baseAxis()
  return { ...axis, axisLine: { ...axis.axisLine, onZero: false }, splitLine: { show: false } }
}
const dualGrid = { left: 12, right: 12, top: 42, bottom: 47, containLabel: true }

// For ordered, monthly source tables only (never daily markets or quarterly
// releases). Category axes otherwise draw Dec → Feb as consecutive months.
// Empty slots belong to the view; they are not observations or DB backfills.
export function monthlySlots(rows: Rec[]): Rec[] {
  const result: Rec[] = []
  let previous: number | undefined
  for (const row of rows) {
    const date = String(row.date)
    const month = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1
    if (previous !== undefined) {
      for (let m = previous + 1; m < month; m++) {
        result.push({ date: Math.floor(m / 12) + '-' + String(m % 12 + 1).padStart(2, '0') + '-01' })
      }
    }
    previous = month
    result.push(row)
  }
  return result
}

export function trimEmptyEdges(rows: Rec[], cols: string[]): Rec[] {
  const hasValues = (row: Rec) => cols.some((col) => numeric(row[col]))
  const first = rows.findIndex(hasValues)
  if (first < 0) return []
  let end = rows.length
  while (!hasValues(rows[end - 1])) end--
  return rows.slice(first, end)
}

// Use the same tick position for zero on both axes; scales stay independent.
function sharedZeroRanges(series: (string | number | null)[][]) {
  const bounds = series.map((s) => {
    const values = s.filter(numeric)
    return { down: -Math.min(0, ...values), up: Math.max(0, ...values) }
  })
  const hasNegative = bounds.some((b) => b.down > 0)
  const hasPositive = bounds.some((b) => b.up > 0)
  const negative = !hasNegative ? 0 : !hasPositive ? 5 : Math.max(1, Math.min(4,
    Math.round(5 * Math.max(...bounds.map(({ down, up }) => down / (down + up || 1))))))
  const positive = 5 - negative
  return bounds.map(({ down, up }) => {
    const raw = Math.max(negative ? down / negative : 0, positive ? up / positive : 0) || 1
    const power = 10 ** Math.floor(Math.log10(raw))
    const interval = ([1, 2, 2.5, 5, 10].find((n) => n * power >= raw) ?? 10) * power
    return { min: negative ? -negative * interval : 0, max: positive * interval, interval }
  })
}

const zeroLine = (label = '共同零线'): LineSeriesOption['markLine'] => ({
  silent: true, symbol: 'none',
  lineStyle: { color: chartTheme().colors.text3, type: 'dashed', width: 1 },
  label: { formatter: label, position: 'insideEndTop', fontSize: 10, color: chartTheme().colors.text3 },
  data: [{ yAxis: 0 }],
})

/** M2 observations and their trend keep real monthly gaps; the background encodes cycle phase. */
export function buildCreditM2Chart(derived: Rec[], cycle: Rec[]): EChartsOption {
  const { palette: PALETTE } = chartTheme()
  const rows = trimEmptyEdges(derived, ['m2_yoy'])
  const dates = rows.map((r) => r.date as string)
  const m2 = rows.map((r) => r.m2_yoy)
  const trendByDate = new Map(cycle.map((r) => [r.date as string, r.m2_trend as number | null]))
  const trend = dates.map((d) => trendByDate.get(d) ?? null)

  const segs = mergePhaseSegments(cycle).filter((s) => s.phase !== 'neutral')
  const phaseBg = segs.map((s): [{ xAxis: string; itemStyle: { color: string } }, { xAxis: string }] => [
    { xAxis: s.x0, itemStyle: { color: hexA(phaseColor(s.phase), 0.08) } },
    { xAxis: s.x1 },
  ])
  return themed({
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
    yAxis: { type: 'value', ...baseAxis({ name: '%', scale: true }) },
    series: [
      {
        name: withUnit('M2同比', '%'),
        type: 'line', smooth: false, connectNulls: false, symbol: 'none',
        data: m2, itemStyle: { color: PALETTE[0] }, lineStyle: { color: PALETTE[0], width: 2.5 },
        areaStyle: { opacity: 0.1 },
        markArea: { silent: true, data: [...phaseBg] },
      },
      {
        name: withUnit('M2趋势', '%'),
        type: 'line', connectNulls: false, symbol: 'none',
        data: trend, itemStyle: { color: PALETTE[1] }, lineStyle: { color: PALETTE[1], width: 2, type: 'solid' },
      },
    ],
  })
}

/** Credit impulse — M2 growth minus its trailing trend, in percentage points. */
export function buildCreditImpulseChart(cycle: Rec[]): EChartsOption {
  const { palette: PALETTE } = chartTheme()
  const dates = cycle.map((r) => r.date as string)
  const impulse = cycle.map((r) => r.credit_impulse as number | null)
  return themed({
    xAxis: { type: 'category', data: dates, ...baseAxis() },
    yAxis: { type: 'value', ...baseAxis({ name: 'pp' }) },
    series: [
      {
        name: withUnit('M2 信贷脉冲', 'pp'), type: 'bar',
        data: impulse,
        itemStyle: { color: hexA(PALETTE[0], 0.8) },
      },
    ],
  })
}

/** Dual-axis line for genuinely different units, e.g. PMI vs IP growth. */
export function buildDualAxisLine(
  derived: Rec[], a: string, b: string,
  aColor?: string, bColor?: string,
  aName?: string, bName?: string,
): EChartsOption {
  const { palette: PALETTE } = chartTheme()
  const aCol = aColor ?? PALETTE[0]
  const bCol = bColor ?? PALETTE[1]
  const rows = trimEmptyEdges(derived, [a, b])
  const dates = rows.map((r) => r.date as string)
  const rightUnit = b.endsWith('_yoy') ? '%' : ''
  const rightValues = rows.map((r) => r[b])
  const showRightZero = rightUnit === '%' && rightValues.some((v) => numeric(v) && v < 0)
  return themed({
    grid: dualGrid,
    xAxis: { type: 'category', data: dates, boundaryGap: false, ...bottomXAxis() },
    yAxis: [
      { type: 'value', name: aName ?? zh(a), scale: true, ...baseAxis() },
      { type: 'value', name: withUnit(bName ?? zh(b), rightUnit), scale: !showRightZero, ...baseAxis({ splitLine: { show: false } }),
        // 右轴名默认向右越界被裁（「工业增加值同…」）；右对齐让文本向左收进图区
        nameTextStyle: { align: 'right' } },
    ],
    series: [
      { name: aName ?? zh(a), type: 'line', yAxisIndex: 0, connectNulls: false, symbol: 'none',
        data: rows.map((r) => r[a]),
        itemStyle: { color: aCol }, lineStyle: { color: aCol, width: 2.5 } },
      { name: withUnit(bName ?? zh(b), rightUnit), type: 'line', yAxisIndex: 1, connectNulls: false, symbol: 'none',
        data: rightValues, markLine: showRightZero ? zeroLine('右轴 0%') : undefined,
        itemStyle: { color: bCol }, lineStyle: { color: bCol, width: 2.2, type: 'solid' } },
    ],
  })
}

/** Stacked area — multiple series stacked (e.g. leverage by sector). */
export function buildStackedArea(
  derived: Rec[], cols: string[],
): EChartsOption {
  const { palette: PALETTE } = chartTheme()
  const dates = derived.map((r) => r.date as string)
  return themed({
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
    yAxis: { type: 'value', ...baseAxis({ name: '%' }) },
    series: cols.map((c, i): LineSeriesOption => {
      const color = PALETTE[i % PALETTE.length]
      return {
        name: withUnit(zh(c), '%'), type: 'line', stack: 'total', connectNulls: false, symbol: 'none',
        itemStyle: { color },          // legend marker + area fill use the same color as the line
        areaStyle: { opacity: 0.12 }, // no explicit color → inherits itemStyle.color
        lineStyle: { width: 1.5, color },
        data: derived.map((r) => r[c]),
      }
    }),
  })
}

/** Scatter quadrant — x vs y coloured by phase (Merrill clock / inventory).
 *  Reference lines (PMI 50 / CPI 2% / …) live as markLine on an empty helper
 *  series — ECharts only renders markLine that is a child of a series.
 *  hline/vline 用 null 表示「不画」（0 是合法值：美林的零线就是 vline=0）。
 *  quadrantLabels: 四象限角落标注 {tl,tr,bl,br}（含相位色微染色底），不传则不画。 */
export function buildScatterQuadrant(
  cycle: Rec[], xKey: string, yKey: string,
  xLabel: string, yLabel: string, hline: number | null = null, vline: number | null = null,
  quadrantLabels?: { tl?: string; tr?: string; bl?: string; br?: string },
): EChartsOption {
  const { colors: COLORS } = chartTheme()
  const byPhase = new Map<string, ([number, number] | [number, number, string])[]>()
  for (const r of cycle) {
    const x = r[xKey] as number | null
    const y = r[yKey] as number | null
    if (x == null || y == null) continue
    const p = (r.phase as string) ?? 'unknown'
    if (!byPhase.has(p)) byPhase.set(p, [])
    byPhase.get(p)!.push(r.date ? [x, y, String(r.date)] : [x, y])
  }
  const refLines: Array<{ yAxis: number } | { xAxis: number }> = []
  if (hline != null) refLines.push({ yAxis: hline })
  if (vline != null) refLines.push({ xAxis: vline })

  // 四象限染色 + 角落标注：基于数据范围 pad 出四个矩形，标签放在各自内侧角落
  const helper: Record<string, unknown> = {
    type: 'scatter', data: [], silent: true,
    markLine: {
      silent: true, symbol: 'none',
      lineStyle: { type: 'dashed', color: COLORS.text3, width: 1 },
      label: { show: false },   // 端点数值标签是噪声（零线/荣枯线无需标值）
      data: refLines,
    },
  }
  let xBounds = {}, yBounds = {}
  if (quadrantLabels && hline != null && vline != null) {
    const points = Array.from(byPhase.values()).flat()
    const xs = points.map(([x]) => x).filter(numeric)
    const ys = points.map(([, y]) => y).filter(numeric)
    if (xs.length && ys.length) {
      const padX = (Math.max(...xs) - Math.min(...xs)) * 0.05 || 1
      const padY = (Math.max(...ys) - Math.min(...ys)) * 0.08 || 1
      function bounds(values: number[], reference: number, pad: number) {
        const low = Math.min(...values, reference) - pad
        const high = Math.max(...values, reference) + pad
        const step = 10 ** Math.floor(Math.log10((high - low) / 5))
        return [Math.floor(low / step) * step, Math.ceil(high / step) * step]
      }
      const [x0, x1] = bounds(xs, vline, padX)
      const [y0, y1] = bounds(ys, hline, padY)
      xBounds = { min: x0, max: x1 }
      yBounds = { min: y0, max: y1 }
      const vx = vline, hy = hline
      const areas = [
        { key: 'tr', from: [vx, hy], to: [x1, y1], pos: 'insideTopRight', phase: quadrantLabels.tr },
        { key: 'tl', from: [x0, hy], to: [vx, y1], pos: 'insideTopLeft', phase: quadrantLabels.tl },
        { key: 'br', from: [vx, y0], to: [x1, hy], pos: 'insideBottomRight', phase: quadrantLabels.br },
        { key: 'bl', from: [x0, y0], to: [vx, hy], pos: 'insideBottomLeft', phase: quadrantLabels.bl },
      ].filter((a) => a.phase)
      helper.markArea = {
        silent: true,
        data: areas.map((a) => [
          {
            coord: a.from,
            name: phaseLabel(a.phase!),
            itemStyle: { color: hexA(phaseColor(a.phase!), 0.05) },
            label: {
              show: true, position: a.pos, fontSize: 11, fontWeight: 600,
              color: hexA(phaseColor(a.phase!), 0.75), padding: [6, 10],
            },
          },
          { coord: a.to },
        ]),
      }
    }
  }

  return themed({
    // x 轴名居中（旧默认在端点，长名被裁成「GI…」）；y 轴名保持默认端点位（顶部横排），
    // 左对齐收进图区——value 轴 middle+旋转在中文字符下会裁边
    xAxis: { type: 'value', name: xLabel, nameLocation: 'middle', nameGap: 28, ...baseAxis(), ...xBounds },
    yAxis: { type: 'value', name: yLabel, nameTextStyle: { align: 'left', padding: [0, 0, 0, 8] }, ...baseAxis(), ...yBounds },
    tooltip: { trigger: 'item' },
    series: [
      ...Array.from(byPhase.entries()).map(([p, data]): ScatterSeriesOption => ({
        name: phaseLabel(p), type: 'scatter', data, symbolSize: 8,
        itemStyle: { color: phaseColor(p), opacity: 0.85 },
      })),
      helper,
    ],
  })
}

/** Radar — real-estate 3D assessment (leverage space / price momentum / rate env). */
export function buildRadar(assessment: {
  leverage_space_score?: number
  price_momentum_score?: number
  rate_env_score?: number
}): EChartsOption {
  const { colors: COLORS, palette: PALETTE } = chartTheme()
  return themed({
    tooltip: { trigger: 'item', valueFormatter: (v: unknown) => Number(v).toFixed(2) },
    legend: { show: false },
    radar: {
      indicator: [
        { name: '杠杆空间', max: 100 },
        { name: '价格动能', max: 100 },
        { name: '利率环境', max: 100 },
      ],
      radius: '62%',
      axisName: { color: COLORS.text2, fontSize: 11 },
      splitArea: { areaStyle: { color: ['rgba(148,163,184,0.03)', 'rgba(148,163,184,0.06)'] } },
      splitLine: { lineStyle: { color: COLORS.grid } },
      axisLine: { lineStyle: { color: COLORS.grid } },
    },
    series: [{
      type: 'radar',
      data: [{
        value: [
          assessment.leverage_space_score ?? 0,
          assessment.price_momentum_score ?? 0,
          assessment.rate_env_score ?? 0,
        ],
        name: '当前评分',
        areaStyle: { color: hexA(PALETTE[0], 0.25) },
        lineStyle: { color: PALETTE[0], width: 2 },
        itemStyle: { color: PALETTE[0] },
      }],
    }],
  })
}

/** Bar + line combo — bar on the primary axis, line on a secondary axis
 *  (e.g. 社融增量 bar vs 社融存量增速 line, 新增贷款 bar vs 贷款同比 line). */
export function buildBarLineCombo(
  derived: Rec[], barCol: string, lineCol: string,
  barName: string, lineName: string,
  barUnit = '', lineUnit = '', tooltipNote?: (row: Rec) => string,
): EChartsOption {
  const { palette: PALETTE } = chartTheme()
  const rows = trimEmptyEdges(derived, [barCol, lineCol])
  const dates = rows.map((r) => r.date as string)
  const bars = rows.map((r) => r[barCol])
  const line = rows.map((r) => r[lineCol])
  const [barRange, lineRange] = sharedZeroRanges([bars, line])
  return themed({
    grid: dualGrid,
    legend: { top: 0 },
    tooltip: tooltipNote ? { formatter: (params) => {
      const first = Array.isArray(params) ? params[0] : params
      const row = first && rows[first.dataIndex]
      const note = row ? tooltipNote(row) : ''
      return axisTooltipFormatter(params) + (note ? `<div style="margin-top:4px">${note}</div>` : '')
    } } : undefined,
    xAxis: { type: 'category', data: dates, ...bottomXAxis() },
    yAxis: [
      { type: 'value', name: barUnit, ...baseAxis(), ...barRange },
      { type: 'value', name: lineUnit, ...baseAxis(), ...lineRange, splitLine: { show: false } },
    ],
    series: [
      { name: withUnit(barName, barUnit), type: 'bar', yAxisIndex: 0,
        data: bars, itemStyle: { color: hexA(PALETTE[0], 0.8) } },
      { name: withUnit(lineName, lineUnit), type: 'line', yAxisIndex: 1, connectNulls: false, symbol: 'none',
        markLine: zeroLine(), data: line, itemStyle: { color: PALETTE[1] }, lineStyle: { color: PALETTE[1], width: 2 } },
    ],
  })
}

/** Multi-line — N series on one value axis (e.g. PMI 官方+财新+非制造业, LPR 1Y+5Y).
 *  Single-column input also renders a one-series line.
 *  markLineAt: draw a subdued reference line (e.g. PMI 荣枯线 50);
 *  markLineName overrides the label (e.g. 零线 for the demographics zero line). */
export function buildMultiLine(
  derived: Rec[], cols: { col: string; name: string }[], yUnit = '', markLineAt?: number, markLineName = '荣枯线',
): EChartsOption {
  const { colors: COLORS, palette: PALETTE } = chartTheme()
  const rows = trimEmptyEdges(derived, cols.map((c) => c.col))
  const dates = rows.map((r) => r.date as string)
  const series: LineSeriesOption[] = cols.map((c, i): LineSeriesOption => {
    const color = PALETTE[i % PALETTE.length]
    return {
      name: withUnit(c.name, yUnit), type: 'line', connectNulls: false, showSymbol: false,
      itemStyle: { color },            // legend marker = line color
      lineStyle: { width: 2, color },
      data: rows.map((r) => r[c.col]),
    }
  })
  if (markLineAt !== undefined && series.length) {
    // Attach the reference line to EVERY series, not just [0], so toggling any
    // one off in the legend still leaves the line on the others. It only
    // disappears when all series are hidden — which is correct.
    // The LABEL, however, is drawn only on the first series: N identical labels
    // at the same spot over-print (alpha stacks) and look bolder than designed.
    // Subdued reference styling (same vocabulary as quadrant cross-hairs &
    // spread zero line): thin dashed slate at reduced alpha — a background
    // dimension, not a data-bright line (the old amber solid clashed with the
    // amber 服务 series and out-shouted the data).
    series.forEach((s, i) => {
      s.markLine = {
        silent: true, symbol: ['none', 'none'],
        lineStyle: { color: hexA(COLORS.text3, 0.8), type: 'dashed', width: 1 },
        label: i === 0
          ? { formatter: `${markLineName} {c}`, color: hexA(COLORS.text3, 0.9), fontSize: 10, position: 'insideEndTop' }
          : { show: false },
        data: [{ yAxis: markLineAt }],
      }
    })
  }
  return themed({
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
    // scale:true → the y-axis adapts to the data range (not forced from 0),
    // so narrow-amplitude series (PMI 49~52) aren't flattened into a near-line.
    yAxis: { type: 'value', name: yUnit, scale: markLineAt !== 0, ...baseAxis({ name: yUnit }) },
    series,
  })
}

/** Spread chart — a single value (e.g. M2−M1 剪刀差) as an area line, with an
 *  emphasized zero line (the semantic axis: growth equal / diverging). The y-axis
 *  is scaled to the data range so the small pp swings are visible.
 *  `markLineValue` defaults to 0. */
export function buildSpreadChart(
  derived: Rec[], col: string, name = '剪刀差', unit = 'pp', markLineValue = 0,
): EChartsOption {
  const { colors: COLORS, palette: PALETTE } = chartTheme()
  const rows = trimEmptyEdges(derived, [col])
  const dates = rows.map((r) => r.date as string)
  return themed({
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
    yAxis: { type: 'value', name: unit, scale: true, ...baseAxis({ name: unit }) },
    series: [
      {
        name: withUnit(name, unit), type: 'line', connectNulls: false, symbol: 'none',
        data: rows.map((r) => r[col]),
        itemStyle: { color: PALETTE[0] }, lineStyle: { color: PALETTE[0], width: 2 },
        areaStyle: { color: hexA(PALETTE[0], 0.15) },
        markLine: {
          silent: true, symbol: ['none', 'none'],
          lineStyle: { color: COLORS.text3, type: 'solid', width: 1 },
          label: { formatter: '持平', color: COLORS.text3, fontSize: 10, position: 'insideEndTop' },
          data: [{ yAxis: markLineValue }],
        },
      },
    ],
  })
}
