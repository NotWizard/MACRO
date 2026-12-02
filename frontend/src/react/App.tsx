import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from 'react-router-dom'
import {
  LayoutDashboard,
  Clock3,
  TrendingUp,
  Package,
  Scale,
  Building2,
  Users,
  Globe,
  Cpu,
  CircleDollarSign,
  Settings2,
  Sun,
  Moon,
} from 'lucide-react'
import { TooltipProvider } from '@/coss/ui/tooltip'
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger, PopoverClose } from '@/coss/ui/popover'
import { Choices } from '@/coss/choices'
import { Button } from '@/coss/ui/button'
import { HistoryRangeControl } from './ui'
import { useRefresh, useTheme } from './state'
import { refresh } from '@/stores/refresh'
import { toggleTheme } from '@/stores/theme'

const pages = [
  {
    path: '/overview',
    title: '综合概览',
    icon: LayoutDashboard,
    view: lazy(() => import('@/pages/Overview')),
  },
  {
    path: '/merrill-clock',
    title: '美林时钟',
    icon: Clock3,
    view: lazy(() => import('@/pages/MerrillClock')),
  },
  {
    path: '/credit-cycle',
    title: '信用周期',
    icon: TrendingUp,
    view: lazy(() => import('@/pages/CreditCycle')),
  },
  {
    path: '/inventory-cycle',
    title: '库存周期',
    icon: Package,
    view: lazy(() => import('@/pages/InventoryCycle')),
  },
  { path: '/debt-cycle', title: '债务周期', icon: Scale, view: lazy(() => import('@/pages/DebtCycle')) },
  {
    path: '/real-estate',
    title: '房地产市场',
    icon: Building2,
    view: lazy(() => import('@/pages/RealEstate')),
  },
  {
    path: '/demographics',
    title: '人口与城镇化',
    icon: Users,
    view: lazy(() => import('@/pages/Demographics')),
  },
  {
    path: '/fiscal-external',
    title: '财政与外需',
    icon: Globe,
    view: lazy(() => import('@/pages/FiscalExternal')),
  },
  { path: '/ai-compute', title: 'AI 算力全景', icon: Cpu, view: lazy(() => import('@/pages/AiCompute')) },
  {
    path: '/crcl-monitor',
    title: 'CRCL 监控',
    icon: CircleDollarSign,
    view: lazy(() => import('@/pages/CrclMonitor')),
  },
  { path: '/ai-settings', title: 'AI 设置', icon: Settings2, view: lazy(() => import('@/pages/AISettings')) },
]
const Report = lazy(() => import('@/pages/MacroReport'))
function Sidebar() {
  return (
    <aside className="hidden md:flex w-[216px] h-screen bg-surface border-r border-border fixed inset-y-0 left-0 overflow-auto z-[100] flex-col">
      <div className="px-5 pt-6 pb-4 border-b border-border-subtle">
        <div className="font-editorial text-xl font-bold tracking-[0.14em]">MACRO</div>
        <div className="text-[11px] text-text-3 mt-1">宏观与产业研究终端</div>
      </div>
      <nav aria-label="主导航" className="flex-1 px-3 py-4 space-y-5">
        {[pages.slice(0, 8), pages.slice(8)].map((group, i) => (
          <div key={i}>
            <div className="px-2.5 mb-2 text-[11px] font-semibold text-text-4">
              {i ? '追踪与配置' : '宏观分析'}
            </div>
            {group.map((p) => (
              <NavLink
                key={p.path}
                to={p.path}
                className={({ isActive }) =>
                  'flex items-center gap-2.5 px-2.5 py-2 mb-0.5 rounded-lg text-[13px] font-medium ' +
                  (isActive ? 'bg-accent-soft text-accent' : 'text-text-2 hover:bg-hover-wash')
                }
              >
                <p.icon size={16} strokeWidth={1.65} aria-hidden />
                {p.title}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="px-5 py-4 border-t border-border-subtle text-[11px] text-text-4">
        数据来源 · AKShare / NBS / PBoC
      </div>
    </aside>
  )
}
function Health() {
  const { health, running } = useRefresh(),
    status = health?.updated_at ? health.status : 'unknown'
  const color = { green: 'bg-up', yellow: 'bg-warn', red: 'bg-down', unknown: 'bg-text-3' }[status],
    label = { green: '正常', yellow: '注意', red: '异常', unknown: '未知' }[status]
  return (
    <Popover>
      <PopoverTrigger className="coss-action gap-1.5" aria-label={'数据源健康：' + label}>
        <span className={'h-2 w-2 rounded-full ' + color} />
        <span className="hidden lg:inline">数据源</span>
      </PopoverTrigger>
      <PopoverPopup className="macro-health" align="start">
        <PopoverTitle>数据源健康详情</PopoverTitle>
        <p className="text-xs text-text-3 mb-2">
          {health?.updated_at ?? '暂无运行记录'} · 最近观测与采集结果
        </p>
        {(health?.sources ?? []).map((s) => (
          <details key={s.table} className="border-t border-border py-1 text-xs">
            <summary>
              {s.table} · {s.channel} ·{' '}
              {s.error ? '失败' : s.warning ? '有提醒' : s.attempted ? '已采集' : '本轮未采集'}
            </summary>
            <p>
              上次成功：{s.last_success ?? '无'}
              {s.error && ' · ' + s.error}
              {s.warning && ' · ' + s.warning}
            </p>
            {Object.entries(s.changes ?? {}).map(([name, v]) => (
              <p key={name}>
                {name} · {v.latest ?? '无观测'} ·{' '}
                {[v.advanced && '新观测', v.revised && '历史修订'].filter(Boolean).join('、') || '无变化'}
              </p>
            ))}
          </details>
        ))}
        {!health?.sources?.length && <p className="text-xs">暂无数据源信息</p>}
        <div className="mt-3 flex justify-end">
          <PopoverClose
            render={<Button disabled={running} />}
            onClick={() => {
              void refresh.stream(true)
            }}
          >
            全量刷新
          </PopoverClose>
        </div>
      </PopoverPopup>
    </Popover>
  )
}
function Toolbar() {
  const path = useLocation().pathname,
    go = useNavigate(),
    r = useRefresh(),
    mode = useTheme(),
    [full, setFull] = useState(false)
  const compute = path === '/ai-compute',
    settings = path === '/ai-settings',
    circle = path === '/crcl-monitor',
    report = path === '/overview/report'
  const kind = compute || settings ? null : circle ? 'crcl' : 'macro',
    result = circle ? r.lastCrclResult : r.lastResult
  const context = compute
    ? 'AI 算力全景 · 只读研究看板'
    : settings
      ? 'AI 模型与模板配置'
      : circle
        ? 'Circle (CRCL) 双曲线监控'
        : report
          ? '中国宏观分析报告'
          : ''
  return (
    <header className="sticky top-0 z-[110] flex flex-wrap items-center gap-2 px-4 py-2 bg-surface/95 border-b border-border sm:px-6">
      <select
        aria-label="切换功能板块"
        className="md:hidden min-h-9 max-w-[9rem]"
        value={report ? '/overview' : path}
        onChange={(e) => go(e.target.value)}
      >
        {pages.map((p) => (
          <option key={p.path} value={p.path}>
            {p.title}
          </option>
        ))}
      </select>
      {kind === 'macro' && !report && path !== '/overview' ? (
        <HistoryRangeControl />
      ) : (
        context && <span className="hidden md:inline text-xs text-text-3">{context}</span>
      )}
      {kind === 'macro' && (
        <>
          <Health />
          <div className="hidden sm:block">
            <Choices
              label="刷新模式"
              options={[
                { value: 'increment', label: '增量' },
                { value: 'full', label: '全量' },
              ]}
              value={full ? 'full' : 'increment'}
              change={(v) => setFull(v === 'full')}
            />
          </div>
        </>
      )}
      {kind && (
        <Button
          variant="default"
          disabled={r.running}
          onClick={() => {
            void refresh.stream(kind === 'macro' && full, kind)
          }}
        >
          {r.running
            ? r.kind === kind
              ? '采集中…'
              : '其他采集中…'
            : circle
              ? '采集 CRCL'
              : full
                ? '全量刷新'
                : '刷新数据'}
        </Button>
      )}
      {r.running && (
        <>
          <Button onClick={refresh.cancel}>取消订阅</Button>
          <progress max={1} value={r.progress} aria-label="采集进度" className="max-w-20" />
        </>
      )}
      {!r.running && kind && result && (
        <span role="status" title={result.msg} className="min-w-0 flex-1 text-xs text-text-3 truncate">
          {result.msg}
          {result.ts ? ' · ' + result.ts.replace('T', ' ') : ''}
        </span>
      )}
      <Button
        className="ml-auto"
        size="icon"
        onClick={toggleTheme}
        aria-label={mode === 'dark' ? '切换为亮色主题' : '切换为暗色主题'}
      >
        {mode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
      </Button>
    </header>
  )
}
class RouteBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(err: Error) {
    if (/dynamically imported module|Importing a module script failed/i.test(err.message)) {
      const k = 'chunk-reload-at'
      try {
        if (Date.now() - Number(sessionStorage.getItem(k) ?? 0) > 30000) {
          sessionStorage.setItem(k, String(Date.now()))
          location.reload()
        }
      } catch {
        /* reload remains available manually */
      }
    }
  }
  render() {
    return this.state.failed ? (
      <section role="alert" className="p-6">
        页面加载失败。 <Button onClick={() => location.reload()}>重新加载</Button>{' '}
        <Link to="/overview">返回综合概览</Link>
      </section>
    ) : (
      this.props.children
    )
  }
}
function Shell() {
  const location = useLocation(),
    nav = useNavigationType(),
    main = useRef<HTMLElement>(null),
    content = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, number>()),
    previous = useRef(''),
    prevPath = useRef('')
  const statusStarted = useRef(false)
  useEffect(() => {
    if (
      !statusStarted.current &&
      pages.slice(0, 8).some((p) => location.pathname === p.path || location.pathname === '/overview/report')
    ) {
      statusStarted.current = true
      void refresh.loadStatus()
    }
  }, [location.pathname])
  useEffect(() => {
    const el = main.current!,
      body = content.current!,
      key = location.key,
      path = location.pathname
    document.title =
      (pages.find((p) => p.path === path)?.title ??
        (path === '/overview/report' ? '宏观分析报告' : '综合概览')) + ' · 宏观经济分析平台'
    const changedPath = prevPath.current !== path,
      initial = !previous.current
    previous.current = key
    prevPath.current = path
    const wanted = nav === 'POP' ? positions.current.get(key) : undefined
    let observer: ResizeObserver | undefined,
      timer: ReturnType<typeof setTimeout> | undefined,
      frame = 0
    const stop = () => {
      observer?.disconnect()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
    if (wanted !== undefined && changedPath) {
      const restore = () => {
        el.scrollTop = wanted
        if (Math.abs(el.scrollTop - wanted) < 2) stop()
      }
      observer = new ResizeObserver(restore)
      observer.observe(body)
      timer = setTimeout(stop, 3500)
      restore()
    } else if (changedPath && !location.hash) {
      el.scrollTop = 0
      if (!initial && !document.activeElement?.closest('[data-restore-focus]')) {
        const focus = () => {
          if (document.activeElement?.closest('[data-restore-focus]')) {
            stop()
            return
          }
          const h = body.querySelector('h1')
          if (h) {
            if (
              document.activeElement === document.body ||
              el.contains(document.activeElement) ||
              document.activeElement?.closest('aside')
            ) {
              h.tabIndex = -1
              h.focus({ preventScroll: true })
            }
            stop()
          }
        }
        observer = new ResizeObserver(focus)
        observer.observe(body)
        frame = requestAnimationFrame(focus)
        timer = setTimeout(stop, 3000)
      }
    }
    for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown'])
      el.addEventListener(ev, stop, { once: true })
    const remember = () => positions.current.set(key, el.scrollTop)
    el.addEventListener('scroll', remember, { passive: true })
    return () => {
      stop()
      el.removeEventListener('scroll', remember)
      for (const ev of ['wheel', 'touchstart', 'pointerdown', 'keydown']) el.removeEventListener(ev, stop)
    }
  }, [location.key, location.pathname, location.hash, nav])
  return (
    <>
      <a className="sr-only focus:not-sr-only focus:fixed focus:z-[220] focus:bg-card p-2" href="#main">
        跳到主内容
      </a>
      <Sidebar />
      <main
        ref={main}
        id="main"
        tabIndex={-1}
        className="md:ml-[216px] h-screen overflow-y-auto overflow-x-hidden"
      >
        <Toolbar />
        <div ref={content} id="route-content">
          <RouteBoundary key={location.pathname}>
            <Suspense
              fallback={
                <p role="status" className="p-6 text-sm text-text-3">
                  正在打开页面…
                </p>
              }
            >
              <Routes>
                {pages.map((p) => (
                  <Route key={p.path} path={p.path} element={<p.view />} />
                ))}
                <Route path="/overview/report" element={<Report />} />
                <Route path="*" element={<Navigate replace to="/overview" />} />
              </Routes>
            </Suspense>
          </RouteBoundary>
        </div>
      </main>
    </>
  )
}
export default function App() {
  return (
    <BrowserRouter>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </BrowserRouter>
  )
}
