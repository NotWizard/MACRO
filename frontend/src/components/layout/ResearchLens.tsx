import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ComputePanel, ComputeSeries, ComputeEntity, ComputeMetric } from '@/api/compute'
import { Choices } from '@/coss/choices'
import { compareOption, computeOption, formatCompute, preferredSeries } from '@/components/charts/computeOptions'
import { EChart } from '@/react/charts'

type Source = (series: ComputeSeries, child: ReactNode, className?: string, label?: string) => ReactNode
const narrow = typeof window !== 'undefined' ? window.matchMedia('(max-width: 760px)') : null
const subscribeWidth = (notify:()=>void) => {
  narrow?.addEventListener('change',notify)
  return ()=>narrow?.removeEventListener('change',notify)
}
export function researchUrl(panel: string, lens = '', entity = '') {
  const q = new URLSearchParams()
  if (lens) q.set('lens', lens)
  if (entity) q.set('entity', entity)
  return (q.size ? '?' + q.toString() : '') + '#compute-' + panel
}

// Normalize only at a shared observed date. No first-value or forward-fill proxy.
export function commonBase(series: ComputeSeries[], selected: string[]) {
  if (selected.length < 2 || series.length !== selected.length ||
    !selected.every(id => series.filter(s => s.entity === id).length === 1)) return []
  const dates = series.map(s => new Map(s.points.filter(p => p.value > 0).map(p => [p.period_end, p.value])))
  const base = [...dates[0]!.keys()].sort().find(d => dates.every(m => m.has(d)))
  if (!base) return []
  return series.map((s, i) => ({ ...s, unit: '指数', currency: null,
    points: s.points.filter(p => p.period_end >= base).map(p => ({ ...p, value: 100 * p.value / dates[i]!.get(base)! })) }))
}

export default function ResearchLens({panel, lensId, selected, choose, entities, metrics, source}: {
  panel: ComputePanel; lensId: string; selected: string; choose: (id: string) => void
  entities: Record<string, ComputeEntity>; metrics: Record<string, ComputeMetric>; source: Source
}) {
  const lens = panel.lenses![lensId]!
  const [indexed, setIndexed] = useState(false)
  const [specs, setSpecs] = useState(lens.entities)
  const [detail, setDetail] = useState('')
  const mobile = useSyncExternalStore(subscribeWidth,()=>narrow?.matches ?? false,()=>false)
  const name = (id: string) => entities[id]?.name ?? id
  const series = preferredSeries(panel.series.filter(s => s.entity === selected && s.kind === 'actual'))
  const cashView = lensId === 'payment'
  const required = (keys: string[]) => !cashView || (selected === 'ANTH'
    ? keys.some(k=>['cash_unrestricted','purchase_due_12m','purchase_commitments_total','operating_cash_flow_9m','revenue'].includes(k))
    : keys.some(k=>(['CRWV','NBIS'].includes(selected)
      ? ['cash_unrestricted','debt_due_12m','interest_expense_net','current_debt_carrying','revenue']
      : ['revenue','cash_unrestricted']).includes(k)))
  const percentile = series.find(s => s.metric === 'pb_percentile_5y')
  const charts = lens.charts.filter(([, keys])=>required(keys))
  const switchable = mobile ? charts : charts.slice(1)
  const activeDetail = switchable.find(([title])=>title===detail)?.[0] ?? switchable[0]?.[0]
  const visible = charts.filter(([title],i)=>(!mobile && i===0) || title===activeDetail)
  const allSpecs = lensId === 'memory' && indexed ? commonBase(panel.series.filter(s =>
    specs.includes(s.entity) && ['memory_spot_price','nand_wafer_spot_price'].includes(s.metric) && s.kind === 'actual' && s.points.length >= 2), specs) : []
  const show = (s: ComputeSeries) => formatCompute(s.points.at(-1)!.value, s.unit, s.currency)
  return <div className="compute-lens">
    <div className="compute-lens-controls">
      {lens.entities.length > 1 && !(lensId === 'memory' && indexed) && <Choices label={lensId === 'memory' ? '存储规格' : '研究对象'} value={selected}
        options={lens.entities.map(id => ({value: id, label: name(id)}))} change={id => {setIndexed(false);choose(id)}} />}
      {lensId === 'memory' && <Choices label="现货比较口径" value={indexed ? 'index' : 'level'}
        options={[{value:'level',label:'绝对价格'},{value:'index',label:'同日起点 = 100'}]} change={v => setIndexed(v === 'index')} />}
    </div>
    <p className="compute-muted">{lens.note}</p>
    {lensId === 'bonds' && <p className="compute-instrument">{series.find(s => s.metric === 'bond_yield_pct')?.scope ?? 'CoreWeave · 固定券成交待核验'}</p>}
    {lensId === 'assets' && percentile && <p className="compute-instrument">{name(selected)} · {entities[selected]?.group} · 当前 PB 位于自身近五年
      {' '}{source(percentile, show(percentile))} 分位 <small>（{percentile.points.at(-1)!.period_end}）</small></p>}
    {lensId === 'memory' && indexed ? <article className="compute-chart">
      <h3>存储现货：共同观测日起点为 100</h3>
      <fieldset className="compute-lens-controls"><legend>选择对比规格（至少两种）</legend>{lens.entities.map(id=>
        <label key={id}><input type="checkbox" checked={specs.includes(id)} disabled={specs.length<=2 && specs.includes(id)}
          onChange={e=>setSpecs(e.target.checked ? [...specs,id] : specs.filter(k=>k!==id))}/> {name(id)}</label>)}</fieldset>
      {allSpecs.length ? <><EChart option={compareOption(allSpecs, entities)} height="280px" />
        <p className="compute-muted">基准日 {allSpecs[0]!.points[0]!.period_end}；仅比较有共同观测的规格，不代表绝对价格相等。</p></>
        : <p className="compute-empty">没有足够的同日可比观测，不做错日归一化。</p>}
    </article> : <>
    {switchable.length > 1 && <div className="compute-lens-controls"><span className="compute-control-label">{mobile?'查看指标':'对照指标'}</span>
      <Choices label="图表指标" options={switchable.map(([t])=>({label:t,value:t}))} value={activeDetail!} change={setDetail}/></div>}
    <div className={'compute-charts-grid'+(visible.length===1?' compute-charts-grid--single':'')}>
      {visible.map(([title, keys]) => {
        const quarterOnly = (cashView && keys.includes('revenue')) || keys.includes('cash_capex') || keys.includes('dio')
        const ss = series.filter(s => keys.includes(s.metric) && (!quarterOnly || s.frequency==='quarterly')).sort((a,b) => keys.indexOf(a.metric)-keys.indexOf(b.metric))
        return <article className="compute-chart" key={title}>
          <h3>{name(selected)} · {title}</h3>
          {ss.length ? <>
            <div className="compute-readings">{ss.map(s => <div key={s.id} className="compute-reading">
              <span className="compute-reading-label">{metrics[s.metric]?.label} {s.frequency === 'annual' ? '· 全年' : ''}</span>
              {source(s, <><strong>{show(s)}</strong><small>{s.points.at(-1)!.period_end} ↗</small></>, 'compute-reading-trigger', '查看'+metrics[s.metric]?.label+'来源')}
            </div>)}</div>
            <EChart option={computeOption(ss, metrics, true)} height="260px" />
            {ss.filter(s=>s.disclosure_note).map(s=><p key={s.id} className="compute-muted">{s.disclosure_note}</p>)}
            {ss.every(s => s.points.length === 1) && <p className="compute-muted">单次披露，仅显示观测点。</p>}
            {ss.filter(s => s.horizons).map(s => <p key={s.id} className="compute-muted">同规格报价变化：
              {(['4w','13w'] as const).map((k,i) => <span key={k}>{i ? ' · ' : ''}{k === '4w' ? '四周' : '十三周'} {s.horizons![k] == null ? '无可比基期' : formatCompute(s.horizons![k]!, '%')}</span>)}</p>)}
          </> : <p className="compute-empty">暂无同口径的已核实观测；不以其他产品或不同期间代填。</p>}
        </article>
      })}
    </div></>}
  </div>
}
