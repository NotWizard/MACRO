import { describe, it, expect } from 'vitest'
import { estimate, revenue, priorQuarter, seriesDelta } from '../pages/circle/model'
import { tabFromHash } from '../pages/circle/data'
describe('Circle 两条收入曲线与估值场景', () => {
  it('一次性项目从分子分母一起剔除，不构造经常性收入', () => {
    const r = revenue({
      other_revenue_m: 207.3,
      total_revenue_m: 865.86,
      nonreserve_one_off_m: 181.8,
      adjusted_nonreserve_share_pct: 3.73,
    })
    expect(r.adjusted).toBeCloseTo(25.5)
    expect(r.tip).toContain('总收入 865.86 − 同一笔 181.8 = 684.06')
    expect(r.tip).toContain('3.73%')
    expect(revenue({}).adjusted).toBeNull()
    expect(revenue({ other_revenue_m: 3, nonreserve_one_off_m: 10 }).adjusted).toBeNull()
  })
  it('按原口径重算年化净贡献与估值，缺失不是零', () => {
    const result = estimate(100, 30, 4, 25, 1, -50, 20, true)
    expect(result?.scenarioYield).toBe(3.5)
    expect(result?.annualBaseEarningsB).toBeCloseTo(1.625)
    expect(result?.reserveImpliedValueB).toBeCloseTo(32.5)
    expect(result?.optionPremiumB).toBeCloseTo(-2.5)
    expect(estimate(100, 30, 4, 25, 1, 0, 20, false)?.annualBaseEarningsB).toBe(3)
    expect(estimate(100, 30, null, 25, 1, 0, 20, false)).toBeNull()
  })
  it('跳季、不同日期窗口不得误报环比或同比', () => {
    expect(priorQuarter([{ period: '2025Q4' }, { period: '2026Q1' }])?.period).toBe('2025Q4')
    expect(priorQuarter([{ period: '2026Q1' }, { period: '2026Q3' }])).toBeUndefined()
    expect(
      seriesDelta(
        [
          { date: '2026-10-10', value: 80 },
          { date: '2026-10-11', value: 81 },
        ],
        365,
      ),
    ).toBeNull()
  })
  it('保留旧分区 deep links', () => {
    expect(['', '#crcl-reserve', '#crcl-transition', '#crcl-alerts', '#other'].map(tabFromHash)).toEqual([
      'overview',
      'reserve',
      'transition',
      'events',
      'overview',
    ])
  })
})
