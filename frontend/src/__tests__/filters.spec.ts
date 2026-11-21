import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useFiltersStore } from '@/stores/filters'

beforeEach(() => {
  setActivePinia(createPinia())
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-07-15T12:00:00Z'))
})
afterEach(() => { vi.useRealTimers() })

describe('filters.applyPreset', () => {
  it('1Y / 3Y / 5Y / 10Y / 20Y 从年份回退、月份用当前月，日恒为 01', () => {
    const s = useFiltersStore()
    s.applyPreset('1Y'); expect(s.start).toBe('2025-07-01')
    s.applyPreset('3Y'); expect(s.start).toBe('2023-07-01')
    s.applyPreset('5Y'); expect(s.start).toBe('2021-07-01'); expect(s.end).toBeNull()
    s.applyPreset('10Y'); expect(s.start).toBe('2016-07-01')
    s.applyPreset('20Y'); expect(s.start).toBe('2006-07-01')
  })

  it('ALL 清空 start/end', () => {
    const s = useFiltersStore()
    s.applyPreset('5Y')
    s.applyPreset('ALL')
    expect(s.start).toBeNull()
    expect(s.end).toBeNull()
  })

  it('CUSTOM 支持起止年月并正确求月末', () => {
    const s = useFiltersStore()
    s.setCustomRange('2024-02', '2025-02')
    expect(s.preset).toBe('CUSTOM')
    expect(s.start).toBe('2024-02-01')
    expect(s.end).toBe('2025-02-28')
    s.setCustomRange(null, null)
    expect(s.preset).toBe('ALL')
  })

  it('日期部件走本地日历，永远是月初 01（不会被时区推成前一天）', () => {
    const s = useFiltersStore()
    for (const p of ['1Y', '3Y', '5Y', '10Y', '20Y'] as const) {
      s.applyPreset(p)
      expect(s.start!.endsWith('-01')).toBe(true)
    }
  })

  it('params 只暴露非空的 start/end', () => {
    const s = useFiltersStore()
    s.applyPreset('ALL')
    expect(s.params).toEqual({ start: undefined, end: undefined })
    s.applyPreset('5Y')
    expect(s.params).toEqual({ start: '2021-07-01', end: undefined })
  })
})
