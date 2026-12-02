import { describe, it, expect } from 'vitest'
import { metricValue } from '@/react/ui'
describe('KPI presentation', () => {
  it('never animates an intermediate value or confuses zero with missing', () => {
    expect(metricValue(null, 1)).toBe('—')
    expect(metricValue(undefined, 1)).toBe('—')
    expect(metricValue(0, 1)).toBe('0.0')
  })
  it('uses the precision specified by the metric', () => {
    expect(metricValue(3.14159, 2)).toBe('3.14')
    expect(metricValue(3.14159, 0)).toBe('3')
  })
})
