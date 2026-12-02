import { describe, expect, it } from 'vitest'
import { calendarGroup, readingSeries } from '@/components/charts/chartReadings'

describe('keyboard chart data', () => {
  it('does not transmit zoom indices to a different trading calendar', () => {
    const key = (data:string[]) => calendarGroup('daily', {xAxis:{type:'category',data}})
    expect(key(['Fri','Mon','Tue'])).toBe(key(['Fri','Mon','Tue']))
    expect(key(['Fri','Sun','Tue'])).not.toBe(key(['Fri','Mon','Tue']))
    expect(key([])).toBeUndefined()
  })
  it('preserves display units, gaps, zero and different y axes', () => {
    const [a, b] = readingSeries({ xAxis: { type: 'category', data: ['2025', '2026'] },
      yAxis: [{ name: '亿美元' }, { name: '%' }], series: [
        { type: 'bar', data: [null, 0] }, { type: 'line', yAxisIndex: 1, data: [5.95, 8] },
        { type: 'line', silent: true, data: [1] }] })
    expect(a.unit).toEqual('亿美元')
    expect(a.row(0)).toEqual({period: '2025', value: '—'})
    expect(a.row(1).value).toBe('0')
    expect(a.coverage()).toEqual({valid: 1, first: '2026', last: '2026', breaks: []})
    expect(b.unit).toBe('%')
  })
  it('reports interior breaks by their real bounding dates, not the number of missed releases', () => {
    const [s] = readingSeries({ xAxis:{type:'time'}, series:[{type:'line',data:[
      ['2026-01-31',0], ['2026-02-01',null], ['2026-07-31',2],
    ]}] })
    expect(s.coverage()).toEqual({valid:2,first:'2026-01-31',last:'2026-07-31',breaks:['2026-01-31 → 2026-07-31']})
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
