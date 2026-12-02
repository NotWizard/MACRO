import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SectionLinks } from '@/coss/choices'
import { Button } from '@/coss/ui/button'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/coss/ui/empty'
import { useRefresh } from '@/react/state'
import { Summary, type Scenario } from './circle/Summary'
import { Reserve } from './circle/Reserve'
import { TransitionEvidence } from './circle/Transition'
import { Events } from './circle/Events'
import { fmtTs } from './circle/model'
import { TABS, tabFromHash, useCircleData, sourceLabels, type Queries, type Tab } from './circle/data'

export default function CrclMonitor() {
  const location = useLocation(),
    navigate = useNavigate(),
    refresh = useRefresh()
  const tab = tabFromHash(location.hash),
    [logsOpen, setLogsOpen] = useState(false)
  const [scenario, setScenario] = useState<Scenario>({ rateDeltaBp: 0, multipleX: 15, deductOpex: true })
  const q = useCircleData(tab, logsOpen, refresh.crclRefreshedAt)
  const href = (id: Tab) => location.pathname + location.search + (TABS.find((t) => t.id === id)?.hash ?? '')
  const latest = q.fundamentals.data?.quarters?.at(-1),
    summary = q.overview.data
  const errors = (Object.keys(q) as (keyof Queries)[]).filter((k) => q[k].error)
  const pending = Object.values(q).some((p) => p.pending)
  const currentMetrics =
    tab === 'overview' ? [q.price] : tab === 'reserve' ? [q.competition] : tab === 'transition' ? [q.arc] : []
  const metricsPresent = currentMetrics.some((p) => Object.values(p.data ?? {}).some((m) => m.points?.length))
  const evidence =
    tab === 'events'
      ? q.alerts.data?.rules?.length || q.events.data?.events?.length || q.logs.data?.logs?.length
      : latest ||
        metricsPresent ||
        (tab === 'overview' && (summary?.last_run || Object.keys(summary?.snapshots ?? {}).length)) ||
        (tab === 'transition' && (q.fundamentals.data?.second_curve || q.fundamentals.data?.arc))
  // Logs must remain reachable even when no rules or milestones exist yet.
  const empty = tab !== 'events' && !pending && !errors.length && !q.fundamentals.data?.error && !evidence
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5 min-w-0">
      <header className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">CRCL (Circle) 投资论点监控</h1>
        <div role="status" className="flex flex-wrap items-center gap-3 text-xs text-text-3 tnum">
          {latest && <span>最近季报 {latest.period}</span>}
          <span>
            {refresh.running && refresh.kind === 'crcl'
              ? '采集中 ' + (refresh.progress * 100).toFixed(0) + '%'
              : '采集（UTC）' + fmtTs(summary?.last_run?.ts)}
          </span>
        </div>
      </header>
      <SectionLinks
        label="CRCL 监控分区"
        options={TABS.map((t) => ({ value: t.id, label: t.label, href: href(t.id) }))}
        value={tab}
        change={(id) => {
          const next = TABS.find((t) => t.id === id)
          if (next && next.id !== tab) void navigate(href(next.id), { preventScrollReset: true })
        }}
      />
      {q.fundamentals.data?.error && (
        <p role="alert" className="text-sm text-down">
          Circle 财报资料校验失败：{q.fundamentals.data.error}
          <Button onClick={q.fundamentals.retry}>重新读取财报</Button>
        </p>
      )}
      {errors.map((k) => (
        <div role="alert" key={k} className="flex flex-wrap items-center gap-2 text-sm text-warn">
          {sourceLabels[k]}暂不可用：{q[k].error}
          <Button onClick={q[k].retry}>重试{sourceLabels[k]}</Button>
        </div>
      ))}
      {pending && (
        <p role="status" className="text-xs text-text-3">
          正在读取本分区数据…
        </p>
      )}
      {empty ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>这个分区暂无记录</EmptyTitle>
            <EmptyDescription>可切换其他分区查看；日频指标可通过顶栏「采集 CRCL」更新。</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : tab === 'overview' ? (
        <Summary
          q={q}
          locationFor={href}
          scenario={scenario}
          update={(v) => setScenario((s) => ({ ...s, ...v }))}
        />
      ) : tab === 'reserve' ? (
        <Reserve q={q} />
      ) : tab === 'transition' ? (
        <TransitionEvidence q={q} />
      ) : (
        <Events q={q} logsOpen={logsOpen} setLogsOpen={setLogsOpen} />
      )}
    </div>
  )
}
