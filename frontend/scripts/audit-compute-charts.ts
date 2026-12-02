// Read-only inventory: reuse the actual UI selectors, not a duplicate list of chart series.
// Run from frontend: npx --no-install vite-node scripts/audit-compute-charts.ts -- 2026-11-23
import { comparison, panelTrends, singleCharts } from '../src/components/layout/computePanelModel'
import type { ComputeOverview, ComputePanel, ComputeSeries } from '../src/api/compute'

const day = process.argv.findLast(arg => /^\d{4}-\d{2}-\d{2}$/.test(arg))
if (!day) throw Error('Supply an explicit Shanghai as-of date, YYYY-MM-DD')
const base = process.env.MACRO_AUDIT_BASE || 'http://127.0.0.1:8000/api/v1/compute'
async function read<T>(path: string): Promise<T> {
  const r = await fetch(base+path)
  if (!r.ok) throw Error(path+' HTTP '+r.status)
  return r.json() as Promise<T>
}
const ord = (d: string) => Date.parse(d+'T00:00:00Z')/86400000
const month = (d:string) => Number(d.slice(0,4))*12+Number(d.slice(5,7))
const snapshots = new Set(['forward_pe','trailing_pe','ev_to_ebitda','market_cap'])
function gaps(s:ComputeSeries) {
  const ts=s.points.map(p=>p.period_end)
  const out:string[]=[]
  for(let i=1;i<ts.length;i++){
    const a=ts[i-1],b=ts[i],days=ord(b)-ord(a)
    const miss=s.frequency==='daily'? days-1:s.frequency==='weekly'?Math.max(0,Math.round(days/7)-1):
      s.frequency==='monthly'?month(b)-month(a)-1:s.frequency==='quarterly' && days>115?Math.round(days/91.31)-1:
      s.frequency==='annual' && days>410?Math.round(days/365.24)-1:0
    if(miss>0) out.push(a+'..'+b+' ('+miss+')')
  }
  return out
}
const cells=(a:unknown[])=>a.map(c=>String(c??'').replace(/[\t\r\n]+/g,' ')).join('\t')
const overview=await read<ComputeOverview>('/overview?as_of='+day)
const rows:unknown[][]=[]
for(const {id} of overview.panels){
  const panel=await read<ComputePanel>('/panels/'+id+'?as_of='+day+'&version='+overview.data_hash)
  const trends=panelTrends(panel)
  const cmp=new Set<string>()
  for(const m of comparison(panel,trends,false).options){
    const c=comparison(panel,trends,false,m)
    for(const currency of c.currencies.length?c.currencies:[undefined])
      for(const s of comparison(panel,trends,false,m,currency).candidates) cmp.add(s.id)
  }
  for(const entity of panel.entities){
    const singles=singleCharts(panel,trends,entity,overview.entities[entity]?.group)
    const lineIds=new Set(singles.flatMap(c=>c.series.map(s=>s.id)))
    for(const [chart,metrics] of panel.charts) for(const metric of metrics){
      // The two rental charts are deliberately different universes; exact provider quotes are evidence, not market indices.
      if(id==='rental' && ((entity.startsWith('SEMIANALYSIS_')) !== (metric==='gpu_rental_composite'))) continue
      const series=panel.series.filter(s=>s.entity===entity && s.metric===metric)
      if(!series.length){rows.push([id,chart,entity,metric,'','','','','',0,'','','无同指标事实；不等于零／不等于公司未披露','','','','',day,overview.data_hash]);continue}
      for(const s of series){
        const holes=gaps(s)
        const snapshot=snapshots.has(metric)||id==='rental'&&!/^(SEMIANALYSIS|GETDEPLOYING)_/.test(entity)
        const status=lineIds.has(s.id)?(snapshot?'快照散点':'图线'):s.kind!=='actual'?'非实绩证据':s.points.length<2?'仅单点':s.frequency==='annual'?'年频非首选':'未进入单公司图线'
        rows.push([id,chart,entity,metric,s.id,s.kind,s.frequency,s.basis,s.scope,s.points.length,s.points[0]?.period_end,s.points.at(-1)?.period_end,status,cmp.has(s.id)?'可比候选':'',holes.length,holes.join('; '),snapshot?'快照间隔不等于漏发':s.stale?'末期较旧，需核实披露':'',day,overview.data_hash])
      }
    }
  }
}
if((await read<ComputeOverview>('/overview?as_of='+day)).data_hash!==overview.data_hash) throw Error('Facts changed; retry the audit')
console.log(cells(['panel','chart','entity','metric','series_id','kind','frequency','basis','scope','points','first','last','single_status','compare','gap_intervals','gap_boundaries_and_expected_slots','note','as_of','version']))
for(const row of rows) console.log(cells(row))
