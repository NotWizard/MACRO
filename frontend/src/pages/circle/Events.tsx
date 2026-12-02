import { useState } from 'react'
import { Choices } from '@/coss/choices'
import { Button } from '@/coss/ui/button'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell, TableCaption } from '@/coss/ui/table'
import type { Queries } from './data'
import { CATEGORY_CLS, EVENT_STATUS_CLS, LEVEL_STYLE, STATUS_LABEL, fmtTs } from './model'

const categories = [
  { value: 'all', label: '全部' },
  { value: 'regulatory', label: '监管' },
  { value: 'commercial', label: '商用与合作' },
  { value: 'macro', label: '财报与宏观' },
]
const matches: Record<string, string[]> = {
  regulatory: ['监管', '检查点'],
  commercial: ['里程碑', '合作'],
  macro: ['宏观', '财报'],
}
export function Events({
  q,
  logsOpen,
  setLogsOpen,
}: {
  q: Queries
  logsOpen: boolean
  setLogsOpen: (v: boolean) => void
}) {
  const [eventFilter, setEventFilter] = useState('all'),
    [eventsExpanded, setEventsExpanded] = useState(false)
  const events = q.events.data?.events ?? [],
    rules = q.alerts.data?.rules ?? [],
    logs = q.logs.data?.logs ?? []
  const triggeredRules = rules.filter((r) => r.status === 'triggered')
  const filteredEvents = events
    .slice()
    .reverse()
    .filter((ev) => !matches[eventFilter] || matches[eventFilter].includes(ev.category))
  const visibleEvents = eventsExpanded ? filteredEvents : filteredEvents.slice(0, 12),
    eventsUpdatedAt = q.events.data?.updated_at
  return (
    <div className="space-y-5">
      <section className="card-elevated rounded-xl border border-border bg-card p-5">
        <h2 className="font-editorial text-base font-semibold text-text pb-3 mb-3 border-b border-border-subtle">
          告警规则状态 ·{' '}
          {q.alerts.pending
            ? '读取中'
            : q.alerts.error || !rules.length
              ? '暂无已核实状态'
              : triggeredRules.length + ' 条触发'}
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3">
          {rules.map((r) => (
            <div
              key={r.rule}
              className={
                'px-3.5 py-3 rounded-xl border bg-surface/70 flex flex-col gap-1.5' +
                ' ' +
                (LEVEL_STYLE[r.level]?.ring ?? 'border-border')
              }
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={
                    'px-1.5 py-0.5 rounded text-[10px] font-medium' +
                    ' ' +
                    (LEVEL_STYLE[r.level]?.badge ?? 'bg-card text-text-3')
                  }
                >
                  {LEVEL_STYLE[r.level]?.label ?? r.level}
                </span>
                <span
                  className={
                    'px-2 py-0.5 rounded-full text-[10px] font-medium' +
                    ' ' +
                    (r.status === 'triggered' ? LEVEL_STYLE[r.level]?.badge : STATUS_LABEL[r.status]?.cls)
                  }
                >
                  {STATUS_LABEL[r.status]?.text ?? r.status}
                </span>
              </div>
              <div className="text-xs font-medium text-text leading-snug">{r.description}</div>
              <div className="text-[11px] text-text-3 leading-snug">{r.message || '—'}</div>
              <div className="text-[10px] text-text-4 mt-auto pt-1 tnum">{fmtTs(r.ts)}</div>
            </div>
          ))}
        </div>
      </section>
      <section className="card-elevated rounded-xl border border-border bg-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border-subtle">
          <div>
            <h2 className="font-editorial text-base font-semibold text-text">监管、商用与财报里程碑</h2>
            <p className="text-[11px] text-text-3">更新于 {eventsUpdatedAt ?? '—'}</p>
          </div>
          <Choices
            label="事件分类过滤"
            options={categories}
            value={eventFilter}
            change={(key) => {
              setEventFilter(key)
              setEventsExpanded(false)
            }}
          />
        </div>
        {!q.events.pending && !q.events.error && !filteredEvents.length && (
          <p className="text-sm text-text-3">当前分类暂无已记录的里程碑。</p>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {visibleEvents.map((ev) => (
            <div
              key={`${ev.date}:${ev.title}`}
              className="flex gap-3 px-3.5 py-3 rounded-xl border border-border bg-surface/60"
            >
              <div className="shrink-0 w-[82px]">
                <time className="block text-xs font-semibold text-text tnum" dateTime={ev.date}>
                  {ev.date}
                </time>
                <span
                  className={
                    'inline-block mt-1 px-1.5 py-0.5 rounded text-[10px]' +
                    ' ' +
                    (CATEGORY_CLS[ev.category] ?? 'bg-card text-text-3 border border-border')
                  }
                >
                  {ev.category}
                </span>
              </div>
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-text">
                  {ev.title}{' '}
                  <span className={'ml-1.5 text-xs' + ' ' + (EVENT_STATUS_CLS[ev.status] ?? 'text-text-3')}>
                    {ev.status}
                  </span>
                </div>
                <div className="text-xs text-text-3 mt-1 leading-relaxed">{ev.detail}</div>
                {ev.source.startsWith('https://') ? (
                  <a
                    href={ev.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-block mt-1 text-xs text-accent underline"
                    aria-label={ev.title + '：事件来源'}
                  >
                    事件来源 ↗
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </div>
        {filteredEvents.length > 12 ? (
          <Button
            type="button"
            className="text-xs text-accent hover:underline"
            onClick={() => setEventsExpanded((v) => !v)}
          >
            {eventsExpanded ? '收起早期事件' : `查看全部 ${filteredEvents.length} 条事件`}
          </Button>
        ) : null}
      </section>
      <section className="card-elevated bg-card border border-border rounded-xl p-5">
        <Button
          className="w-full flex items-center justify-between gap-2 text-left"
          onClick={() => setLogsOpen(!logsOpen)}
          aria-expanded={logsOpen}
          aria-controls="crcl-log-list"
        >
          <span className="text-sm font-semibold text-text">
            采集与告警日志{' '}
            <span className="text-text-3 text-xs font-normal ml-2">
              {q.logs.pending
                ? '读取中…'
                : q.logs.data
                  ? logs.length + ' 条' + (logs.length ? ' · 最近 ' + fmtTs(logs[0].ts) : '')
                  : '按需读取'}
            </span>
          </span>
          <span className="text-text-3 text-xs shrink-0">{logsOpen ? '收起 ▲' : '展开 ▼'}</span>
        </Button>
        {logsOpen ? (
          <div id="crcl-log-list" className="mt-3 overflow-x-auto">
            {q.logs.data && !logs.length && <p className="text-text-3 py-3 text-xs">尚无采集日志。</p>}
            <Table className="w-full text-xs tnum">
              <TableCaption className="sr-only">Circle 最近采集与告警日志</TableCaption>
              <TableHeader>
                <TableRow className="text-left text-text-3 border-b border-border">
                  <TableHead scope="col" className="py-1.5 pr-3 font-medium">
                    时间 (UTC)
                  </TableHead>
                  <TableHead scope="col" className="py-1.5 pr-3 font-medium">
                    来源
                  </TableHead>
                  <TableHead scope="col" className="py-1.5 pr-3 font-medium">
                    状态
                  </TableHead>
                  <TableHead scope="col" className="py-1.5 pr-3 font-medium">
                    信息
                  </TableHead>
                  <TableHead scope="col" className="py-1.5 font-medium text-right">
                    耗时
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((l, i) => (
                  <TableRow
                    key={i}
                    className="border-b border-border-subtle last:border-0 hover:bg-hover-wash transition-colors"
                  >
                    <TableCell className="py-2 pr-3 text-text-3 whitespace-nowrap">{fmtTs(l.ts)}</TableCell>
                    <TableCell className="py-2 pr-3 text-text-2 font-mono text-[11px]">{l.source}</TableCell>
                    <TableCell className="py-2 pr-3">
                      <span
                        className={
                          'px-1.5 py-0.5 rounded text-[10px] font-medium' +
                          ' ' +
                          (l.status === 'ok'
                            ? 'bg-up-soft text-up'
                            : l.status === 'error'
                              ? 'bg-down-soft text-down'
                              : 'bg-warn-soft text-warn')
                        }
                      >
                        {l.status}
                      </span>
                    </TableCell>
                    <TableCell className="py-2 pr-3 text-text-2 max-w-[420px] truncate" title={l.message}>
                      {l.message}
                    </TableCell>
                    <TableCell className="py-2 text-right text-text-3">
                      {l.duration_ms >= 0 ? l.duration_ms + 'ms' : ''}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </section>
    </div>
  )
}
