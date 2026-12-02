import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { connect, init, use, type ECharts } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { LineChart, BarChart, ScatterChart, RadarChart } from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
  AriaComponent,
  RadarComponent,
} from 'echarts/components'
import type { EChartsOption } from 'echarts'
import { calendarGroup, readingSeries } from '@/components/charts/chartReadings'
import { Tip } from './ui'
import { Button } from '@/coss/ui/button'
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell, TableCaption } from '@/coss/ui/table'

use([
  CanvasRenderer,
  LineChart,
  BarChart,
  ScatterChart,
  RadarChart,
  RadarComponent,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  AriaComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
])
const Card = createContext<{ title: string; open: boolean; has: (v: boolean) => void } | null>(null)
export function GraphCard({
  title,
  tip,
  loading,
  error,
  onRetry,
  height = '320px',
  actions,
  children,
}: {
  title: string
  tip?: string
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  height?: string | number
  actions?: ReactNode
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false),
    [has, setHas] = useState(false)
  const ctx = useMemo(() => ({ title, open, has: setHas }), [title, open])
  return (
    <section className="card-elevated min-w-0 bg-card border border-border rounded-xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-border-subtle">
        {title && (
          <h3 className="font-editorial text-[15px] font-semibold">
            {title}
            {tip && <Tip text={tip} label={title + '说明'} />}
          </h3>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {actions}
          {has && (
            <Button
              aria-label={title + (open ? '：切换回图表' : '：查看数据表')}
              aria-pressed={open}
              onClick={() => setOpen(!open)}
            >
              {open ? '图表' : '数据表'}
            </Button>
          )}
        </div>
      </div>
      <div className="relative" style={{ minHeight: height }}>
        <Card.Provider value={ctx}>{children}</Card.Provider>
        {loading ? (
          <div role="status" className="absolute inset-0 grid place-content-center bg-card/75 text-xs">
            加载中…
          </div>
        ) : (
          error && (
            <div role="alert" className="absolute inset-0 grid place-content-center bg-card/90 text-sm gap-2">
              {error}
              {onRetry && <Button onClick={onRetry}>重试</Button>}
            </div>
          )
        )}
      </div>
    </section>
  )
}
export function EChart({
  option,
  height = '320px',
  notMerge = false,
  group,
}: {
  option: EChartsOption
  height?: string | number
  notMerge?: boolean
  group?: string
}) {
  const card = useContext(Card),
    [local, setLocal] = useState(false),
    open = card?.open ?? local
  const [index, setIndex] = useState(0),
    [page, setPage] = useState(0)
  const sets = useMemo(() => readingSeries(option), [option]),
    series = sets[index] ?? sets[0]
  const coverage = useMemo(() => open ? series?.coverage() : null, [open, series])
  const lastPage = Math.max(0, Math.ceil((series?.length ?? 0) / 24) - 1),
    current = Math.min(page, lastPage)
  useEffect(() => {
    setPage(0)
  }, [option, index])
  const has = card?.has,
    available = sets.length > 0
  useEffect(() => {
    has?.(available)
    return () => has?.(false)
  }, [available, has])
  const box = useRef<HTMLDivElement>(null),
    chart = useRef<ECharts | null>(null)
  const syncGroup = useMemo(() => calendarGroup(group, option), [group, option.xAxis])
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const instance = init(el, undefined, { renderer: 'canvas' })
    chart.current = instance
    if (syncGroup) {
      instance.group = syncGroup
      connect(syncGroup)
    }
    const obs = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) instance.resize()
    })
    obs.observe(el)
    return () => {
      obs.disconnect()
      instance.dispose()
      chart.current = null
    }
  }, [syncGroup])
  useLayoutEffect(() => {
    chart.current?.setOption(option, { notMerge, lazyUpdate: true })
  }, [option, notMerge, syncGroup])
  const end = (series?.length ?? 0) - 24 * current
  const rows =
    open && series ? Array.from({ length: Math.min(24, end) }, (_, i) => series.row(end - i - 1)) : []
  return (
    <div className="relative min-w-0">
      {!card && available && (
        <div className="flex justify-end">
          <Button aria-pressed={open} onClick={() => setLocal(!open)}>
            {open ? '图表' : '数据表'}
          </Button>
        </div>
      )}
      <div
        ref={box}
        aria-hidden="true"
        style={{ width: '100%', height, display: open && available ? 'none' : undefined }}
      />
      {open && series && (
        <div className="text-xs overflow-auto">
          {sets.length > 1 && (
            <label>
              选择数据序列{' '}
              <select value={sets.indexOf(series)} onChange={(e) => setIndex(Number(e.target.value))}>
                {sets.map((s, i) => (
                  <option key={i} value={i}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {coverage && <p className="my-2 text-text-3">{coverage.valid
            ? `图中有效观测 ${coverage.valid} 个 · ${coverage.first} 至 ${coverage.last}`
            : '本区间没有有效观测'}。空位不作零值，不插补。</p>}
          {!!coverage?.breaks.length && <details className="mb-2 text-text-3">
            <summary className="cursor-pointer">图内有 {coverage.breaks.length} 段断点</summary>
            <p>以下列出断点前后两次有效观测，不是缺报期数；合并披露、计算所需基期不足等也会形成断点。</p>
            <ul className="mt-1 max-h-40 overflow-auto">{coverage.breaks.map(s => <li key={s}>{s}</li>)}</ul>
          </details>}
          <Table>
            <TableCaption>
              {card?.title} · {series.name} {series.unit}（最近观测在前）
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">期间 / 观测</TableHead>
                <TableHead scope="col">数值</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r, i) => (
                <TableRow key={i}>
                  <TableCell>{r.period}</TableCell>
                  <TableCell>{r.value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {lastPage > 0 && (
            <div className="flex justify-between items-center mt-2">
              <Button disabled={!current} onClick={() => setPage(current - 1)}>
                较新
              </Button>
              <span>
                {current + 1} / {lastPage + 1} 页（共 {series.length} 期）
              </span>
              <Button disabled={current === lastPage} onClick={() => setPage(current + 1)}>
                较早
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
