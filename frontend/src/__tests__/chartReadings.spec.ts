import { describe, expect, it } from 'vitest'
import { readingSeries } from '@/components/charts/chartReadings'

describe('keyboard chart data', () => {
  it('preserves display units, gaps, zero and different y axes', () => {
    const [a, b] = readingSeries({ xAxis: { type: 'category', data: ['2025', '2026'] },
      yAxis: [{ name: '亿美元' }, { name: '%' }], series: [
        { type: 'bar', data: [null, 0] }, { type: 'line', yAxisIndex: 1, data: [5.95, 8] },
        { type: 'line', silent: true, data: [1] }] })
    expect(a.unit).toEqual('亿美元')
    expect(a.row(0)).toEqual({period: '2025', value: '—'})
    expect(a.row(1).value).toBe('0')
    expect(b.unit).toBe('%')
  })
  it('reads dated scatter points and observations on a time axis', () => {
    const [s] = readingSeries({xAxis: {type: 'value', name: '增长'}, yAxis: {name: '价格'},
      series: [{type: 'scatter', data: [[4, 2, '2025-01-01']]}]})
    expect(s.row(0)).toEqual({period: '2025-01-01', value: '增长 4；价格 2'})
    const [t] = readingSeries({xAxis: {type: 'time'}, series: [
      {type: 'scatter', data: [[Date.UTC(2026, 0, 1), 3.42]]}]})
    expect(t.row(0)).toEqual({period: '2026-01-01', value: '3.42'})
  })
})
