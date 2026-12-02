import { buildMultiLine } from '@/components/charts/options'
import { applyTheme, baseAxis, chartTheme } from '@/design/echarts.theme'
import type { CrclMetric } from '@/api/types'


export function usdcShareOpt(metrics: Record<string, CrclMetric>) {
  const [primary, secondary] = chartTheme().palette
  const usdc = metrics.usdc_circ?.points ?? []
  const total = metrics.stablecoin_total?.points ?? []
  if (!usdc.length) return null
  const totMap = new Map(total.map((p) => [p.date, p.value]))
  const dates: string[] = []
  const usdcVals: number[] = []
  const shareVals: (number | null)[] = []
  for (const p of usdc) {
    dates.push(p.date)
    usdcVals.push(p.value / 1e8)
    const tot = totMap.get(p.date)
    shareVals.push(tot && tot > 0 ? (p.value / tot) * 100 : null)
  }
  return applyTheme({
    legend: { show: true },
    grid: { left: 54, right: 48, top: 40, bottom: 60 },
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: [
      { type: 'value', ...baseAxis({ name: '亿美元', scale: true }) },
      { type: 'value', ...baseAxis({ name: '市占率 %', scale: true, splitLine: { show: false } }) },
    ],
    series: [
      {
        name: 'USDC 流通量 (亿美元)',
        type: 'line',
        symbol: 'none',
        connectNulls: false,
        yAxisIndex: 0,
        data: usdcVals,
        itemStyle: { color: primary },
        lineStyle: { color: primary, width: 2 },
      },
      {
        name: 'USDC 占美元锚定总盘 (%)',
        type: 'line',
        symbol: 'none',
        connectNulls: false,
        yAxisIndex: 1,
        data: shareVals,
        itemStyle: { color: secondary },
        lineStyle: { color: secondary, width: 2, type: 'solid' },
      },
    ],
  })
}

export function competitionOpt(metrics: Record<string, CrclMetric>) {
  const byDate = new Map<string, Record<string, string | number>>()
  for (const [k, div] of [
    ['usdc_circ', 1e8],
    ['usdt_circ', 1e8],
    ['stablecoin_total', 1e8],
  ] as const) {
    for (const p of metrics[k]?.points ?? []) {
      const row = byDate.get(p.date) ?? { date: p.date }
      row[k] = p.value / div
      byDate.set(p.date, row)
    }
  }
  const rows = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r)
  return rows.length
    ? buildMultiLine(
        rows,
        [
          { col: 'usdc_circ', name: 'USDC' },
          { col: 'usdt_circ', name: 'USDT' },
          { col: 'stablecoin_total', name: '美元锚定稳定币总盘' },
        ],
        '亿美元',
      )
    : null
}

export function treasuryOpt(metrics: Record<string, CrclMetric>) {
  // Terms can have different coverage. A missing 3M observation must not
  // delete an actually published 6M or 1Y rate (or erase the whole chart).
  const rows = new Map<string, Record<string, string | number>>()
  const terms = [
    { col: 'treasury_3m', name: '3M' }, { col: 'treasury_6m', name: '6M' }, { col: 'treasury_1y', name: '1Y' },
  ]
  for (const { col } of terms) {
    for (const { date, value } of metrics[col]?.points ?? []) {
      const row = rows.get(date) ?? { date }
      row[col] = value
      rows.set(date, row)
    }
  }
  return rows.size ? buildMultiLine([...rows.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row), terms, '%') : null
}

export function crclBtcOpt(metrics: Record<string, CrclMetric>) {
  const [primary, secondary] = chartTheme().palette
  const crcl = metrics.crcl_close?.points ?? []
  const btc = metrics.btc_close?.points ?? []
  if (!crcl.length) return null
  const btcMap = new Map(btc.map((p) => [p.date, p.value]))
  const dates = crcl.map((p) => p.date)
  return applyTheme({
    legend: { show: true },
    grid: { left: 54, right: 54, top: 40, bottom: 60 },
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: [
      { type: 'value', ...baseAxis({ name: 'CRCL (美元)', scale: true }) },
      { type: 'value', ...baseAxis({ name: 'BTC (美元)', scale: true, splitLine: { show: false } }) },
    ],
    series: [
      {
        name: 'CRCL 收盘价',
        type: 'line',
        symbol: 'none',
        yAxisIndex: 0,
        data: crcl.map((p) => p.value),
        itemStyle: { color: primary },
        lineStyle: { color: primary, width: 2 },
      },
      {
        name: 'BTC-USD',
        type: 'line',
        symbol: 'none',
        yAxisIndex: 1,
        connectNulls: false,
        data: dates.map((d) => {
          const v = btcMap.get(d)
          return v ?? null
        }),
        itemStyle: { color: secondary },
        lineStyle: { color: secondary, width: 2.2, type: 'solid' },
      },
    ],
  })
}

export function arcSizeOpt(metrics: Record<string, CrclMetric>) {
  const byDate = new Map<string, Record<string, string | number>>()
  for (const key of ['arc_tvl', 'arc_stablecoins']) {
    for (const p of metrics[key]?.points ?? []) {
      const row = byDate.get(p.date) ?? { date: p.date }
      row[key] = p.value / 1e8
      byDate.set(p.date, row)
    }
  }
  const rows = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)
  return rows.length
    ? buildMultiLine(
        rows,
        [
          { col: 'arc_tvl', name: 'DeFi 锁仓量' },
          { col: 'arc_stablecoins', name: '链上稳定币市值' },
        ],
        '亿美元',
      )
    : null
}

export function arcDexOpt(metrics: Record<string, CrclMetric>) {
  const [primary] = chartTheme().palette
  const m = metrics.arc_dex_volume
  if (!m?.points.length) return null
  return applyTheme({
    xAxis: {
      type: 'category',
      data: m.points.map((p) => p.date),
      ...baseAxis({ boundaryGap: false, splitLine: { show: false } }),
    },
    yAxis: { type: 'value', ...baseAxis({ name: '亿美元', scale: true }) },
    series: [
      {
        name: 'Arc DEX 日成交量 (亿美元)',
        type: 'line',
        symbol: 'none',
        data: m.points.map((p) => p.value / 1e8),
        itemStyle: { color: primary },
        lineStyle: { color: primary, width: 2 },
        areaStyle: { opacity: 0.1 },
      },
    ],
  })
}
