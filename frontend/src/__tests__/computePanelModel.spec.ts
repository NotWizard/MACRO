import { describe, it, expect } from 'vitest'
import type { ComputePanel, ComputeSeries } from '@/api/compute'
import { panelTrends, companyList, singleCharts, comparison } from '@/components/layout/computePanelModel'

const series=(entity:string, overrides:Partial<ComputeSeries>={}):ComputeSeries=>({
  id:entity,entity,metric:'cash_capex',kind:'actual',unit:'currency',currency:'USD',basis:'US-GAAP',scope:'consolidated',frequency:'quarterly',
  points:[{period_end:'2025-12-31',value:0},{period_end:'2026-03-31',value:30e9}],...overrides,
})
const panel=(series:ComputeSeries[], overrides:Partial<ComputePanel>={}):ComputePanel=>({
  id:'demand',title:'客户投入',question:'投资兑现了吗？',entities:[...new Set(series.map(s=>s.entity))],
  charts:[['资本开支',['cash_capex']],['订单',['orders']]],caveat:'',as_of:'2026-06-01',series,...overrides,
})

describe('算力研究板块的可比性与数据缺口',()=>{
  it('现金 CapEx 不用指引、年度、单期披露填成季度趋势',()=>{
    const p=panel([series('A'), series('B',{frequency:'annual'}),series('C',{kind:'guidance'}),series('D',{points:[{period_end:'2026-03-31',value:0}]})])
    expect(panelTrends(p).map(s=>s.entity)).toEqual(['A'])
    expect(companyList(p,{},panelTrends(p),'C')).toMatchObject({selected:'A',quick:['A']})
    expect(companyList(p,{},panelTrends(p)).pending).toHaveLength(3)
  })
  it('制造公司没有连续订单时保留空态，不以已确认营收冒充订单',()=>{
    const p=panel([series('DELL',{metric:'revenue'})],{id:'manufacturing',charts:[['订单与排期',['backlog']],['营收',['revenue']]]})
    expect(singleCharts(p,panelTrends(p),'DELL')).toMatchObject([{title:'订单与排期',primary:true,series:[]},{title:'营收',series:[{metric:'revenue'}]}])
  })
  it('横向比较先隔离币种，并优先合并口径、非调整数值',()=>{
    const p=panel([series('A',{id:'segment',scope:'cloud'}),series('A',{id:'adjusted',basis:'non-GAAP'}),series('A',{id:'gaap'}),series('B'),series('C',{currency:'TWD'}),series('D',{currency:'TWD'}),series('E',{currency:'EUR'})])
    const v=comparison(p,panelTrends(p),false)
    expect(v.currencies).toEqual(['USD','TWD'])
    expect(v.candidates.map(s=>s.id)).toEqual(['gaap','B'])
    expect(comparison(p,panelTrends(p),false,'cash_capex','TWD').candidates.map(s=>s.entity)).toEqual(['C','D'])
  })
  it('租价只展示可追溯的周度/日度基准，禁止将单日挂价快照拼接成历史',()=>{
    const p=panel([series('GETDEPLOYING_H100'),series('INSTANT'),series('SEMIANALYSIS_H100')],{id:'rental'})
    const trends=panelTrends(p)
    expect(singleCharts(p,trends,'')[0].series.map(s=>s.entity)).toEqual(['GETDEPLOYING_H100','SEMIANALYSIS_H100'])
    expect(comparison(p,trends,false).options).toEqual([])
  })
})
