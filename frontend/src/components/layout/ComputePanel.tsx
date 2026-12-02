import { useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import ResearchLens, { researchUrl } from './ResearchLens'
import { Choices } from '@/coss/choices'
import { Checkbox } from '@/coss/ui/checkbox'
import { CheckboxGroup } from '@/coss/ui/checkbox-group'
import { Button } from '@/coss/ui/button'
import { Table } from '@/coss/ui/table'
import { useTheme } from '@/react/state'
import { EChart } from '@/react/charts'
import { Tip } from '@/react/ui'
import type {
  ComputeEntity,
  ComputeInterpretation,
  ComputeMetric,
  ComputePanel as Panel,
  ComputeSeries,
  ComputeValuationSnapshot,
  EpsPilot,
} from '@/api/compute'
import { compareOption, computeOption, formatCompute } from '@/components/charts/computeOptions'
import { companyList, comparison, panelTrends, singleCharts } from './computePanelModel'

export interface PanelPreferences {
  company?: string
  mode?: string
  compareMetric?: string
  currency?: string
  companySets?: Record<string, string[]>
}
type Props = {
  panel: Panel
  entities: Record<string, ComputeEntity>
  metrics: Record<string, ComputeMetric>
  analysis?: ComputeInterpretation
  analysisStale?: boolean
  preferences: PanelPreferences
  update: (next: Partial<PanelPreferences>) => void
  rememberSource: (el: HTMLElement) => void
}

const modes = [
  { value: 'single', label: '单公司深挖' },
  { value: 'compare', label: '横向对比' },
]
const labels = (ids: string[], names: (id: string) => string) =>
  ids.map((value) => ({ value, label: names(value) }))
const external = { target: '_blank', rel: 'noopener noreferrer' }

function Valuation({ v, company }: { v: ComputeValuationSnapshot; company: string }) {
  const items = [
    ['前瞻 P/E', v.forward_pe],
    ['TTM P/E', v.trailing_pe],
    ['EV / EBITDA', v.ev_to_ebitda],
    ['总市值', v.market_cap],
  ] as const
  return (
    <section className="compute-valuation-strip" aria-label={company + '估值快照'}>
      <div className="compute-valuation-head">
        <span>{company} · 市场估值快照</span>
        <span className="compute-muted">
          截至 {v.as_of}{' '}
          {v.source_url && (
            <>
              ·{' '}
              <a href={v.source_url} {...external} className="compute-link">
                估值来源 ↗
              </a>
            </>
          )}
        </span>
      </div>
      <dl className="compute-valuation-items">
        {items.map(
          ([name, n]) =>
            n != null && (
              <div key={name} className="compute-val-item">
                <dt>{name}</dt>
                <dd className="tnum">
                  {formatCompute(n, name === '总市值' ? 'currency' : 'ratio', v.currency)}
                </dd>
              </div>
            ),
        )}
      </dl>
    </section>
  )
}

function EpsExpectations({ pilot, company }: { pilot: EpsPilot; company: string }) {
  const davis = pilot.davis
  const verdict: Record<string,string> = {unconfirmed:'未确认',both_down:'EPS 与倍数同时下降',eps_only:'仅 EPS 下调',multiple_only:'仅估值倍数下降',neither:'未见两者同步下降'}
  return (
    <section className="compute-eps-pilot" aria-label="固定财季 EPS 预期">
      {davis && <section aria-label="盈利与估值双杀验证" className="compute-davis">
        <h3>{company} · {davis.target} 双杀验证：{verdict[davis.status] ?? '未确认'}</h3>
        <p>{davis.reason}</p>
        {davis.cohorts.map(c=><div key={[c.vendor,c.scope,c.basis,c.version].join('|')}>
          <p>{c.vendor} · {c.basis} · {verdict[c.status] ?? '未确认'}：{c.reason}</p>
          {[c.previous,c.latest].map(v=>v && <p key={v.date} className="tnum">{v.date} · <a className="compute-link" href={v.eps_url} {...external}>年度 EPS {v.eps} ↗</a>
            {' · '}{v.close != null && v.close_url ? <a className="compute-link" href={v.close_url} {...external}>收盘 {v.close} 美元 ↗</a> : '无同日收盘'}
            {' · '}同目标 P/E {v.pe != null ? formatCompute(v.pe,'ratio') : '不可比'}</p>)}
        </div>)}
        <p className="compute-muted">只比较同一财年的两次同口径观察；滚动前瞻 P/E 与一次股价回撤不作确认依据。</p>
      </section>}
      <h3>
        {company} · {pilot.target} EPS 预期
      </h3>
      {!pilot.cohorts.length && <p>尚无已核实的同源、同财季 EPS 共识快照，修订方向未知。</p>}
      {pilot.cohorts.map((c) => (
        <p key={[c.vendor, c.basis, c.scope, c.version].join('|')}>
          {c.vendor} · {c.basis} · {c.scope}：
          {c.previous && (
            <>
              <a className="compute-link" href={c.previous.url} {...external}>
                {c.previous.date} · {c.previous.value}
              </a>{' '}
              →{' '}
            </>
          )}
          <a className="compute-link" href={c.latest.url} {...external}>
            {c.latest.date} · {c.latest.value} 美元/股
          </a>
          。
          {c.delta == null
            ? '仅一个观测日，方向未知'
            : c.delta === 0
              ? '较前次持平'
              : (c.delta > 0 ? '上修 ' : '下修 ') + Math.abs(c.delta) + ' 美元/股'}
          。
        </p>
      ))}
    </section>
  )
}

export default function ComputePanel({
  panel,
  entities,
  metrics,
  analysis,
  analysisStale,
  preferences,
  update,
  rememberSource,
}: Props) {
  const theme = useTheme()
  const loc = useLocation()
  const navigate = useNavigate()
  const query = new URLSearchParams(loc.search)
  const lensId = query.get('lens') ?? ''
  const lens = panel.lenses?.[lensId]
  const requested = query.get('entity') ?? preferences.company
  const subject = lens?.entities.includes(requested ?? '') ? requested! : (lens?.entities[0] ?? '')
  const baseTitle = ({ demand: '资本投入', rental: 'GPU 租价', quality: '库存与回款', earnings: '实际盈利' } as Record<string,string>)[panel.id]
  function selectCompany(company: string) {
    update({company})
    if (query.has('entity')) navigate(researchUrl(panel.id, '', company), {preventScrollReset:true})
  }
  const rail = useRef<HTMLDivElement>(null)
  const moreDetails = useRef<HTMLDetailsElement>(null)
  const rental = panel.id === 'rental'
  const trends = useMemo(() => panelTrends(panel), [panel])
  const companies = useMemo(
    () => companyList(panel, entities, trends, requested),
    [panel, entities, trends, requested],
  )
  const { selected } = companies
  const name = (id: string) => entities[id]?.name ?? id
  const metric = (id: string) => metrics[id]?.label ?? id
  const seriesName = (s: ComputeSeries) => (rental ? name(s.entity) : metric(s.metric))
  const comp = useMemo(
    () =>
      comparison(
        panel,
        trends,
        entities[selected]?.group === '部署',
        preferences.compareMetric,
        preferences.currency,
      ),
    [panel, trends, entities, selected, preferences.compareMetric, preferences.currency],
  )
  const compare = preferences.mode === 'compare' && !rental && comp.options.length > 0
  const filterKey = JSON.stringify([comp.metric, comp.currency])
  const activeCompare = useMemo(() => {
    const chosen = preferences.companySets?.[filterKey]
    const matches = chosen && comp.candidates.filter((s) => chosen.includes(s.entity))
    return matches?.length ? matches : comp.candidates.slice(0, 6)
  }, [comp, filterKey, preferences.companySets])
  const compareChart = useMemo(
    () =>
      compare && activeCompare.length ? compareOption(activeCompare, entities, metrics[comp.metric]) : null,
    [compare, activeCompare, entities, metrics, comp.metric, theme],
  )
  const charts = useMemo(
    () =>
      compare
        ? []
        : singleCharts(panel, trends, selected, entities[selected]?.group).map((c) => ({
            ...c,
            option: c.series.length ? computeOption(c.series, metrics) : null,
          })),
    [panel, trends, selected, metrics, entities, compare, theme],
  )
  const point = (s: ComputeSeries) => s.points[s.points.length - 1]!
  const valuation = !rental && panel.valuation?.[selected]
  const pilot = panel.eps_pilot?.[selected]
  function sourceLink(s: ComputeSeries, children: ReactNode, className = 'compute-link', ariaLabel?: string) {
    const params = new URLSearchParams(loc.search)
    params.set('series', s.id)
    return (
      <Link
        key={s.id}
        className={className}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        to={{ pathname: loc.pathname, search: params.toString(), hash: loc.hash }}
        state={{ computeEvidence: true }}
        preventScrollReset
        onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) rememberSource(e.currentTarget)
        }}
      >
        {children}
      </Link>
    )
  }
  return (
    <section
      id={'compute-' + panel.id}
      className="compute-section"
      aria-labelledby={'compute-title-' + panel.id}
      tabIndex={-1}
    >
      <header className="compute-section-header">
        <div className="compute-section-title-row">
          <div>
            <h2 id={'compute-title-' + panel.id}>{panel.title}</h2>
            <p className="compute-section-question">{panel.question}</p>
          </div>
          {!lens && !rental && comp.options.length > 0 && (
            <Choices
              label="视图模式"
              value={compare ? 'compare' : 'single'}
              options={modes}
              change={(mode) => update({ mode })}
            />
          )}
        </div>
        {analysis && (
          <p className="compute-section-finding">
            <span>板块判断</span>
            {analysis.headline} {analysisStale && <small>待复核</small>}
          </p>
        )}
      </header>
      {(analysis || panel.caveat) && (
        <aside className="compute-analysis" aria-label={panel.title + '板块解读'}>
          <div className="compute-analysis-main">
            <strong>{analysis ? '下一步观察' : '板块口径'}</strong>
            <p>{analysis?.watch ?? '板块解读待本地 Agent 更新。'}</p>
          </div>
          <details className="compute-analysis-evidence">
            <summary>{analysis ? '判断依据与口径提示' : '展开口径提示'}</summary>
            {analysis && <p>{analysis.evidence}</p>}
            {panel.caveat && <p className="compute-muted">{panel.caveat}</p>}
          </details>
        </aside>
      )}
      {panel.lenses && Object.keys(panel.lenses).length > 0 && <nav className="compute-lens-nav" aria-label="研究视角">
        {[['',baseTitle ?? '公司经营'], ...Object.entries(panel.lenses).map(([k,v])=>[k,v.title])].map(([k,t])=>
          <Link key={k} aria-current={(lens ? lensId===k : !k) ? 'page' : undefined}
            to={researchUrl(panel.id,k)} preventScrollReset>{t}</Link>)}
      </nav>}
      {lensId === 'expectations' && lens ? <div className="compute-lens">
        <Choices label="预期观察公司" value={subject} options={labels(lens.entities,name)}
          change={id=>navigate(researchUrl(panel.id,lensId,id),{preventScrollReset:true})} />
        {panel.eps_pilot?.[subject] ? <EpsExpectations company={name(subject)} pilot={panel.eps_pilot[subject]!}/> :
          <p className="compute-empty">未取得该公司固定目标期的可比快照；双杀未确认。</p>}
      </div> : lens ? <ResearchLens key={lensId} panel={panel} lensId={lensId} selected={subject}
        choose={id => navigate(researchUrl(panel.id,lensId,id), {preventScrollReset:true})}
        entities={entities} metrics={metrics} source={sourceLink} /> : compare ? (
        <>
          <section aria-label="横向对比配置" className="compute-compare-controls">
            <div className="compute-compare-row">
              <span className="compute-control-label">对比指标</span>
              <Choices
                label="选择对比指标"
                options={labels(comp.options, metric)}
                value={comp.metric}
                change={(compareMetric) => update({ compareMetric })}
              />
            </div>
            {comp.currencies.length > 1 && (
              <div className="compute-compare-row">
                <span className="compute-control-label">货币口径</span>
                <Choices
                  label="选择对比币种"
                  options={labels(comp.currencies, (id) => id)}
                  value={comp.currency!}
                  change={(currency) => update({ currency })}
                />
              </div>
            )}
            <fieldset>
              <legend className="compute-control-label">同业公司（可选 1–8 家）</legend>
              <CheckboxGroup
                aria-label="勾选对比公司"
                value={activeCompare.map((row) => row.entity)}
                onValueChange={(ids) => {
                  if (ids.length >= 1 && ids.length <= 8)
                    update({ companySets: { ...preferences.companySets, [filterKey]: ids } })
                }}
              >
                {comp.candidates.map((s) => {
                  const checked = activeCompare.some((row) => row.entity === s.entity)
                  return (
                    <label key={s.entity} className="compute-compare-checkbox">
                      <Checkbox
                        value={s.entity}
                        aria-label={name(s.entity)}
                        disabled={checked ? activeCompare.length <= 1 : activeCompare.length >= 8}
                      />
                      {name(s.entity)}
                    </label>
                  )
                })}
              </CheckboxGroup>
              <span className="compute-compare-status" role="status">
                已选 {activeCompare.length} 家
              </span>
            </fieldset>
          </section>
          {compareChart && (
            <article className="compute-chart compute-chart--full">
              <header className="compute-chart-heading">
                <h3>{metric(comp.metric)} · 多公司横向对比</h3>
              </header>
              <EChart option={compareChart} notMerge height="340px" />
              <div className="compute-compare-table-wrap">
                <Table className="compute-compare-table">
                  <caption className="sr-only">{metric(comp.metric)} · 同业最新可比披露</caption>
                  <thead>
                    <tr>
                      {['公司', '最新期间', '最新数值', '口径 / 范围', '溯源'].map((h, i) => (
                        <th key={h} scope="col" className={i === 2 ? 'num' : ''}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeCompare
                      .slice()
                      .sort((a, b) => point(b).value - point(a).value)
                      .map((s) => (
                        <tr key={s.id}>
                          <th scope="row">{name(s.entity)}</th>
                          <td className="tnum">
                            {point(s).period_end}
                            {s.stale && ' · 滞后'}
                          </td>
                          <td className="num tnum">{formatCompute(point(s).value, s.unit, s.currency)}</td>
                          <td>
                            {s.basis} · {s.scope}
                          </td>
                          <td>
                            {sourceLink(
                              s,
                              '原文',
                              'compute-link',
                              name(s.entity) + ' · ' + metric(s.metric) + '原文',
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </Table>
              </div>
            </article>
          )}
        </>
      ) : (
        <>
          {!rental && (
            <section className="compute-companies" aria-label={panel.title + '观察公司'}>
              <p className="compute-control-label">
                {companies.more.length ? '核心公司（有连续披露）' : '观察公司'}
              </p>
              <div ref={rail}>
                {companies.quick.length > 0 && (
                  <Choices
                    label="观察公司"
                    options={labels(companies.quick, name)}
                    value={selected}
                    change={selectCompany}
                  />
                )}
              </div>
              {companies.more.length > 0 && (
                <details ref={moreDetails} className="compute-company-details">
                  <summary>
                    更多有连续数据公司（{companies.more.reduce((n, [, ids]) => n + ids.length, 0)} 家）
                  </summary>
                  {companies.more.map(([group, ids]) => (
                    <div key={group} className="compute-company-group">
                      <span>{group}</span>
                      <div className="compute-picks" role="group" aria-label={group}>
                        {ids.map((id) => (
                          <Button
                            key={id}
                            onClick={() => {
                              selectCompany(id)
                              if (moreDetails.current) moreDetails.current.open = false
                              requestAnimationFrame(() =>
                                rail.current?.querySelector<HTMLElement>('[data-checked]')?.focus(),
                              )
                            }}
                          >
                            {name(id)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))}
                </details>
              )}
              {companies.pending.length > 0 && (
                <details className="compute-company-details compute-pending-details">
                  <summary>待补数 / 单期观察名单（{companies.pending.length} 家）</summary>
                  <ul className="compute-pending-list">
                    {companies.pending.map((p) => (
                      <li key={p.id}>
                        {p.name}
                        <span className="compute-muted">
                          （{p.group}）· {p.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
          )}
          {valuation && <Valuation v={valuation} company={name(selected)} />}
          {pilot && !panel.lenses?.expectations && <EpsExpectations pilot={pilot} company={name(selected)} />}
          {charts.length ? (
            <div
              className={'compute-charts-grid' + (charts.length === 1 ? ' compute-charts-grid--single' : '')}
            >
              {charts.map((c) => (
                <article className="compute-chart" key={c.title}>
                  <header className="compute-chart-heading">
                    <h3>
                      {!rental && selected ? name(selected) + ' · ' : ''}
                      {c.title}
                    </h3>
                  </header>
                  {panel.id === 'demand' && c.primary && (
                    <p className="compute-attribution">
                      现金 CapEx 衡量当季实际现金购买 PP&amp;E；公司披露口径可能计入融资租赁，两者不直接相加。
                    </p>
                  )}
                  {c.readings.length > 0 && (
                    <div className="compute-readings" aria-label="最新读数">
                      {c.readings.map((s) => (
                        <div className="compute-reading" key={s.id}>
                          <span className="compute-reading-label">
                            {seriesName(s)}{' '}
                            {metrics[s.metric]?.description && (
                              <Tip text={metrics[s.metric]!.description} label={seriesName(s) + '口径'} />
                            )}
                          </span>
                          {sourceLink(
                            s,
                            <>
                              <strong className="compute-reading-value tnum">
                                {formatCompute(point(s).value, s.unit, s.currency)}
                              </strong>
                              <span className="compute-reading-date">
                                {point(s).period_end}
                                {s.stale && ' · 滞后'}
                              </span>
                            </>,
                            'compute-reading-trigger',
                            '查看' + seriesName(s) + '来源',
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  {c.option ? (
                    <>
                      <EChart option={c.option} notMerge height={charts.length === 1 ? '320px' : '270px'} />
                      <div className="compute-chart-source" aria-label="查看图表来源">
                        {c.series.map((s) =>
                          sourceLink(s, seriesName(s) + ' · ' + s.points.length + ' 期 · 来源'),
                        )}
                      </div>
                    </>
                  ) : (
                    <p className="compute-empty">
                      {panel.id === 'demand'
                        ? '暂未取得这家公司的可比单季资本开支。租赁、指引和全年金额不用于补齐。'
                        : '暂未取得这家公司的可比订单序列。已核实的交付窗口见板块解读；月营收不代替订单。'}
                    </p>
                  )}
                  {c.series.some((s) => s.metric === 'gpu_hour_price') && (
                    <p className="compute-attribution">
                      <a
                        href="https://getdeploying.com/dataset/gpu-prices"
                        {...external}
                        className="compute-link"
                      >
                        GetDeploying
                      </a>{' '}
                      ·{' '}
                      <a
                        href="https://creativecommons.org/licenses/by/4.0/"
                        {...external}
                        className="compute-link"
                      >
                        CC BY 4.0
                      </a>{' '}
                      · 同型号按需挂牌周中位数，非成交价；本周暂定。
                    </p>
                  )}
                  {c.series.some((s) => s.metric === 'gpu_rental_composite') && (
                    <p className="compute-attribution">
                      <a href="https://gpu-index.semianalysis.com/" {...external} className="compute-link">
                        SemiAnalysis Spot-Contract Composite
                      </a>{' '}
                      · 部分历史可能重建或修订，不与挂牌周价拼接。
                    </p>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <p className="compute-empty">本板块暂未取得可比的连续数据。</p>
          )}
        </>
      )}
    </section>
  )
}
