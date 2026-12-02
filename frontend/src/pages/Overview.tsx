import { api } from '@/api/client'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { MacroScoreAxis, MacroScoreComponent, SignalHistoryRow, SignalSummary } from '@/api/types'
import { fmt, signed } from './macroEvidence'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { HistoryRangeControl, MetricTile, Tip, type TileDelta } from '@/react/ui'
import { OverviewState } from './macro/OverviewState'
import { CommentaryCard } from './macro/Commentary'
import { Button } from '@/coss/ui/button'
import { Link } from 'react-router-dom'
import './macro/overview.css'

import { useState, Fragment } from 'react'

type Rec = Record<string, string | number | null>

const KPI_COLS = 'date,m2_yoy,cpi_yoy,pmi_official,pmi_caixin,m2_m1_spread,m0_yoy'

const FRAMEWORKS = ['merrill', 'credit', 'inventory', 'debt'] as const

type Fw = (typeof FRAMEWORKS)[number]

const FW: Record<Fw, string> = { merrill: '美林', credit: '信用', inventory: '库存', debt: '债务' }

const FW_ROUTES: Record<Fw, string> = {
  merrill: '/merrill-clock',
  credit: '/credit-cycle',
  inventory: '/inventory-cycle',
  debt: '/debt-cycle',
}

const COMP_ROUTES: Record<string, string> = {
  growth: '/merrill-clock',
  housing: '/real-estate',
  credit: '/credit-cycle',
  fiscal: '/fiscal-external',
  external: '/fiscal-external',
  price: '/merrill-clock',
}

const COMPONENT_TIPS: Record<string, string> = {
  growth:
    '融合官方制造/非制造 PMI（锚定 Sigmoid）、工业增加值/社零/调查失业率（60月因果滚动稳健Z）及 GDP 相对趋势。',
  housing: '新房与二手房环比 12 月均值（平滑 Sigmoid）及 10 城样本上涨城市占比，衡量房价动能与广度。',
  credit: 'M2 信贷脉冲、M2−M1 剪刀差（中性归正至 +2pp）、12 个月社融与新增贷款同比及实际利率（反向稳健Z）。',
  fiscal: '最近共同月份的财政支出累计同比减收入累计同比（平滑 Sigmoid）。',
  external: '近三月出口同比均值与美国 ISM 制造业 PMI，采用平滑 Sigmoid 避免极端值硬截断。',
  price: 'CPI 同比与 PPI 同比的方向性温度映射，区分通缩偏冷与温和/过热通胀。',
}

const historyTip = '默认按观测月与模型版本去重展示最近快照；不同版本的历史评分不跨版比较。'

const tiles = [
  {
    label: 'M2 同比',
    col: 'm2_yoy',
    suffix: '%',
    to: '/credit-cycle',
    tip: '广义货币供应量 M2 同比增速（money_supply.m2_yoy）。',
  },
  {
    label: 'CPI 同比',
    col: 'cpi_yoy',
    suffix: '%',
    to: '/merrill-clock',
    tip: '居民消费价格指数同比，2% 为美林模型通胀分界。',
  },
  {
    label: 'PMI 官方',
    col: 'pmi_official',
    to: '/inventory-cycle',
    tip: '国家统计局制造业采购经理指数，50 为荣枯线。',
  },
  {
    label: 'RatingDog PMI',
    col: 'pmi_caixin',
    to: '/inventory-cycle',
    tip: 'RatingDog / S&P Global 制造业 PMI（原财新），50 为荣枯线。',
  },
  {
    label: 'M2-M1 剪刀差',
    col: 'm2_m1_spread',
    suffix: 'pp',
    to: '/credit-cycle',
    tip: 'M2 同比减 M1 同比，衡量企业活期存款与资金活化程度。',
  },
  { label: 'M0 同比', col: 'm0_yoy', suffix: '%', to: '/credit-cycle', tip: '流通中现金 M0 同比增速。' },
]

const signalTip = `macro-expansion-v3（50=中性）：按「国内实体活动 65%（实体 53% + 地产 12%）/ 政策与信用动能 20%（信用 14% + 财政 6%）/ 外需与价格环境 15%（外需 10% + 价格 5%）」加权。\n\n采用平滑 Sigmoid 与 60 个月因果滚动稳健 Z-score，避免极端值截断主导总分。`

export default function Overview() {
  useTheme() // phase chip colours follow the current palette without refetching data.
  const filters = useFilters()

  const refresh = useRefresh()

  // The current score and snapshot history have no historical-range parameter.
  // Keep them mounted while only the KPI query follows the local filter.
  const k = useLoad(
    async (signal) =>
      (
        await api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, KPI_COLS, undefined, {
          signal,
        })
      ).records
        .slice()
        .reverse(),
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )
  const s = useLoad((signal) => api.getSignals({ signal }), [refresh.lastRefreshedAt], { keepData: true })
  const h = useLoad(
    async (signal) => (await api.getSignalHistory(undefined, { signal })).items,
    [refresh.lastRefreshedAt],
    { keepData: true },
  )
  const kpiDm: Rec[] = k.data ?? []
  const signals: SignalSummary | null = s.data
  const history: SignalHistoryRow[] = h.data ?? []
  const hasData = k.data != null || signals != null || h.data != null
  const loading = k.loading || s.loading || h.loading
  const unavailable = [k.error && '关键指标', s.error && '当前评分', h.error && '历史快照'].filter(Boolean)
  const error = !hasData && !loading ? s.error || k.error || h.error : null
  const isEmpty = !loading && !unavailable.length && !kpiDm.length && !signals && !history.length
  const retry = () => {
    if (k.error) void k.retry()
    if (s.error) void s.retry()
    if (h.error) void h.retry()
  }

  const [onlyFlips, setOnlyFlips] = useState(false)

  const [showRuns, setShowRuns] = useState(false)

  const [showAllHistory, setShowAllHistory] = useState(false)

  const [activeAxis, setActiveAxis] = useState<string | null>(null)

  const [showAllParts, setShowAllParts] = useState(false)

  const dataAsOf = (() => {
    let best: string | null = null
    for (const t of tiles) {
      for (const r of kpiDm) {
        if (typeof r[t.col] === 'number' && typeof r.date === 'string') {
          if (!best || r.date > best) best = r.date
          break
        }
      }
    }
    return best ? best.slice(0, 7) : null
  })()

  function latestWithDelta(
    col: string,
    suffix: string,
  ): { value: number | null; period: string | null; delta: TileDelta | null } {
    let latest: { value: number; period: string } | null = null
    let prev: { value: number; period: string } | null = null
    for (const r of kpiDm) {
      const v = r[col]
      if (typeof v !== 'number' || typeof r.date !== 'string') continue
      const observation = { value: v, period: r.date.slice(0, 7) }
      if (latest === null) latest = observation
      else {
        prev = observation
        break
      }
    }
    if (latest === null || prev === null)
      return { value: latest?.value ?? null, period: latest?.period ?? null, delta: null }
    const d = latest.value - prev.value
    const label = `较 ${prev.period}`
    if (Math.abs(d) < 1e-9) return { ...latest, delta: { text: `${label} 持平`, dir: 'flat' } }
    const differenceUnit = suffix === '%' || suffix === 'pp' ? 'pp' : ' 点'
    return {
      ...latest,
      delta: { text: `${label} ${d > 0 ? '+' : ''}${d.toFixed(1)}${differenceUnit}`, dir: d > 0 ? 'up' : 'down' },
    }
  }

  const macro = signals?.macro_score ?? null

  const macroScore = macro?.score ?? null

  const scoreTone = (() => {
    const s = macroScore
    if (s == null) return 'text-text'
    return s >= 55 ? 'text-up' : s <= 45 ? 'text-down' : 'text-text'
  })()

  const scorePos = macroScore ?? 50

  const macroComponents = Object.values(macro?.components ?? {}).sort((a, b) => b.weight - a.weight)

  const macroAxes: MacroScoreAxis[] = (() => {
    const axes = Object.values(macro?.axes ?? {})
    if (axes.length) return axes
    return []
  })()

  function componentTip(c: MacroScoreComponent) {
    const parts = c.parts.map((p) => `${p.label} ${Math.round(p.weight * 100)}%`).join('；')
    return `${COMPONENT_TIPS[c.key] ?? c.label}\n\n总权重 ${Math.round(c.weight * 100)}%；子项：${parts}。50 为中性，贡献 =（维度分 − 50）× 有效权重。`
  }

  function componentComparison(c: MacroScoreComponent) {
    const previous = macro?.comparison
    if (!previous) return ''
    const row = previous.components[c.key]
    if (!row) return `与 ${previous.period} 无可比记录`
    return `较 ${previous.period}：${fmt(row.previous_score)} → ${fmt(c.score!)}（${signed(row.score_change)}）；贡献 ${signed(row.contribution_change)}`
  }

  const evidence = (() => {
    if (macroScore == null) return '尚无可用于判断的维度'
    const ranked = macroComponents
      .filter((c) => c.contribution != null)
      .sort((a, b) => b.contribution! - a.contribution!)
    const support = ranked.find((c) => c.score! > 52)
    const drags = ranked
      .filter((c) => c.score! < 48)
      .reverse()
      .slice(0, 2)
    const clauses = [
      support ? `${support.label}支撑` : '',
      drags.length ? `${drags.map((c) => c.label).join('、')}偏弱` : '',
    ]
    return clauses.filter(Boolean).join('，') || '各维度均在中性附近'
  })()

  const componentTone = (score: number | null) =>
    score == null ? 'text-text-4' : score >= 55 ? 'text-up' : score <= 45 ? 'text-down' : 'text-text-2'

  const expandedComponents = (() => {
    if (showAllParts) return macroComponents
    if (!activeAxis) return []
    const ax = macro?.axes?.[activeAxis]
    if (!ax) return []
    return ax.component_keys.map((k) => macro?.components[k]).filter((x): x is MacroScoreComponent => !!x)
  })()

  const fwChips = (() => {
    const s = signals
    if (!s) return []
    return FRAMEWORKS.map((k) => {
      const f = s[k] as { phase?: string } | undefined
      const ph = f?.phase ?? ''
      return { key: k, label: FW[k], to: FW_ROUTES[k], phaseZh: phaseLabel(ph), color: phaseColor(ph) }
    })
  })()

  const monthlyHistory = (() => {
    const groups = new Map<string, SignalHistoryRow>()
    for (const row of history) {
      const key = `${row.data_as_of?.slice(0, 7) ?? row.ts}:${row.score_version}`
      const group = groups.get(key)
      if (!group || row.ts > group.ts) groups.set(key, row)
    }
    return [...groups.values()].sort((a, b) => (b.data_as_of ?? '').localeCompare(a.data_as_of ?? ''))
  })()

  const allHistoryRows = (() => {
    if (showRuns) return history.filter((r) => !onlyFlips || r.flips.length)
    const groups = monthlyHistory
    const rows = groups.map((row, i) => {
      const previous = groups
        .slice(i + 1)
        .find(
          (r) =>
            r.score_version === row.score_version &&
            r.data_as_of &&
            row.data_as_of &&
            row.data_as_of < row.data_as_of,
        )
      return {
        ...row,
        flips: !previous
          ? []
          : FRAMEWORKS.filter((k) => row[k] != null && previous[k] != null && row[k] !== previous[k]).map((k) => ({
              framework: k,
              prev: previous[k],
              curr: row[k],
            })),
      }
    })
    return rows.filter((r) => !onlyFlips || r.flips.length)
  })()

  const historyRows = showAllHistory ? allHistoryRows : allHistoryRows.slice(0, 10)

  const isFlipped = (r: SignalHistoryRow, f: Fw) => r.flips.some((fl) => fl.framework === f)

  const historyScore = (r: SignalHistoryRow) => (r.macro_score != null ? r.macro_score.toFixed(1) : '—')

  const rowAria = (r: SignalHistoryRow) =>
    `${r.data_as_of ?? '观测月未知'} 扩张度 ${historyScore(r)}；记录于 ${r.ts}`

  const kpiComputed = new Map(tiles.map((t) => [t.col, latestWithDelta(t.col, t.suffix ?? '')]))

  const lagNum = (k: string): number | null => {
    const v = (signals?.cross_lags as Record<string, unknown> | undefined)?.[k]
    return typeof v === 'number' ? v : null
  }

  const fmtLag = (k: string) => lagNum(k) ?? '—'

  const fmtCorr = (k: string) => (lagNum(k) !== null ? lagNum(k)!.toFixed(2) : '—')
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">综合概览</h1>
        {macro?.as_of || dataAsOf ? (
          <div className="text-xs text-text-3 tnum"> 基准月 {macro?.as_of?.slice(0, 7) ?? dataAsOf}</div>
        ) : null}
      </header>
      <OverviewState
        loading={loading}
        error={error}
        hasData={hasData}
        empty={isEmpty}
        emptyTitle="数据库暂无宏观数据"
        emptyHint="后端已连接，但尚无宏观记录。点击顶部「刷新数据」执行一次采集。"
        minHeight="320px"
        onRetry={retry}
      >
        <div className="space-y-5">
          {unavailable.length ? (
            <p role="status" className="text-sm text-warn">
              {unavailable.join('、')}暂时未读到；如有上次成功结果则保留，其余数据正常展示。{' '}
              <Button variant="link" size="xs" className="underline" onClick={retry}>
                重试
              </Button>
            </p>
          ) : null}
          <section className="card-elevated relative overflow-hidden bg-card border border-border rounded-xl px-6 py-5 space-y-5">
            <div className="flex flex-wrap items-center gap-x-10 gap-y-4">
              <div className="min-w-[260px]">
                <h2 className="font-editorial text-xl sm:text-[22px] font-bold text-text">
                  宏观状态：{macro?.label ?? '数据不足'}
                </h2>
                {macroScore != null ? (
                  <p className="mt-1 text-sm text-text-2">
                    {evidence} · {macro?.structure}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xs text-text-3">
                      扩张总分
                      <Tip text={signalTip} />
                    </span>
                    <strong className={['text-3xl tnum font-extrabold', scoreTone].join(' ')}>
                      {macroScore == null ? '—' : macroScore.toFixed(1)}
                    </strong>
                    <span className="text-xs text-text-3">/100</span>
                  </div>
                  {macro?.comparison ? (
                    <span className="text-xs text-text-2 tnum">
                      {' '}
                      较 {macro.comparison.period}（{macro.comparison.score.toFixed(1)}）{' '}
                      <b
                        className={
                          macro.comparison.change > 0
                            ? 'text-up'
                            : macro.comparison.change < 0
                              ? 'text-down'
                              : 'text-text-3'
                        }
                      >
                        {macro.comparison.change === 0
                          ? '持平'
                          : (macro.comparison.change > 0 ? '+' : '') + macro.comparison.change.toFixed(1)}
                      </b>
                    </span>
                  ) : null}
                </div>
                {macro ? (
                  <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                    <span>
                      数据完备{' '}
                      <b className="text-text-2 tnum">
                        {(macro.data_reliability ?? macro.confidence).toFixed(1)}%
                      </b>
                      <Tip
                        text={`仅衡量底层指标覆盖（${macro.coverage}%）与期次新鲜度（${macro.freshness}%），不受经济结构分化影响。`}
                        label="数据完备度说明"
                      />
                    </span>
                    <span>
                      结构分化{' '}
                      <b className="text-text-2 tnum">{(macro.divergence ?? 100 - macro.agreement).toFixed(1)}%</b>
                      <Tip
                        text="跨维度加权离散度折算，越高说明实体、政策与外需之间的冷暖劈叉越明显。"
                        label="结构分化度说明"
                      />
                    </span>
                    <span>
                      价格象限 <b className="text-text-2">{macro.price_regime ?? '未知'}</b>
                    </span>
                    {macro.pressure != null ? (
                      <span>
                        综合压力 <b className="text-text-2 tnum">{macro.pressure.toFixed(1)}</b>
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {macroScore != null ? (
                <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[240px] max-w-md" aria-hidden="true">
                  <div className="signal-track relative h-2 rounded-full">
                    <span className="signal-tick absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-3" />
                    <span
                      className={[
                        'signal-marker absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-bg transition-all duration-300',
                        (macroScore ?? 50) >= 55
                          ? 'bg-up text-up'
                          : (macroScore ?? 50) <= 45
                            ? 'bg-down text-down'
                            : 'bg-text-2 text-text-2',
                      ].join(' ')}
                      style={{ left: scorePos + '%' }}
                    />
                  </div>
                  <div className="flex justify-between mt-1.5 text-[10px] tnum text-text-4">
                    <span>0 收缩</span>
                    <span>50 中性</span>
                    <span>100 扩张</span>
                  </div>
                </div>
              ) : null}
            </div>
            {macroAxes.length ? (
              <div className="grid grid-cols-1 md:grid-cols-3 border-t border-border-subtle pt-4 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
                {macroAxes.map((ax) => (
                  <div
                    key={ax.key}
                    className="py-3 first:pt-0 last:pb-0 md:py-0.5 md:px-5 md:first:pl-0 md:last:pr-0 transition-colors"
                  >
                    <button
                      type="button"
                      className="w-full text-left group rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-hover-wash transition-colors"
                      aria-expanded={activeAxis === ax.key}
                      onClick={() => {
                        setActiveAxis(activeAxis === ax.key ? null : ax.key)
                        setShowAllParts(false)
                      }}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span
                          className={[
                            'text-sm font-semibold transition-colors',
                            activeAxis === ax.key ? 'text-accent' : 'text-text group-hover:text-accent',
                          ].join(' ')}
                        >
                          {ax.label}
                        </span>
                        <span className="text-[11px] text-text-3">{ax.role}</span>
                      </div>
                      <div className="mt-1.5 flex items-baseline gap-2.5 tnum">
                        <span className={['text-xl font-bold', componentTone(ax.score)].join(' ')}>
                          {ax.score == null ? '—' : ax.score.toFixed(1)}
                        </span>
                        <span className="text-xs text-text-3">权重 {Math.round(ax.weight * 100)}%</span>
                        <span
                          className={[
                            'text-xs font-medium',
                            (ax.contribution ?? 0) >= 0 ? 'text-up' : 'text-down',
                          ].join(' ')}
                        >
                          {ax.contribution == null
                            ? '—'
                            : (ax.contribution > 0 ? '+' : '') + ax.contribution.toFixed(2) + ' 分'}
                        </span>
                      </div>
                    </button>
                    <div className="mt-3 space-y-1.5 border-t border-border-subtle pt-2.5">
                      {ax.component_keys.map((ck) => (
                        <div key={ck} className="flex items-center justify-between gap-2 text-xs">
                          {macro?.components[ck] ? (
                            <Fragment>
                              <span className="inline-flex items-center text-text-2 min-w-0">
                                <span className="truncate">{macro.components[ck].label}</span>
                                <span className="ml-1 text-[10px] text-text-3 tnum">
                                  {Math.round(macro.components[ck].weight * 100)}%
                                </span>
                                <Tip
                                  text={componentTip(macro.components[ck])}
                                  label={`${macro.components[ck].label}说明`}
                                />
                              </span>
                              <span className="flex items-center gap-2 shrink-0 tnum">
                                <span
                                  className={['font-semibold', componentTone(macro.components[ck].score)].join(
                                    ' ',
                                  )}
                                >
                                  {macro.components[ck].score == null
                                    ? '—'
                                    : macro.components[ck].score!.toFixed(1)}
                                </span>
                                <Link
                                  to={COMP_ROUTES[ck] || '/overview'}
                                  className="rounded px-1.5 py-0.5 text-[11px] text-text-3 hover:text-accent hover:bg-hover-wash transition-colors"
                                  aria-label={`进入${macro.components[ck].label}详情`}
                                >
                                  详情 →
                                </Link>
                              </span>
                            </Fragment>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs">
              <button
                type="button"
                className="font-medium text-text-2 hover:text-accent transition-colors"
                aria-expanded={showAllParts || activeAxis !== null}
                onClick={() => {
                  setShowAllParts(!showAllParts)
                  if (showAllParts) setActiveAxis(null)
                }}
              >
                {showAllParts
                  ? '收起底层指标明细 ▲'
                  : activeAxis
                    ? '展开全部六个维度明细 ▼'
                    : '查看全部底层指标、权重与观测期 ▼'}
              </button>
              {activeAxis && !showAllParts ? (
                <span className="text-text-3">
                  {' '}
                  当前仅展开「{macro?.axes?.[activeAxis]?.label}」 ·{' '}
                  <button type="button" className="underline hover:text-text" onClick={() => setActiveAxis(null)}>
                    收起
                  </button>
                </span>
              ) : null}
            </div>
            {expandedComponents.length ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 text-xs text-text-2">
                {expandedComponents.map((c) => (
                  <div key={c.key} className="rounded-lg border border-border-subtle bg-surface/65 p-3">
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <b className="text-text">
                        {c.label} · {c.score == null ? '—' : c.score.toFixed(1)}
                      </b>
                      <Link to={COMP_ROUTES[c.key] || '/overview'} className="text-accent hover:underline">
                        查看图表 →
                      </Link>
                    </div>
                    {macro?.comparison ? (
                      <p className="mb-1.5 text-[11px] text-text-3">{componentComparison(c)}</p>
                    ) : null}
                    <ul className="space-y-1">
                      {c.parts.map((p) => (
                        <li key={p.name} className="flex items-baseline justify-between gap-2">
                          <span className="text-text-3">
                            {p.label} ({Math.round(p.weight * 100)}%)
                          </span>
                          <span className="tnum text-right">
                            {p.value == null || p.score == null ? (
                              <Fragment>缺值</Fragment>
                            ) : (
                              <Fragment>
                                {p.value}
                                {p.unit} → <b>{p.score}</b>{' '}
                                <span className="text-text-4">{p.as_of?.slice(0, 7)}</span>
                              </Fragment>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ) : null}
            {fwChips.length ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {fwChips.map((c) => (
                  <Link
                    key={c.key}
                    to={c.to}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-surface text-[11px] text-text-2 hover:border-accent hover:text-text transition-colors"
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} /> {c.label}{' '}
                    <span className="text-text font-medium">{c.phaseZh}</span>
                    <span className="text-text-4">→</span>
                  </Link>
                ))}
              </div>
            ) : null}
            {macro?.warnings.length ? (
              <div className="text-[11px] text-warn">{macro.warnings.join('；')}</div>
            ) : null}
          </section>
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="font-editorial font-semibold text-text">历史关键指标</h2>
              <p className="text-xs text-text-3">区间只筛选下方指标卡，不改变上方当前评分。</p>
            </div>
            <HistoryRangeControl />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            {tiles.map((t) => (
              <MetricTile
                key={t.col}
                label={t.label}
                value={kpiComputed.get(t.col)?.value ?? null}
                suffix={t.suffix}
                tip={t.tip}
                to={t.to}
                period={kpiComputed.get(t.col)?.period}
                deltas={kpiComputed.get(t.col)?.delta ? [kpiComputed.get(t.col)!.delta!] : []}
              />
            ))}
          </div>
          <CommentaryCard />
          {signals?.cross_lags ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="card-elevated px-4 py-3 rounded-xl bg-card border border-border flex items-baseline justify-between gap-3">
                <span className="text-xs font-medium text-text-2">M1 → PPI 样本内最大相关滞后</span>
                <span className="text-sm text-text tnum">
                  <b>{fmtLag('m1_ppi_best_lag')}</b> 个月{' '}
                  <span className="text-xs text-text-3 ml-1">r={fmtCorr('m1_ppi_max_corr')}</span>
                </span>
              </div>
              <div className="card-elevated px-4 py-3 rounded-xl bg-card border border-border flex items-baseline justify-between gap-3">
                <span className="text-xs font-medium text-text-2">剪刀差 → CPI 样本内最大相关滞后</span>
                <span className="text-sm text-text tnum">
                  <b>{fmtLag('spread_cpi_best_lag')}</b> 个月{' '}
                  <span className="text-xs text-text-3 ml-1">r={fmtCorr('spread_cpi_max_corr')}</span>
                </span>
              </div>
            </div>
          ) : null}
          <section className="card-elevated bg-card border border-border rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-border-subtle">
              <h3 className="font-editorial text-[15px] font-semibold text-text">
                信号与相位历史
                <Tip text={historyTip} />
              </h3>
              <div className="flex flex-wrap items-center gap-4 text-xs text-text-2">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-warn"
                    checked={showRuns}
                    onChange={(e) => setShowRuns(e.target.checked)}
                  />{' '}
                  逐次刷新
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    className="accent-warn"
                    checked={onlyFlips}
                    onChange={(e) => setOnlyFlips(e.target.checked)}
                  />{' '}
                  仅看翻转
                </label>
              </div>
            </div>
            <ol role="list" className="space-y-1">
              {historyRows.map((r) => (
                <li
                  key={r.ts}
                  className={[
                    'grid grid-cols-[auto_1fr] sm:grid-cols-[5.5rem_2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-2.5 py-1.5 rounded-lg transition-colors',
                    r.flips.length ? 'bg-warn-soft border border-warn/40' : 'hover:bg-hover-wash',
                  ].join(' ')}
                  tabIndex={r.flips.length ? 0 : undefined}
                  aria-label={rowAria(r)}
                >
                  <span className="text-xs text-text-3 tnum">
                    {r.data_as_of?.slice(0, 7) ?? '未知'}{' '}
                    <small className="block text-[10px]">
                      {r.score_version?.replace('macro-expansion-', '') ?? '旧版'}
                    </small>
                    {showRuns ? <small className="block text-[10px]">{r.ts.replace('T', ' ')}</small> : null}
                  </span>
                  <span
                    className={[
                      'text-xs font-bold text-right sm:text-center tnum',
                      r.macro_score != null && r.macro_score >= 55
                        ? 'text-up'
                        : r.macro_score != null && r.macro_score <= 45
                          ? 'text-down'
                          : 'text-text-2',
                    ].join(' ')}
                  >
                    {historyScore(r)}
                  </span>
                  <span className="col-span-2 sm:col-span-1 flex flex-wrap gap-1">
                    {FRAMEWORKS.map((f) => (
                      <span
                        key={f}
                        className={[
                          'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border bg-surface text-[11px] text-text-2',
                          isFlipped(r, f) ? 'border-warn text-text' : 'border-border',
                        ].join(' ')}
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ background: phaseColor(r[f]) }} />{' '}
                        {FW[f]}·{phaseLabel(r[f])}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
            {allHistoryRows.length > 10 ? (
              <button
                type="button"
                className="mt-3 text-xs text-accent hover:underline"
                onClick={() => setShowAllHistory(!showAllHistory)}
              >
                {showAllHistory ? '收起历史' : `查看全部（共 ${allHistoryRows.length} 条）`}
              </button>
            ) : null}
            {!loading && !historyRows.length && !unavailable.includes('历史快照') ? (
              <p className="text-xs text-text-3">
                {history.length
                  ? '暂无翻转行——取消「仅看翻转」可查看全部快照。'
                  : '暂无历史快照——每次成功刷新后记录一条。'}
              </p>
            ) : null}
          </section>
        </div>
      </OverviewState>
    </div>
  )
}
