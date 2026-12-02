import { afterEach, describe, expect, it } from 'vitest'
import { theme } from '@/stores/theme'
import { chartTheme } from '@/design/echarts.theme'
import { buildDualAxisLine } from '@/components/charts/options'
import { usdcShareOpt, treasuryOpt, crclBtcOpt } from '@/pages/circle/charts'
import type { LineSeriesOption } from 'echarts'

const original = theme.get().mode
afterEach(() => theme.set({ mode: original }))

// Relative luminance of an opaque sRGB stroke or card.
function luminance(hex: string) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

describe.each(['light', 'dark'] as const)('%s · chart ink', mode => {
  it('has distinct inks for all ten cities and strong contrast against the chart card', () => {
    theme.set({ mode })
    const { colors, palette } = chartTheme()
    expect(new Set(palette.slice(0, 10)).size).toBe(10)
    for (const hex of palette) {
      const a = luminance(hex), b = luminance(colors.card)
      expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('uses consistent left/right colors, with solid strokes, without painting the PMI plot area', () => {
    theme.set({ mode })
    const [left, right] = chartTheme().palette
    const { series } = buildDualAxisLine([], 'pmi_official', 'ip_yoy')
    const points = [{ date: '2026-01-01', value: 2 }]
    const metric = { points, label: '测试', source: 'fixture', unit: 'USD', freq: 'daily' }
    const circle = usdcShareOpt({ usdc_circ: metric, stablecoin_total: metric })!
    for (const lines of [series, circle.series] as LineSeriesOption[][]) {
      expect(lines.map(line => line.lineStyle?.color)).toEqual([left, right])
      expect(lines.map(line => line.itemStyle?.color)).toEqual([left, right])
      expect(lines[1].lineStyle?.type).toBe('solid')
      expect(lines[0].areaStyle).toBeUndefined()
    }
  })
})

describe('actual data gaps', () => {
  const metric = (pairs: [string, number][]) => ({ label:'fixture', unit:'', source:'fixture', freq:'daily',
    points:pairs.map(([date,value]) => ({date,value})) })
  it('does not hide USDC when its denominator is absent, nor use a stale or zero denominator', () => {
    const usdc_circ = metric([['2026-11-17',10],['2026-11-18',10],['2026-11-19',10]])
    const stablecoin_total = metric([['2026-11-17',20],['2026-11-19',0]])
    expect(usdcShareOpt({usdc_circ})!.series[0].data[0]).toBe(10 / 1e8)
    expect(usdcShareOpt({usdc_circ})!.series[1].data).toEqual([null,null,null])
    expect(usdcShareOpt({usdc_circ,stablecoin_total})!.series[1]).toMatchObject({data:[50,null,null],connectNulls:false})
  })
  it('keeps a published 1Y quote when the same day has no 3M quote', () => {
    const treasury_3m=metric([['2026-11-18',0]]), treasury_1y=metric([['2026-11-17',3.1],['2026-11-18',3.2]])
    const rates=treasuryOpt({treasury_3m,treasury_1y})!
    expect(rates.xAxis).toMatchObject({data:['2026-11-17','2026-11-18']})
    expect(rates.series).toMatchObject([{data:[undefined,0]},{data:[undefined,undefined]},{data:[3.1,3.2]}])
  })
  it('compares BTC on the CRCL trading calendar without substituting a weekend quote', () => {
    const crcl_close=metric([['2026-11-20',51],['2026-11-23',48]])
    const btc_close=metric([['2026-11-20',70000],['2026-11-22',71000]])
    expect(crclBtcOpt({crcl_close,btc_close})!.series[1]).toMatchObject({data:[70000,null],connectNulls:false})
  })
  it('makes isolated observations visible without bridging them', () => {
    const chart=buildDualAxisLine([{date:'2026-01-01',x:null,y:2},{date:'2026-02-01',x:0,y:3},{date:'2026-03-01',x:null,y:3}], 'x','y')
    const layer=(chart.series as LineSeriesOption[])[0]
    expect(layer).toMatchObject({connectNulls:false,showSymbol:true,data:[null,0,null]})
    expect(layer.symbolSize).toBeTypeOf('function')
  })
})
