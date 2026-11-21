import { describe, expect, it } from 'vitest'
import { cityCoverage, latestJoint, loanComparison, radarReadings } from '@/pages/macroEvidence'

describe('宏观分项观测口径', () => {
  it('takes latest common observation, not individually latest fiscal values', () => {
    const rows = [
      { date: '2026-10-01', spend: null, rev: 20 },
      { date: '2026-09-01', spend: -2, rev: 0 },
      { date: '2026-11-01', spend: NaN, rev: 1 },
      { date: '2026-08-01', spend: 1, rev: 2 },
    ]
    expect(latestJoint(rows, ['spend', 'rev'])).toEqual({ period: '2026-09', values: [-2, 0] })
    expect(latestJoint(rows, ['spend', 'missing'])).toBeNull()
  })
  it('counts measured cities rather than the full sample or rows, and distinguishes zero coverage', () => {
    const rows = [
      { date: '2026-09', city: '甲', new_yoy: 100 },
      { date: '2026-10', city: '甲', new_yoy: 101 },
      { date: '2026-10', city: '甲', new_yoy: 101 },
      { date: '2026-10', city: '乙', new_yoy: null },
      { date: '2026-11', city: '丙', new_yoy: 100 },
    ]
    expect(cityCoverage(rows, ['甲', '乙'])).toEqual({ period: '2026-10', count: 1, rising: 1 })
    expect(cityCoverage(rows, ['乙'])).toEqual({ period: '2026-10', count: 0, rising: 0 })
    expect(cityCoverage([], ['甲'])).toBeNull()
  })
  it('does not draw backend midpoint fallbacks but accepts measured zero or neutral', () => {
    const r = radarReadings({ leverage_space_available: false, leverage_space_score: 50,
      rate_env_available: true, rate_env_score: 0, as_of_lpr: '2026-10',
      price_momentum_available: true, price_momentum_score: 50, as_of_price: '2026-09' })
    expect(r.map(d => d.score)).toEqual([null, 50, 0])
    expect(r.map(d => d.period)).toEqual(['', '2026-09', '2026-10'])
    expect(radarReadings({}).every(d => d.score === null)).toBe(true)
  })
  it('explains net repayment rather than calling a larger negative a positive growth rate', () => {
    expect(loanComparison({ new_rmb_loan: -4296, loan_yoy_change: -3488 })).toContain('上年同月 -808 亿元；净减少额比上年同月扩大 3,488 亿元')
    expect(loanComparison({ new_rmb_loan: -808, loan_yoy_change: 3488 })).toContain('净减少额比上年同月缩小')
    expect(loanComparison({ new_rmb_loan: 12, loan_yoy_change: 12 })).toContain('基数为零，不算百分比')
    expect(loanComparison({ new_rmb_loan: 12, loan_yoy_change: null })).toBe('')
  })
})
