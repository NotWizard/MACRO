import { describe, it, expect } from 'vitest'
import { chartPoints, compareOption, computeOption, formatCompute, preferredSeries } from '@/components/charts/computeOptions'
import type { ComputeEntity, ComputeSeries, ComputePoint } from '@/api/compute'
import { commonBase } from '@/components/layout/ResearchLens'

const point = (date: string, value: number) => ({ period_end: date, value }) as ComputePoint
const series = (changes: Partial<ComputeSeries> = {}): ComputeSeries => ({ id: 's1', entity: 'NVDA', metric: 'revenue', kind: 'actual', basis: 'US-GAAP', scope: 'consolidated', currency: 'USD', unit: 'currency', frequency: 'quarterly', points: [point('2025-03-31', 1e9), point('2025-06-30', 2e9)], ...changes })
describe('compute chart semantics', () => {
  it('does not silently omit a selected memory specification when indexing', () => {
    const seriesAB = [series({entity:'A'}), series({entity:'B'})]
    expect(commonBase(seriesAB, ['A','B','C'])).toEqual([])
    expect(commonBase([seriesAB[0],seriesAB[0]], ['A','B'])).toEqual([])
    expect(commonBase(seriesAB, ['A','B']).map(s => s.points[0].value)).toEqual([100,100])
  })
  it('does not connect occasional disclosures into a continuous flow series', () => {
    expect(computeOption([series({frequency:'event'})], {}).series).toMatchObject([{type:'scatter'}])
  })
  it('scales native currency only, retaining period end dates', () => {
    expect(chartPoints(series())).toEqual([['2025-03-31', 10], ['2025-06-30', 20]])
    expect(chartPoints(series({ unit: '%', points: [point('2025-03-31', -4)] }))[0][1]).toBe(-4)
  })
  it('breaks a missing quarter rather than connecting or inventing a point', () => {
    const values = chartPoints(series({ points: [point('2025-03-31', 1e9), point('2025-09-30', 2e9)] }))
    expect(values).toHaveLength(3)
    expect(values[1][1]).toBeNull()
  })
  it('does not backfill rental history; a snapshot remains one observation', () => {
    expect(chartPoints(series({ unit: 'USD/GPU-hour', frequency: 'daily', points: [point('2026-11-17', 2.5)] }))).toEqual([['2026-11-17', 2.5]])
  })
  it('shows an omitted calendar day in a daily index, but treats sporadic cloud listings as snapshots', () => {
    const points = [point('2026-11-18', 2), point('2026-11-20', 3)]
    const daily = series({ metric:'gpu_rental_composite', frequency:'daily', unit:'USD/GPU-hour', points })
    expect(chartPoints(daily)).toEqual([['2026-11-18',2], ['2026-11-19',null], ['2026-11-20',3]])
    const listing = {...daily, metric:'gpu_hour_price'}
    expect(chartPoints(listing)).toHaveLength(2)
    expect(computeOption([listing], {}).series).toMatchObject([{type:'scatter'}])
  })
  it('separates units and visually distinguishes guidance', () => {
    const opt = computeOption([series(), series({ id: 's2', unit: '%', kind: 'guidance' })], {})
    expect(opt.yAxis).toHaveLength(2)
    const ss = opt.series as { connectNulls: boolean; yAxisIndex: number; lineStyle: { type: string } }[]
    expect(ss[0].connectNulls).toBe(false)
    expect(ss[1].lineStyle.type).toBe('solid')
    expect(ss[1]).toMatchObject({symbol:'diamond', name:expect.stringContaining('指引')})
    expect(ss[1].yAxisIndex).toBe(1)
  })
  it('shows currency and units in every formatted value', () => {
    expect(formatCompute(1e9, 'currency', 'TWD')).toBe('10 亿新台币')
    expect(formatCompute(39.367e9, 'currency', 'USD')).toBe('393.67 亿美元')
    expect(formatCompute(2.5, 'currency/share', 'USD')).toBe('2.5 美元/股')
    expect(formatCompute(2.5, 'USD/GPU-hour')).toBe('2.5 美元/GPU时')
    expect(formatCompute(3, 'days')).toContain('天')
  })
  it('uses the same converted amount and currency in axes and hover values', () => {
    const opt = computeOption([series({ points: [point('2026-09-30', 39.367e9)] })], {})
    expect((opt.yAxis as { name: string }[])[0].name).toBe('亿美元')
    const line = (opt.series as { data: number[]; tooltip: { valueFormatter: (n: number) => string } }[])[0]
    expect(line.data[0]).toBe(393.67)
    expect(line.tooltip.valueFormatter(393.67)).toBe('393.67 亿美元')
  })
  it('does not mix annual EPS and quarterly EPS', () => {
    const q = series({ metric: 'eps', basis: 'TIFRS' })
    const annual = series({ metric: 'eps', basis: 'IFRS', frequency: 'annual' })
    expect(preferredSeries([q, annual])).toEqual([q])
  })
  it('does not give IFRS and TIFRS filings the same legend key', () => {
    const a = series({entity:'TSM',metric:'inventory_total',basis:'IFRS',currency:'TWD'})
    const option = computeOption([a, {...a,id:'local-filing',basis:'TIFRS'}], {})
    expect(option.series).toMatchObject([{name:'inventory_total · IFRS'}, {name:'inventory_total · TIFRS'}])
  })
  it('labels the separate long-term benchmark and keeps dense daily lines legible', () => {
    const opt = computeOption([series({ entity: 'SEMIANALYSIS_H100', metric: 'gpu_rental_composite', unit: 'USD/GPU-hour', frequency: 'daily' })], {})
    const s = (opt.series as { name: string; showSymbol: boolean }[])[0]
    expect(s.name).toBe('H100')
    expect(s.showSymbol).toBe(false)
  })
  it('uses weekly gaps without treating real weekly history as isolated daily points', () => {
    const weekly = series({ frequency: 'weekly', unit: 'USD/GPU-hour', points: [point('2026-11-02', 2), point('2026-11-09', 3), point('2026-11-16', 4)] })
    expect(chartPoints(weekly)).toHaveLength(3)
    expect(chartPoints(weekly).every(p => p[1] !== null)).toBe(true)
  })
  it('builds aligned multi-company comparison curves with clean entity labels and unit formatting', () => {
    const entities: Record<string, ComputeEntity> = {
      MSFT: { id: 'MSFT', name: 'Microsoft', group: '云客户', currency: 'USD', note: '', tier: 'core' },
      AMZN: { id: 'AMZN', name: 'Amazon', group: '云客户', currency: 'USD', note: '', tier: 'core' },
    }
    const opt = compareOption([
      series({ id: 'msft-capex', entity: 'MSFT', metric: 'cash_capex', points: [point('2025-03-31', 15e9), point('2025-06-30', 18e9)] }),
      series({ id: 'amzn-capex', entity: 'AMZN', metric: 'cash_capex', points: [point('2025-03-31', 24e9), point('2025-06-30', 27e9)] }),
    ], entities)
    expect(opt.yAxis).toHaveLength(1)
    expect((opt.yAxis as { name: string }[])[0].name).toBe('亿美元')
    const ss = opt.series as { name: string; data: [string, number | null][]; tooltip: { valueFormatter: (n: number) => string } }[]
    expect(ss.map(s => s.name)).toEqual(['Microsoft', 'Amazon'])
    expect(ss[0].data[1]).toEqual(['2025-06-30', 180])
    expect(ss[1].tooltip.valueFormatter(270)).toBe('270 亿美元')
  })
})
