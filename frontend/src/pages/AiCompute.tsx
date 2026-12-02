import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiError } from '@/api/client'
import {
  computeApi,
  type ComputeOverview,
  type ComputePanel as Panel,
  type ComputePulse,
  type ComputePulsePoint,
} from '@/api/compute'
import { Button } from '@/coss/ui/button'
import { Table } from '@/coss/ui/table'
import { SectionLinks } from '@/coss/choices'
import { Sheet, SheetClose, SheetDescription, SheetPopup, SheetTitle } from '@/coss/ui/sheet'
import { useLoad } from '@/react/state'
import { formatCompute } from '@/components/charts/computeOptions'
import ComputePanel, { type PanelPreferences } from '@/components/layout/ComputePanel'
import { researchUrl } from '@/components/layout/ResearchLens'
import './compute.css'

const tabs: Record<string, string> = {
  earnings: '盈利',
  demand: '客户与资金',
  manufacturing: '制造交付',
  rental: '市场价格',
  power: '电力部署',
  quality: '库存与估值',
}
const categories: Record<string, [string, string]> = {
  earnings: ['盈利现状', 'earnings'],
  outlook: ['盈利预期', 'earnings'],
  conditions: ['需求与交付', 'demand'],
}
const researchPaths: Record<string,[string,string,string]> = {
  orders:['上游兑现','manufacturing',''], cash:['下游承受力','demand','payment'],
  bonds:['下游承受力','demand','bonds'], memory:['价格与盈利预期','rental','memory'],
  assets:['价格与盈利预期','quality','assets'], earnings:['上游兑现','earnings',''], eps:['价格与盈利预期','earnings','expectations'],
}
const external = { target: '_blank', rel: 'noopener noreferrer' }
const format = (p?: ComputePulsePoint | null, u?: string) =>
  p ? formatCompute(p.value, u ?? p.unit, p.currency) : '—'

function PulseDetail({ p, panel }: {p:ComputePulse; panel:string}) {
  const spec: [string, string[], string[][]] | null = panel === 'demand'
    ? ['云巨头资本开支与合同', ['公司','现金 CapEx','占经营现金流','RPO'],p.hyperscaler_capex.map(r=>[r.name,format(r.cash_capex),format(r.capex_to_ocf,'%'),format(r.rpo)])]
    : panel === 'earnings' ? ['芯片与晶圆龙头',['公司','营收同比','毛利率','前瞻 P/E'],p.earnings_leaders.map(r=>[r.name,format(r.revenue_yoy,'%'),format(r.gross_margin,'%'),format(r.forward_pe,'ratio')])]
    : panel === 'manufacturing' ? ['台湾 ODM 月营收',['公司','近三月同比','单月营收','期间'],p.odm_momentum.map(r=>[r.name,format(r.monthly_revenue_3m_yoy,'%'),format(r.monthly_revenue),(r.monthly_revenue??r.monthly_revenue_3m_yoy)?.period_end.slice(0,7)??'—'])]
    : panel === 'rental' ? ['GPU 租价截面',['配置','报价','观测日'],p.rental_snapshot.map(r=>[r.name,formatCompute(r.value,r.unit),r.period_end])] : null
  if (!spec || !spec[2].length) return null
  const [title, cols, rows] = spec
  return <details className="compute-footnotes"><summary>{title} · 同业读数</summary>
    <Table className="compute-pulse-table"><caption className="sr-only">{title}</caption>
      <thead><tr>{cols.map(c=><th key={c} scope="col">{c}</th>)}</tr></thead>
      <tbody>{rows.map(([n,...cells])=><tr key={n}><th scope="row">{n}</th>{cells.map((v,i)=><td key={i} className="tnum">{v}</td>)}</tr>)}</tbody>
    </Table></details>
}
function KeyChanges({data}: {data:ComputeOverview}) {
  return <section className="compute-pulse" aria-label="本期关键变化"><header className="compute-summary-header"><h2>本期关键变化</h2>
    <span className="compute-muted">与上次同口径观测比较</span></header>
    {data.pulse?.key_changes?.length ? <ul className="compute-changes">{data.pulse.key_changes.map(r=>{
      const delta=r.value-r.previous
      return <li key={r.series_id}><Link to={researchUrl(r.panel,r.lens,r.entity)}>
        <span>{data.entities[r.entity]?.name} · {data.metrics[r.metric]?.label}</span>
        <strong className="tnum">{formatCompute(r.value,r.unit,r.currency)}</strong>
        <span className="compute-muted tnum">{delta>0?'+':''}{formatCompute(delta,r.unit==='%'?'个百分点':r.unit,r.currency)} · {r.previous_date} → {r.date}</span>
        <span className="compute-change-action">看证据 →</span>
      </Link></li>
    })}</ul> : <p className="compute-muted">暂无可比较的本期变化。</p>}
  </section>
}

function Overview({ data }: { data: ComputeOverview }) {
  const report = data.analysis
  return (
    <>
      <section className="compute-overview" aria-labelledby="compute-summary-title">
        <header className="compute-summary-header">
          <h2 id="compute-summary-title">经营判断</h2>
          <span className="compute-muted">
            {report ? report.payload.as_of + ' · ' + report.payload.agent : '待本地 Agent 更新'}
          </span>
        </header>
        {report ? (
          <>
            {report.stale && <p className="compute-stale">这份解读之后有新数据入库，尚待本地 Agent 复核。</p>}
            <p className="compute-overall">{report.payload.overall}</p>
            <div className="compute-summary-grid">
              {report.payload.summary.map((item) => {
                const path = item.research_path && researchPaths[item.research_path]
                return (
                <article key={item.id}>
                  {categories[item.id] && (
                    <Link className="compute-summary-category" to={path ? researchUrl(path[1], path[2], item.focus_entity ?? '') : '#compute-' + categories[item.id]![1]}>
                      {path ? path[0] : categories[item.id]![0]} →
                    </Link>
                  )}
                  <h3>{item.headline}</h3>
                  <p>{item.text}</p>
                </article>
              )})}
            </div>
            {report.payload.sources.length > 0 && (
              <details className="compute-report-sources">
                <summary>核验原文（{report.payload.sources.length}）</summary>
                <div className="compute-source-links">
                  {report.payload.sources.map((item) => (
                    <a key={item.url} href={item.url} {...external} className="compute-link">
                      {item.title} ↗
                    </a>
                  ))}
                </div>
              </details>
            )}
          </>
        ) : (
          <p className="compute-muted leading-7">
            结论区预留给本地 Agent。运行 ai-compute-collect skill 并发布报告后显示；页面本身不生成结论。
          </p>
        )}
      </section>
      <KeyChanges data={data} />
    </>
  )
}

type RefreshVersion = (err: unknown) => void
function ResearchPanel({
  data,
  id,
  title,
  cache,
  onVersionError,
  preferences,
  update,
  rememberSource,
}: {
  data: ComputeOverview
  id: string
  title: string
  cache: Map<string, Panel>
  onVersionError: RefreshVersion
  preferences: PanelPreferences
  update: (p: Partial<PanelPreferences>) => void
  rememberSource: (el: HTMLElement) => void
}) {
  const {
    data: panel,
    error,
    retry,
  } = useLoad(
    async (s) => {
      const cached = cache.get(id)
      if (cached) return cached
      try {
        const result = await computeApi.panel(id, data.data_hash, s)
        if (!s.aborted) cache.set(id, result)
        return result
      } catch (e) {
        if (!s.aborted) onVersionError(e)
        throw e
      }
    },
    [id, data.data_hash],
  )
  if (error)
    return (
      <p role="alert" className="compute-empty">
        本板块暂时无法读取。
        <Button className="compute-link" onClick={retry}>
          重新读取
        </Button>
      </p>
    )
  if (!panel)
    return (
      <p role="status" className="compute-empty">
        正在读取{title}…
      </p>
    )
  return (
    <ComputePanel
      panel={panel}
      entities={data.entities}
      metrics={data.metrics}
      analysis={data.analysis?.payload.panels[id]}
      analysisStale={data.analysis?.stale}
      preferences={preferences}
      update={update}
      rememberSource={rememberSource}
    />
  )
}

function Evidence({
  overview,
  panel,
  id,
  onVersionError,
}: {
  overview: ComputeOverview
  panel: string
  id: string
  onVersionError: RefreshVersion
}) {
  const [limit, setLimit] = useState(40)
  const { data, error, retry } = useLoad(
    async (s) => {
      try {
        return await computeApi.series(panel, id, overview.data_hash, s)
      } catch (e) {
        if (!s.aborted) onVersionError(e)
        throw e
      }
    },
    [overview.data_hash, panel, id],
  )
  if (error)
    return (
      <p className="compute-empty" role="alert">
        此来源暂时无法读取。
        <Button className="compute-link" onClick={retry}>
          重新读取
        </Button>
      </p>
    )
  if (!data)
    return (
      <p role="status" className="compute-empty">
        正在读取原始披露…
      </p>
    )
  return (
    <>
      <h3 className="font-semibold">
        {overview.entities[data.entity]?.name ?? data.entity} ·{' '}
        {overview.metrics[data.metric]?.label ?? data.metric}
      </h3>
      <p className="compute-muted mt-2 leading-6">
        {overview.metrics[data.metric]?.description}
        <br />
        {data.scope} · {data.basis}
      </p>
      {data.points.length === 0 && <p className="compute-empty">尚无已核实的原始观察。</p>}
      {data.points
        .slice(-limit)
        .reverse()
        .map((p, i) => (
          <article key={p.period_end + ':' + i} className="compute-source-row">
            <p className="font-medium">
              {p.period_end} · {formatCompute(p.value, p.unit, p.currency)}
            </p>
            <p className="compute-muted">
              发布 {p.published_at.slice(0, 10)} · {p.frequency} · {p.method}
            </p>
            <p className="compute-muted break-words">{p.source_locator}</p>
            <p className="compute-muted">{p.source_excerpt}</p>
            {(p.source_urls ?? [p.source_url]).map((url) => (
              <a key={url} className="compute-link block break-all" href={url} {...external}>
                {url} ↗
              </a>
            ))}
          </article>
        ))}
      {data.points.length > limit && <Button onClick={()=>setLimit(n=>n+40)}>查看更早观测（已显示 {limit}/{data.points.length}）</Button>}
    </>
  )
}

export default function AiCompute() {
  const { data, loading, error, retry } = useLoad(computeApi.overview)
  const loc = useLocation(),
    navigate = useNavigate()
  const workspace = useRef<HTMLDivElement>(null),
    sourceTrigger = useRef<HTMLElement | null>(null),
    closeButton = useRef<HTMLButtonElement>(null)
  const [preferences, setPreferences] = useState<Record<string, PanelPreferences>>({})
  const cache = useMemo(() => new Map<string, Panel>(), [data?.data_hash])
  const revalidated = useRef<string | null>(null)
  const onVersionError = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 409 && data && revalidated.current !== data.data_hash) {
        revalidated.current = data.data_hash
        void retry()
      }
    },
    [data, retry],
  )
  const active = data?.panels.find((p) => loc.hash === '#compute-' + p.id)
  const sourceId = active ? new URLSearchParams(loc.search).get('series') : null
  const hasWorkspace = !!data
  useEffect(() => {
    if (hasWorkspace && loc.hash.startsWith('#compute-'))
      workspace.current?.scrollIntoView({ block: 'start' })
  }, [loc.hash, hasWorkspace])
  const section = (id: string) => {
    const hash = '#compute-' + id
    if (hash !== loc.hash || loc.search) navigate({ pathname: loc.pathname, hash })
  }
  function closeSheet() {
    if (!sourceId) return
    if (loc.state?.computeEvidence) {
      navigate(-1)
      return
    }
    const params = new URLSearchParams(loc.search)
    params.delete('series')
    navigate(
      { pathname: loc.pathname, search: params.toString(), hash: loc.hash },
      { replace: true, preventScrollReset: true },
    )
  }
  return (
    <div className="compute-page">
      <header className="compute-page-header">
        <div>
          <h1 className="font-editorial">AI 算力全景</h1>
          <p className="compute-muted">跟踪盈利变化、资本投入和交付能否兑现</p>
        </div>
      </header>
      {error && (
        <p role="alert" className="compute-empty">
          数据暂时无法读取。
          <Button onClick={retry} className="compute-link">
            重新读取
          </Button>
        </p>
      )}
      {loading && (
        <p role="status" className="compute-empty">
          正在读取算力数据…
        </p>
      )}
      {data && (
        <div id="compute-directory" ref={workspace} className="compute-layout" tabIndex={-1}>
          <div className="compute-nav">
            <SectionLinks
              label="算力研究板块"
              options={[{ id: 'directory', title: '经营总览' }, ...data.panels].map((p) => ({
                value: p.id,
                label: tabs[p.id] ?? p.title,
                href: loc.pathname + '#compute-' + p.id,
              }))}
              value={active?.id ?? 'directory'}
              change={section}
            />
          </div>
          {active ? (
            <ResearchPanel
              key={active.id + ':' + data.data_hash}
              data={data}
              id={active.id}
              title={active.title}
              cache={cache}
              onVersionError={onVersionError}
              preferences={preferences[active.id] ?? {}}
              update={(p) =>
                setPreferences((prev) => ({ ...prev, [active.id]: { ...prev[active.id], ...p } }))
              }
              rememberSource={(el) => {
                sourceTrigger.current = el
              }}
            />
          ) : (
            <Overview data={data} />
          )}
          {active && data.pulse && <PulseDetail p={data.pulse} panel={active.id} />}
          <details className="compute-footnotes">
            <summary>数据口径与覆盖</summary>
            <p className="compute-muted mt-3">
              {data.observation_count.toLocaleString()} 项原始观察 · {data.as_of}{' '}
              可见信息。各公司财季不同；缺失值保留为空，不跨口径拼接。
            </p>
            <ul className="mt-3 space-y-2">
              {data.sources.map((s) => (
                <li key={s.id}>
                  <a href={s.url} {...external} className="compute-link">
                    {s.name}
                  </a>
                  <span className="compute-muted"> · {s.history}</span>
                </li>
              ))}
            </ul>
          </details>
          <Sheet
            open={Boolean(sourceId)}
            onOpenChange={(open) => {
              if (!open) closeSheet()
            }}
          >
            <SheetPopup
              initialFocus={closeButton}
              finalFocus={() =>
                sourceTrigger.current?.isConnected
                  ? sourceTrigger.current
                  : workspace.current?.querySelector<HTMLElement>('nav [aria-current="page"]')
              }
            >
              <header>
                <div>
                  <SheetTitle>原始数据与口径</SheetTitle>
                  <SheetClose render={<Button />} ref={closeButton} className="compute-close">
                    关闭
                  </SheetClose>
                </div>
                <SheetDescription className="compute-muted">
                  按观测期倒序列出原文、披露日期与采集口径。
                </SheetDescription>
              </header>
              <div className="compute-sheet-body" role="region" aria-label="逐期原始披露" tabIndex={0}>
                {sourceId && active && (
                  <Evidence
                    key={active.id + ':' + sourceId + ':' + data.data_hash}
                    overview={data}
                    panel={active.id}
                    id={sourceId}
                    onVersionError={onVersionError}
                  />
                )}
              </div>
            </SheetPopup>
          </Sheet>
        </div>
      )}
    </div>
  )
}
