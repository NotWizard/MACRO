<script setup lang="ts">
import { ref, markRaw, computed, watch } from 'vue'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import MetricTile from '@/components/layout/MetricTile.vue'
import PageState from '@/components/layout/PageState.vue'
import ChartTip from '@/components/controls/ChartTip.vue'
import { buildMultiLine } from '@/components/charts/options'
import { applyTheme, baseAxis, chartTheme } from '@/design/echarts.theme'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { themedOption } from '@/composables/useThemedOption'
import { useRefreshStore } from '@/stores/refresh'
import type { CrclMetric, CrclPoint } from '@/api/types'

const refresh = useRefreshStore()
const logsOpen = ref(false)
const eventsExpanded = ref(false)

type TabId = 'overview' | 'reserve' | 'transition' | 'events'
const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: '总览与估值拆解' },
  { id: 'reserve', label: '第一曲线 · 储备与竞争' },
  { id: 'transition', label: '第二曲线 · 转型证据' },
  { id: 'events', label: '里程碑与告警' },
]
function initialTab(): TabId {
  const h = location.hash
  if (h === '#crcl-reserve') return 'reserve'
  if (h === '#crcl-transition') return 'transition'
  if (h === '#crcl-alerts') return 'events'
  return 'overview'
}
const activeTab = ref<TabId>(initialTab())
const eventFilter = ref<'all' | 'regulatory' | 'commercial' | 'macro'>('all')

// 估值与利率敏感度情景参数
const rateDeltaBp = ref(0)       // -100 | -50 | 0 | 25 | 50
const multipleX = ref(15)        // 8 | 12 | 15 | 20
const deductOpex = ref(true)     // 是否扣减最近季报年化 OpEx

const METRIC_KEYS = 'crcl_close,btc_close,usdc_circ,usdt_circ,stablecoin_total,treasury_3m,treasury_6m,treasury_1y,arc_tvl,arc_stablecoins,arc_dex_volume'

const { state, data, error, errorText, loading, retry: load } = useAsyncData(async (signal) => {
  const unavailable: string[] = []
  let firstError: unknown
  async function part<T>(label: string, promise: Promise<T>): Promise<T | null> {
    try { return await promise }
    catch (err) {
      if (signal.aborted) throw err
      firstError ??= err
      unavailable.push(label)
      return null
    }
  }
  const [ov, mt, ev, al, lg, fu] = await Promise.all([
    part('估值与采集摘要', api.getCrclOverview({ signal })),
    part('日频指标', api.getCrclMetrics(METRIC_KEYS, { signal })),
    part('里程碑', api.getCrclEvents({ signal })),
    part('告警明细', api.getCrclAlerts({ signal })),
    part('采集日志', api.getCrclLogs(60, { signal })),
    part('季度财报', api.getCrclFundamentals({ signal })),
  ])
  if (unavailable.length === 6) throw firstError
  if (ev && 'error' in ev) unavailable.push('里程碑（校验失败）')
  return {
    overview: ov,
    metrics: markRaw(mt?.metrics ?? {}),
    events: ev?.events ?? [],
    eventsUpdatedAt: ev?.updated_at,
    rules: al?.rules,
    logs: lg?.logs ?? [],
    fundamentals: fu,
    unavailable,
  }
}, { watch: [() => refresh.crclRefreshedAt] })

watch(data, () => {
  const h = location.hash
  if (h === '#crcl-reserve') activeTab.value = 'reserve'
  else if (h === '#crcl-transition') activeTab.value = 'transition'
  else if (h === '#crcl-alerts') activeTab.value = 'events'
}, { flush: 'post', once: true })

const overview = computed(() => data.value?.overview ?? null)
const metrics = computed<Record<string, CrclMetric>>(() => data.value?.metrics ?? {})
const events = computed(() => data.value?.events ?? [])
const filteredEvents = computed(() => {
  const rows = events.value.slice().reverse()
  if (eventFilter.value === 'regulatory') return rows.filter(e => e.category === '监管' || e.category === '检查点')
  if (eventFilter.value === 'commercial') return rows.filter(e => e.category === '里程碑' || e.category === '合作')
  if (eventFilter.value === 'macro') return rows.filter(e => e.category === '宏观' || e.category === '财报')
  return rows
})
const visibleEvents = computed(() => eventsExpanded.value ? filteredEvents.value : filteredEvents.value.slice(0, 12))
const eventsUpdatedAt = computed(() => data.value?.eventsUpdatedAt ?? null)
const rules = computed(() => data.value?.rules ?? [])
const logs = computed(() => data.value?.logs ?? [])
const fundamentals = computed(() => data.value?.fundamentals ?? null)

const collecting = computed(() => refresh.running && refresh.kind === 'crcl')
const isEmpty = computed(() =>
  !data.value?.unavailable.length && !fundamentals.value?.error && !overview.value?.last_run && !Object.keys(overview.value?.snapshots ?? {}).length &&
  !fundamentals.value?.quarters?.length && !fundamentals.value?.second_curve && !events.value.length &&
  Object.values(metrics.value).every((m) => !m.points?.length))

const fmtNum = (v: number | null | undefined, digits = 2) => v == null ? '—' : v.toFixed(digits)
const fmtTs = (ts: string | null | undefined) => ts ? ts.replace('T', ' ').replace('Z', '') : '—'

interface TileDelta { text: string; dir?: 'up' | 'down' | 'flat' }

function seriesDelta(pts: CrclPoint[] | undefined, daysBack: number): number | null {
  if (!pts || pts.length < 2) return null
  const last = pts[pts.length - 1]
  const target = new Date(last.date).getTime() - daysBack * 86400000
  let best = pts[0]
  let bestDiff = Math.abs(new Date(best.date).getTime() - target)
  for (const pt of pts) {
    const diff = Math.abs(new Date(pt.date).getTime() - target)
    if (diff < bestDiff) { best = pt; bestDiff = diff }
  }
  if (best.value <= 0 || bestDiff > 7 * 86400000) return null
  return (last.value / best.value - 1) * 100
}
const pctChip = (label: string, v: number | null): TileDelta =>
  v == null ? { text: `${label} —` } : { text: `${label} ${v >= 0 ? '+' : ''}${v.toFixed(1)}%`, dir: v > 0.05 ? 'up' : v < -0.05 ? 'down' : 'flat' }

const num = (q: Record<string, number | string | null> | null | undefined, k: string): number | null => {
  const v = q?.[k]
  return typeof v === 'number' ? v : null
}

const quarters = computed(() => fundamentals.value?.quarters ?? [])
const latestQ = computed(() => quarters.value.length ? quarters.value[quarters.value.length - 1] : null)
const prevQ = computed(() => {
  const qs = quarters.value
  const latest = qs.at(-1), prior = qs.at(-2)
  if (!latest || !prior) return null
  const ord = (p: unknown) => typeof p === 'string' && /^\d{4}Q[1-4]$/.test(p) ? Number(p.slice(0, 4)) * 4 + Number(p.slice(-1)) : NaN
  return ord(latest.period) - ord(prior.period) === 1 ? prior : null
})

function priorDisclosure(key: string, scale: number, digits: number, unit: string): TileDelta {
  const prior = num(prevQ.value, key)
  return { text: prior == null ? '上季无可比值' : `${prevQ.value?.period}：${fmtNum(prior * scale, digits)}${unit}` }
}
function quarterMoney(key: string): number | null {
  const amount = num(latestQ.value, key)
  return amount == null ? null : amount / 100
}

const priceSeries = computed(() => metrics.value.crcl_close?.points ?? [])
const priceDod = computed(() => {
  const s = priceSeries.value
  return s.length >= 2 ? (s[s.length - 1].value / s[s.length - 2].value - 1) * 100 : null
})
const priceDeltas = computed<TileDelta[]>(() => [pctChip('日环比', priceDod.value), pctChip('同比', seriesDelta(priceSeries.value, 365))])
const usdcDeltas = computed<TileDelta[]>(() => {
  const list: TileDelta[] = [pctChip('同比', seriesDelta(metrics.value.usdc_circ?.points, 365)), pctChip('季环比', seriesDelta(metrics.value.usdc_circ?.points, 90))]
  if (stableSnap.value.usdc_share_pct != null) list.push({ text: `市占 ${stableSnap.value.usdc_share_pct}%` })
  return list
})

const valuation = computed(() => (overview.value?.snapshots?.valuation ?? {}) as Record<string, number | null>)
const stableSnap = computed(() => (overview.value?.snapshots?.stablecoins ?? {}) as Record<string, number | string | null>)
const latestDailyAmount = (key: string) => {
  const v = metrics.value[key]?.points.at(-1)?.value ?? stableSnap.value[key]
  return v == null ? null : Number(v) / 1e8
}

const reserveShare = computed(() => {
  const reserve = quarterMoney('reserve_revenue_m'), total = quarterMoney('total_revenue_m')
  return reserve != null && total != null && total > 0 ? reserve / total * 100 : null
})
const reserveYoy = computed(() => num(latestQ.value, 'reserve_revenue_yoy_pct'))
const adjustedShare = computed(() => num(latestQ.value, 'adjusted_nonreserve_share_pct'))
const adjustedOtherIncome = computed(() => {
  const other = quarterMoney('other_revenue_m'), oneOff = quarterMoney('nonreserve_one_off_m') ?? 0
  return other != null && (oneOff === 0 || oneOff <= other) ? other - oneOff : null
})
const nonreserveDeltas = computed<TileDelta[]>(() => {
  const share = num(latestQ.value, 'nonreserve_share_pct'), oneOff = quarterMoney('nonreserve_one_off_m')
  return [
    ...(share == null ? [] : [{ text: `披露占比 ${fmtNum(share)}%` }]),
    ...(oneOff != null && oneOff > 0 ? [{ text: `含一次性 ${fmtNum(oneOff, 2)} 亿` }] : []),
  ]
})
const filingBreakdownSource = computed(() => {
  const s = latestQ.value?.revenue_breakdown_source
  return typeof s === 'string' && s.startsWith('https://') ? s : null
})
const subscriptionRevenueWan = computed(() => {
  const v = num(latestQ.value, 'subscription_services_revenue_m')
  return v == null ? null : v * 100
})
const transactionRevenueWan = computed(() => {
  const v = num(latestQ.value, 'transaction_revenue_m')
  return v == null ? null : v * 100
})
const annualizedCpnTpv = computed(() => {
  const v = num(latestQ.value, 'cpn_tpv_annualized_b')
  return v == null ? null : v * 10
})
const cpnInstDeltas = computed<TileDelta[]>(() => {
  const v = num(latestQ.value, 'cpn_institutions') != null && num(prevQ.value, 'cpn_institutions') != null
    ? num(latestQ.value, 'cpn_institutions')! - num(prevQ.value, 'cpn_institutions')! : null
  return [v == null ? { text: '环比 —' } : { text: `环比 ${v >= 0 ? '+' : ''}${v.toFixed(0)} 家`, dir: v > 0 ? 'up' : v < 0 ? 'down' : 'flat' }]
})
const arcDisclosure = computed(() => fundamentals.value?.arc)
const secondCurve = computed(() => fundamentals.value?.second_curve)
const arcGas = computed(() => secondCurve.value?.arc_gas?.at(-1))
const arcGasReference = computed(() => {
  const r = secondCurve.value?.arc_gas_reference
  return r && !secondCurve.value?.arc_gas?.some(row => row.month === r.month) ? r : null
})
const arcRwa = computed(() => secondCurve.value?.arc_rwa)
const b2bPayments = computed(() => secondCurve.value?.b2b_payments)
const institutionEvidence = computed(() => (secondCurve.value?.institutions ?? []).slice().sort((a, b) => b.as_of.localeCompare(a.as_of)))

const reserveState = computed(() => reserveShare.value == null ? '缺少可比的储备与总收入' : reserveShare.value > 50 ? '储备收入仍占多数' : '储备收入占比已低于 50%')
const transitionState = computed(() => {
  if (!latestQ.value) return '暂无季报数据'
  const recurring = num(latestQ.value, 'recurring_service_revenue_m')
  if (recurring != null) return recurring > 0 ? '已单列经常性服务收入' : '经常性服务收入披露为零'
  if ((annualizedCpnTpv.value ?? 0) > 0) return '已见支付放量，经常性服务收入尚未单列'
  if ((num(latestQ.value, 'cpn_institutions') ?? 0) > 0) return '机构已接入，持续付费尚未单列'
  return '尚无可核验的持续收入证据'
})

// ---------- 论点核心：利率敏感度 & 平台转型期权估值拆解 ----------
const thesisModel = computed(() => {
  const usdcB = latestDailyAmount('usdc_circ') // 亿美元
  const mcapB = valuation.value.market_cap != null ? valuation.value.market_cap / 1e8 : null
  const baseYield = num(latestQ.value, 'reserve_return_rate_pct') ?? (metrics.value.treasury_3m?.points.at(-1)?.value ?? null)
  const distRatio = num(latestQ.value, 'distribution_cost_ratio_pct')
  const qOpex = num(latestQ.value, 'operating_expenses_m')
  const annualOpexB = qOpex != null ? (qOpex * 4) / 100 : null
  if (usdcB == null || baseYield == null || distRatio == null) return null

  const scenarioYield = Math.max(0, baseYield + rateDeltaBp.value / 100)
  const grossReserveRevB = usdcB * (scenarioYield / 100)
  const netAfterDistB = grossReserveRevB * (1 - distRatio / 100)
  const annualBaseEarningsB = deductOpex.value && annualOpexB != null ? netAfterDistB - annualOpexB : netAfterDistB
  const reserveImpliedValueB = Math.max(0, annualBaseEarningsB) * multipleX.value
  const optionPremiumB = mcapB != null ? mcapB - reserveImpliedValueB : null
  const optionSharePct = mcapB != null && mcapB > 0 && optionPremiumB != null ? (optionPremiumB / mcapB) * 100 : null
  const per25bpGrossB = usdcB * 0.0025
  const per25bpNetB = per25bpGrossB * (1 - distRatio / 100)

  return {
    usdcB, mcapB, baseYield, scenarioYield, distRatio, annualOpexB,
    grossReserveRevB, netAfterDistB, annualBaseEarningsB,
    reserveImpliedValueB, optionPremiumB, optionSharePct,
    per25bpGrossB, per25bpNetB,
  }
})

// ---------- 第二曲线待披露追踪清单（消除空大卡片） ----------
const pendingDisclosures = computed(() => {
  const q = latestQ.value
  const rows: { name: string; status: string; nextCheck: string }[] = []
  if (num(q, 'recurring_service_revenue_m') == null) {
    rows.push({ name: '经常性服务收入', status: '当季财报未单列（不以其他收入扣除一次性替代）', nextCheck: '下一季财报 / 10-Q 附注单列订阅与稳定运维收入' })
  }
  if (num(q, 'cpn_quarter_tpv_b') == null) {
    rows.push({ name: 'CPN 整季实际支付量', status: `仅披露季末30天年化（${annualizedCpnTpv.value != null ? fmtNum(annualizedCpnTpv.value, 0) + '亿美元' : '—'}）`, nextCheck: '财报披露完整财季 TPV 与活跃交易机构数' })
  }
  if (num(q, 'mint_active_enterprises_90d') == null) {
    rows.push({ name: 'Circle Mint 90天活跃企业', status: '尚未披露去重生产主体数量', nextCheck: '管理层披露去重企业客户数与交易留存' })
  }
  if (!b2bPayments.value) {
    rows.push({ name: 'B2B 贸易与商户结算占比', status: '暂无同口径已分类支付样本', nextCheck: '取得同源同期去重支付样本拆解' })
  }
  if (!arcGas.value) {
    rows.push({
      name: 'Arc 主网完整月度手续费',
      status: arcGasReference.value ? `已有 ${arcGasReference.value.month} 日均参考（${arcGasReference.value.average_daily_usdc.toLocaleString()} USDC/日）` : '精确月合计待链上回执核验',
      nextCheck: '按 UTC 完整月汇总主网 gasUsed × effectiveGasPrice 及 Circle 归属',
    })
  }
  return rows
})

// ---------- 告警汇总 ----------
const triggeredRules = computed(() => rules.value.length ? rules.value.filter(r => r.status === 'triggered') : overview.value?.alert_summary?.triggered ?? [])
const alertsKnown = computed(() => rules.value.length > 0 || (overview.value?.alert_summary?.rule_count ?? 0) > 0)
const alertsHeadline = computed(() => {
  if (!alertsKnown.value) return '告警状态暂不可用'
  if (triggeredRules.value.length) return `已触发 ${triggeredRules.value.length} 条：` + triggeredRules.value.map(r => r.message).join('；')
  const evaluated = rules.value.filter(r => r.status === 'ok').length
  return evaluated < rules.value.length ? `${evaluated} 条已评估未触发 · ${rules.value.length - evaluated} 条待验证/未到期` : '已评估规则均未触发'
})

// ---------- 图表配置 ----------
const themeColors = () => chartTheme().colors

const usdcShareOpt = themedOption(() => {
  const usdc = metrics.value.usdc_circ?.points ?? []
  const total = metrics.value.stablecoin_total?.points ?? []
  if (!usdc.length || !total.length) return null
  const totMap = new Map(total.map(p => [p.date, p.value]))
  const dates: string[] = []
  const usdcVals: number[] = []
  const shareVals: (number | null)[] = []
  for (const p of usdc) {
    dates.push(p.date)
    usdcVals.push(+(p.value / 1e8).toFixed(2))
    const tot = totMap.get(p.date)
    shareVals.push(tot && tot > 0 ? +((p.value / tot) * 100).toFixed(2) : null)
  }
  return markRaw(applyTheme({
    legend: { show: true },
    grid: { left: 54, right: 48, top: 40, bottom: 60 },
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: [
      { type: 'value', ...baseAxis({ name: '亿美元', scale: true }) },
      { type: 'value', ...baseAxis({ name: '市占率 %', scale: true, splitLine: { show: false } }) },
    ],
    series: [
      { name: 'USDC 流通量 (亿美元)', type: 'line', symbol: 'none', connectNulls: true, yAxisIndex: 0, data: usdcVals, itemStyle: { color: themeColors().accent }, lineStyle: { color: themeColors().accent, width: 2 } },
      { name: 'USDC 市场份额 (%)', type: 'line', symbol: 'none', connectNulls: true, yAxisIndex: 1, data: shareVals, itemStyle: { color: themeColors().up }, lineStyle: { color: themeColors().up, width: 2 } },
    ],
  }))
})

const competitionOpt = themedOption(() => {
  const byDate = new Map<string, Record<string, string | number>>()
  for (const [k, div] of [['usdc_circ', 1e8], ['usdt_circ', 1e8], ['stablecoin_total', 1e8]] as const) {
    for (const p of metrics.value[k]?.points ?? []) {
      if (p.date < '2018-09-11') continue
      const row = byDate.get(p.date) ?? { date: p.date }
      row[k] = +(p.value / div).toFixed(2)
      byDate.set(p.date, row)
    }
  }
  const rows = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, r]) => r)
  return rows.length ? buildMultiLine(rows, [
    { col: 'usdc_circ', name: 'USDC' },
    { col: 'usdt_circ', name: 'USDT' },
    { col: 'stablecoin_total', name: '全链稳定币总盘' },
  ], '亿美元', undefined, '荣枯线', { connectNulls: true }) : null
})

const treasuryOpt = themedOption(() => {
  const m3 = metrics.value.treasury_3m, m6 = metrics.value.treasury_6m, m12 = metrics.value.treasury_1y
  if (!m3 || !m6 || !m12) return null
  const dates = m3.points.map((p) => p.date)
  const byDate = (m: CrclMetric) => new Map(m.points.map((p) => [p.date, p.value]))
  const v6 = byDate(m6), v12 = byDate(m12)
  const mk = (name: string, pts: Array<number | null>, color: string) => ({
    name: `${name} (%)`, type: 'line', symbol: 'none', connectNulls: true, data: pts,
    itemStyle: { color }, lineStyle: { color, width: 1.8 },
  })
  return markRaw(applyTheme({
    legend: { show: true },
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: { type: 'value', ...baseAxis({ name: '%', scale: true }) },
    series: [
      mk('3M', m3.points.map((p) => p.value), themeColors().accent),
      mk('6M', dates.map((d) => v6.get(d) ?? null), themeColors().warn),
      mk('1Y', dates.map((d) => v12.get(d) ?? null), themeColors().up),
    ],
  }))
})

const crclBtcOpt = themedOption(() => {
  const crcl = metrics.value.crcl_close?.points ?? []
  const btc = metrics.value.btc_close?.points ?? []
  if (!crcl.length) return null
  const btcMap = new Map(btc.map(p => [p.date, p.value]))
  const dates = crcl.map(p => p.date)
  return markRaw(applyTheme({
    legend: { show: true },
    grid: { left: 54, right: 54, top: 40, bottom: 60 },
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: [
      { type: 'value', ...baseAxis({ name: 'CRCL (美元)', scale: true }) },
      { type: 'value', ...baseAxis({ name: 'BTC (美元)', scale: true, splitLine: { show: false } }) },
    ],
    series: [
      { name: 'CRCL 收盘价', type: 'line', symbol: 'none', yAxisIndex: 0, data: crcl.map(p => +p.value.toFixed(2)), itemStyle: { color: themeColors().accent }, lineStyle: { color: themeColors().accent, width: 2 } },
      { name: 'BTC-USD', type: 'line', symbol: 'none', yAxisIndex: 1, connectNulls: true, data: dates.map(d => { const v = btcMap.get(d); return v != null ? +v.toFixed(0) : null }), itemStyle: { color: themeColors().warn }, lineStyle: { color: themeColors().warn, width: 1.6, type: 'dashed' } },
    ],
  }))
})

const arcSizeOpt = themedOption(() => {
  const byDate = new Map<string, Record<string, string | number>>()
  for (const key of ['arc_tvl', 'arc_stablecoins']) {
    for (const p of metrics.value[key]?.points ?? []) {
      const row = byDate.get(p.date) ?? { date: p.date }
      row[key] = +(p.value / 1e8).toFixed(3)
      byDate.set(p.date, row)
    }
  }
  const rows = [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, row]) => row)
  return rows.length ? buildMultiLine(rows, [
    { col: 'arc_tvl', name: 'DeFi 锁仓量' },
    { col: 'arc_stablecoins', name: '链上稳定币市值' },
  ], '亿美元', undefined, '荣枯线', { connectNulls: true }) : null
})

const arcDexOpt = themedOption(() => {
  const m = metrics.value.arc_dex_volume
  if (!m?.points.length) return null
  return markRaw(applyTheme({
    xAxis: { type: 'category', data: m.points.map(p => p.date), ...baseAxis({ boundaryGap: false, splitLine: { show: false } }) },
    yAxis: { type: 'value', ...baseAxis({ name: '亿美元', scale: true }) },
    series: [{
      name: 'Arc DEX 日成交量 (亿美元)', type: 'line', symbol: 'none',
      data: m.points.map(p => +(p.value / 1e8).toFixed(4)),
      itemStyle: { color: themeColors().accent }, lineStyle: { color: themeColors().accent, width: 2 }, areaStyle: { opacity: 0.1 },
    }],
  }))
})

const LEVEL_STYLE: Record<string, { ring: string; badge: string; label: string }> = {
  yellow: { ring: 'border-warn', badge: 'bg-warn-soft text-warn', label: '黄色警报' },
  red: { ring: 'border-down', badge: 'bg-down-soft text-down', label: '红色警报' },
  confirm: { ring: 'border-up', badge: 'bg-up-soft text-up', label: '确认信号' },
}
const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  triggered: { text: '已触发', cls: 'bg-down-soft text-down' },
  ok: { text: '未触发', cls: 'bg-card text-text-2 border border-border' },
  not_due: { text: '未到检查点', cls: 'bg-card text-text-2 border border-border' },
  insufficient_data: { text: '数据不足', cls: 'bg-warn-soft text-warn' },
  not_evaluated: { text: '未评估', cls: 'bg-card text-text-3 border border-border' },
}
const CATEGORY_CLS: Record<string, string> = {
  '财报': 'bg-accent-soft text-accent',
  '监管': 'bg-warn-soft text-warn',
  '宏观': 'bg-surface text-info border border-border',
  '里程碑': 'bg-up-soft text-up',
  '合作': 'bg-surface text-text-2 border border-border',
  '检查点': 'bg-down-soft text-down',
}
const EVENT_STATUS_CLS: Record<string, string> = {
  '已发生': 'text-text-4', '进行中': 'text-info', '待观察': 'text-warn', '待验证': 'text-up', '计划': 'text-text-3',
}
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">CRCL (Circle) 投资论点监控</h1>
      <div class="flex items-center gap-3 text-xs text-text-3 tnum" role="status" aria-live="polite">
        <span v-if="latestQ">最近季报 {{ latestQ.period }}</span>
        <span>{{ collecting ? `采集中 ${(refresh.progress * 100).toFixed(0)}%` : `采集（UTC）${overview?.last_run ? fmtTs(overview.last_run.ts) : '—'}` }}</span>
      </div>
    </header>

    <PageState
      :state="state"
      :error="error"
      :has-data="data != null"
      :empty="isEmpty"
      empty-title="CRCL 库暂无采集记录"
      empty-hint="点击顶栏「采集 CRCL」启动采集。"
      min-height="320px"
      @retry="load"
    >
      <p v-if="fundamentals?.error" role="alert" class="mb-4 rounded-xl border border-border bg-card p-3 text-sm text-down">
        Circle 财报资料校验失败：{{ fundamentals.error }}
      </p>
      <p v-if="data?.unavailable.length" role="alert" class="mb-3 text-sm text-warn">
        部分接口暂不可用：{{ data.unavailable.join('、') }}。
        <button type="button" class="underline ml-1" @click="load">重试</button>
      </p>

      <!-- 4-Tab 导航栏 -->
      <nav class="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1" role="tablist" aria-label="CRCL 监控分区">
        <button
          v-for="t in TABS" :key="t.id" type="button" role="tab"
          :aria-selected="activeTab === t.id"
          class="px-3.5 py-2 rounded-lg text-xs font-semibold transition-all duration-150"
          :class="activeTab === t.id ? 'bg-accent-soft text-accent' : 'text-text-3 hover:text-text hover:bg-hover-wash'"
          @click="activeTab = t.id"
        >{{ t.label }}</button>
      </nav>

      <Transition name="editorial-fade" mode="out-in">
      <!-- ── TAB 1: 总览与估值拆解 ────────────────────────────────────────── -->
      <div v-if="activeTab === 'overview'" key="overview" class="space-y-5">
        <div class="grid gap-3 md:grid-cols-2">
          <article class="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
            <div>
              <div class="flex items-center justify-between gap-2 text-xs text-text-3">
                <span>第一曲线 · 储备金主业</span>
                <span class="tnum">{{ latestQ?.period ?? '—' }}</span>
              </div>
              <p class="mt-1.5 text-base font-semibold text-text">{{ reserveState }}</p>
              <p v-if="reserveShare != null" class="mt-1 text-sm text-text-2 tnum">
                储备收入 {{ fmtNum(quarterMoney('reserve_revenue_m')) }} 亿美元（占总收入 {{ fmtNum(reserveShare, 1) }}%<span v-if="reserveYoy != null"> · 同比 {{ reserveYoy >= 0 ? '+' : '' }}{{ fmtNum(reserveYoy, 1) }}%</span>）
              </p>
            </div>
            <button type="button" class="mt-3 w-fit text-xs font-medium text-accent hover:underline" @click="activeTab = 'reserve'">
              查看多季经营表与竞争曲线 →
            </button>
          </article>

          <article class="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
            <div>
              <div class="flex items-center justify-between gap-2 text-xs text-text-3">
                <span>第二曲线 · 金融服务转型</span>
                <span class="tnum">{{ latestQ?.period ?? '—' }}</span>
              </div>
              <p class="mt-1.5 text-base font-semibold text-text">{{ transitionState }}</p>
              <p class="mt-1 text-sm text-text-2 tnum">
                <span v-if="adjustedShare != null">剔除一次性后非储备占比 {{ fmtNum(adjustedShare) }}%</span>
                <span v-if="annualizedCpnTpv != null"> · CPN 30天年化 {{ fmtNum(annualizedCpnTpv, 0) }} 亿美元</span>
              </p>
            </div>
            <button type="button" class="mt-3 w-fit text-xs font-medium text-accent hover:underline" @click="activeTab = 'transition'">
              查看第二曲线证据与待核清单 →
            </button>
          </article>
        </div>

        <!-- 6 张核心有值 KPI 瓦 -->
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <MetricTile label="CRCL 收盘价" :deltas="priceDeltas" :value="priceSeries.at(-1)?.value ?? null" suffix="美元" :digits="2" :period="priceSeries.at(-1)?.date" />
          <MetricTile label="市值" :value="valuation.market_cap != null ? valuation.market_cap / 1e8 : null" suffix="亿美元" :digits="1" tip="Yahoo Finance 最新市值快照。" />
          <MetricTile label="前瞻 P/E" :value="valuation.forward_pe ?? null" suffix="倍" :digits="1"
            :deltas="valuation.trailing_pe != null ? [{ text: `TTM P/E ${fmtNum(valuation.trailing_pe, 1)}倍` }] : []"
            tip="前瞻 P/E 基于一致预期盈利，TTM P/E 基于过去四季实现盈利（含一次性项目）；两者差不等于预期修正。" />
          <MetricTile label="USDC 最新流通量" :deltas="usdcDeltas" :value="latestDailyAmount('usdc_circ')" suffix="亿美元" :digits="1" :period="metrics.usdc_circ?.points.at(-1)?.date" tip="DefiLlama 全链实时流通量与市占率。" />
          <MetricTile label="季度储备收入" :value="quarterMoney('reserve_revenue_m')" suffix="亿美元" :digits="2" accent
            :deltas="[pctChip('同比', num(latestQ, 'reserve_revenue_yoy_pct')), priorDisclosure('reserve_revenue_m', 0.01, 2, '亿')]" />
          <MetricTile label="调整后非储备占比" :value="adjustedShare" suffix="%" :digits="2" :deltas="nonreserveDeltas"
            tip="从其他收入和总收入中同时扣除已标注的一次性收入（如 2026Q3 ARC 预售 $181.8M）。" />
        </div>

        <!-- 论点核心：利率敏感度 & 期权估值拆解模型 -->
        <section v-if="thesisModel" class="card-elevated rounded-xl border border-border bg-card p-5 space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
            <div>
              <h2 class="font-editorial text-base font-semibold text-text">
                估值拆解与利率敏感度测算
                <ChartTip text="依据 CRCL 论点核心公式（当前市值 = 储备利息业务估值 + 平台化期权溢价），采用当前 USDC 规模、最近季报储备收益率与分发成本率进行情景拆解；属静态敏感度参考，不作盈利预测。" />
              </h2>
              <p class="text-xs text-text-3 mt-0.5 tnum">
                基准输入：USDC {{ fmtNum(thesisModel.usdcB, 1) }} 亿美元 · 基准收益率 {{ fmtNum(thesisModel.baseYield, 2) }}% · 分发成本率 {{ fmtNum(thesisModel.distRatio, 1) }}%
                <span v-if="thesisModel.annualOpexB != null"> · 年化营业费用 {{ fmtNum(thesisModel.annualOpexB, 2) }} 亿美元</span>
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-3 text-xs">
              <div class="flex items-center gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="利率情景偏移">
                <span class="px-2 text-text-3">利率</span>
                <button v-for="bp in [-100, -50, 0, 25, 50]" :key="bp" type="button"
                  class="rounded px-2 py-1 tnum transition-colors"
                  :class="rateDeltaBp === bp ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text'"
                  @click="rateDeltaBp = bp">{{ bp === 0 ? '当前' : (bp > 0 ? `+${bp}bp` : `${bp}bp`) }}</button>
              </div>
              <div class="flex items-center gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="主业估值倍数">
                <span class="px-2 text-text-3">主业倍数</span>
                <button v-for="mx in [8, 12, 15, 20]" :key="mx" type="button"
                  class="rounded px-2 py-1 tnum transition-colors"
                  :class="multipleX === mx ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text'"
                  @click="multipleX = mx">{{ mx }}x</button>
              </div>
              <label v-if="thesisModel.annualOpexB != null" class="flex items-center gap-1.5 text-text-2 cursor-pointer">
                <input v-model="deductOpex" type="checkbox" class="accent-accent"> 扣除年化 OpEx
              </label>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 tnum">
            <div class="rounded-xl border border-border bg-surface/60 p-3">
              <div class="text-[11px] text-text-3">情景年化毛储备收入</div>
              <div class="mt-1 text-lg font-bold text-text">{{ fmtNum(thesisModel.grossReserveRevB, 2) }} <span class="text-xs font-normal text-text-3">亿美元</span></div>
              <div class="mt-0.5 text-[11px] text-text-3">收益率 {{ fmtNum(thesisModel.scenarioYield, 2) }}% · ±25bp ≈ ±{{ fmtNum(thesisModel.per25bpGrossB, 2) }} 亿</div>
            </div>
            <div class="rounded-xl border border-border bg-surface/60 p-3">
              <div class="text-[11px] text-text-3">{{ deductOpex && thesisModel.annualOpexB != null ? '扣分发与 OpEx 后年化基准' : '扣分发成本后年化净贡献' }}</div>
              <div class="mt-1 text-lg font-bold" :class="thesisModel.annualBaseEarningsB >= 0 ? 'text-text' : 'text-down'">
                {{ fmtNum(thesisModel.annualBaseEarningsB, 2) }} <span class="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div class="mt-0.5 text-[11px] text-text-3">扣分发净贡献 {{ fmtNum(thesisModel.netAfterDistB, 2) }} 亿 · ±25bp ≈ ±{{ fmtNum(thesisModel.per25bpNetB, 2) }} 亿</div>
            </div>
            <div class="rounded-xl border border-border bg-surface/60 p-3">
              <div class="text-[11px] text-text-3">储备主业估算价值 ({{ multipleX }}x)</div>
              <div class="mt-1 text-lg font-bold text-accent">{{ fmtNum(thesisModel.reserveImpliedValueB, 1) }} <span class="text-xs font-normal text-text-3">亿美元</span></div>
              <div class="mt-0.5 text-[11px] text-text-3">{{ thesisModel.mcapB ? `占当前市值 ${fmtNum(Math.min(100, thesisModel.reserveImpliedValueB / thesisModel.mcapB * 100), 1)}%` : '—' }}</div>
            </div>
            <div class="rounded-xl border border-border bg-surface/60 p-3">
              <div class="text-[11px] text-text-3">市值隐含第二曲线期权</div>
              <div class="mt-1 text-lg font-bold" :class="(thesisModel.optionPremiumB ?? 0) >= 0 ? 'text-warn' : 'text-up'">
                {{ thesisModel.optionPremiumB == null ? '—' : fmtNum(thesisModel.optionPremiumB, 1) }} <span class="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div class="mt-0.5 text-[11px] text-text-3">
                {{ thesisModel.optionSharePct == null ? '—' : `隐含期权占比 ${fmtNum(thesisModel.optionSharePct, 1)}%（相对 ${fmtNum(thesisModel.mcapB, 1)} 亿市值）` }}
              </div>
            </div>
          </div>
        </section>

        <!-- 紧凑告警汇总条 -->
        <button
          type="button"
          class="w-full flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-left text-xs hover:border-border-hi transition-colors"
          @click="activeTab = 'events'"
        >
          <span class="font-medium text-text">告警规则状态：{{ alertsHeadline }}</span>
          <span class="text-accent">查看全部规则与里程碑 →</span>
        </button>
      </div>

      <!-- ── TAB 2: 第一曲线 · 储备与竞争 ──────────────────────────────────── -->
      <div v-else-if="activeTab === 'reserve'" key="reserve" class="space-y-5">
        <!-- 多季经营拆解横向表 -->
        <section v-if="quarters.length" class="card-elevated rounded-xl border border-border bg-card p-5 overflow-x-auto">
          <div class="flex items-baseline justify-between gap-2 pb-3 mb-3 border-b border-border-subtle">
            <h2 class="font-editorial text-base font-semibold text-text">多季经营拆解对照</h2>
            <span class="text-[11px] text-text-3">来源：Circle 10-Q / 业绩演示（缺失留空不填零）</span>
          </div>
          <table class="w-full text-xs tnum border-collapse">
            <thead>
              <tr class="border-b border-border text-text-3">
                <th scope="col" class="py-2.5 pr-4 text-left font-medium">财务 / 经营指标</th>
                <th v-for="q in quarters" :key="String(q.period)" scope="col" class="py-2.5 px-3 text-right font-semibold text-text">{{ q.period }}</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-subtle">
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">总收入（亿美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'total_revenue_m') != null ? fmtNum(num(q, 'total_revenue_m')! / 100, 2) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">储备收入（亿美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right font-medium text-text">{{ num(q, 'reserve_revenue_m') != null ? fmtNum(num(q, 'reserve_revenue_m')! / 100, 2) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">季度日均 USDC（亿美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'usdc_circ_avg_b') != null ? fmtNum(num(q, 'usdc_circ_avg_b')! * 10, 1) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">披露储备收益率（%）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'reserve_return_rate_pct') != null ? fmtNum(num(q, 'reserve_return_rate_pct'), 2) + '%' : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">分发与交易成本率（%）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'distribution_cost_ratio_pct') != null ? fmtNum(num(q, 'distribution_cost_ratio_pct'), 2) + '%' : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">GAAP 营业费用 OpEx（亿美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'operating_expenses_m') != null ? fmtNum(num(q, 'operating_expenses_m')! / 100, 2) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">归母净利润（亿美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'net_income_m') != null ? fmtNum(num(q, 'net_income_m')! / 100, 2) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">GAAP 稀释 EPS（美元）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right">{{ num(q, 'eps_actual') != null ? '$' + fmtNum(num(q, 'eps_actual'), 2) : '—' }}</td></tr>
              <tr class="hover:bg-hover-wash transition-colors"><td class="py-2.5 pr-4 text-text-2">调整后非储备收入占比（%）</td><td v-for="q in quarters" :key="String(q.period)" class="py-2.5 px-3 text-right font-medium text-accent">{{ num(q, 'adjusted_nonreserve_share_pct') != null ? fmtNum(num(q, 'adjusted_nonreserve_share_pct'), 2) + '%' : '—' }}</td></tr>
            </tbody>
          </table>
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GraphCard title="USDC 流通量与市占率" tip="左轴 USDC 全链流通量（亿美元），右轴 USDC 占稳定币总盘份额（%）。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="usdcShareOpt" :option="usdcShareOpt" group="crcl-d" height="290px" />
          </GraphCard>
          <GraphCard title="双寡头竞争：USDC vs USDT vs 总盘" tip="DefiLlama 全链日频流通量对照（亿美元）。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="competitionOpt" :option="competitionOpt" group="crcl-d" height="290px" />
          </GraphCard>
          <GraphCard title="短端美债收益率（3M / 6M / 1Y）" tip="储备利息收益率核心外部锚，来自美国财政部日频 CSV。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="treasuryOpt" :option="treasuryOpt" group="crcl-d" height="280px" />
          </GraphCard>
          <GraphCard title="CRCL 股价 vs BTC 加密周期水位" tip="左轴 CRCL 收盘价，右轴 BTC-USD 现货水位，观测风险偏好共振。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="crclBtcOpt" :option="crclBtcOpt" group="crcl-d" height="280px" />
          </GraphCard>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <MetricTile label="季度平均 USDC 流通量" :value="num(latestQ, 'usdc_circ_avg_b') == null ? null : num(latestQ, 'usdc_circ_avg_b')! * 10" suffix="亿美元" :digits="1" :deltas="[priorDisclosure('usdc_circ_avg_b', 10, 1, '亿')]" />
          <MetricTile label="EURC 流通量" :value="stableSnap.eurc_circ != null ? Number(stableSnap.eurc_circ) / 1e8 : null" suffix="亿欧元" :digits="2" />
          <MetricTile label="分发与交易成本率" :value="num(latestQ, 'distribution_cost_ratio_pct')" suffix="%" :digits="2" :deltas="[priorDisclosure('distribution_cost_ratio_pct', 1, 2, '%')]" />
        </div>
      </div>

      <!-- ── TAB 3: 第二曲线 · 金融服务转型 ──────────────────────────────────── -->
      <div v-else-if="activeTab === 'transition'" key="transition" class="space-y-5">
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
          <MetricTile label="其他收入（剔除一次性）" :value="adjustedOtherIncome" suffix="亿美元" :digits="3" accent tip="扣除已标注一次性项目后的其他收入，仍不等同经常性服务收入。" />
          <MetricTile label="订阅与服务收入" :value="subscriptionRevenueWan" suffix="万美元" :digits="1" :deltas="[priorDisclosure('subscription_services_revenue_m', 100, 1, '万')]" tip="10-Q 附注分项，含集成等按交付确认收入。" />
          <MetricTile label="交易收入" :value="transactionRevenueWan" suffix="万美元" :digits="1" :deltas="[priorDisclosure('transaction_revenue_m', 100, 1, '万')]" tip="10-Q 附注分项。" />
          <MetricTile label="CPN 30天年化支付量" :value="annualizedCpnTpv" suffix="亿美元" :digits="0" :deltas="[priorDisclosure('cpn_tpv_annualized_b', 10, 0, '亿')]" tip="季末前 30 天年化，非当季实际总额。" />
          <MetricTile label="CPN 累计登记机构" :value="num(latestQ, 'cpn_institutions')" suffix="家" :digits="0" :deltas="cpnInstDeltas" tip="累计登记机构数不等同活跃付费机构。" />
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GraphCard title="Arc 主网：DeFi TVL 与稳定币市值" tip="DefiLlama 链上观测，两者有交集不相加。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="arcSizeOpt" :option="arcSizeOpt" group="arc-d" height="270px" />
          </GraphCard>
          <GraphCard title="Arc 主网：DEX 日成交量" tip="按完整 UTC 自然日统计的链上 DEX 成交额。" :loading="loading" :error="errorText" @retry="load">
            <EChart v-if="arcDexOpt" :option="arcDexOpt" group="arc-d" height="270px" />
          </GraphCard>
        </div>

        <!-- Arc 官方快照 & RWA 样本 -->
        <div v-if="arcDisclosure || arcRwa" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div v-if="arcDisclosure" class="rounded-xl border border-border bg-card p-4">
            <div class="flex items-baseline justify-between gap-2 mb-2">
              <h3 class="text-sm font-semibold text-text">Arc 官方披露快照 · {{ arcDisclosure.as_of }}</h3>
              <a v-if="arcDisclosure.source.startsWith('https://')" :href="arcDisclosure.source" target="_blank" rel="noopener noreferrer" class="text-xs text-accent hover:underline">业绩演示 ↗</a>
            </div>
            <dl class="grid grid-cols-3 gap-3 text-xs tnum">
              <div><dt class="text-text-3">链上资产</dt><dd class="mt-0.5 text-sm font-semibold">{{ arcDisclosure.assets_b != null ? fmtNum(arcDisclosure.assets_b * 10, 1) + ' 亿美元' : '—' }}</dd></div>
              <div><dt class="text-text-3">USDC 交易量</dt><dd class="mt-0.5 text-sm font-semibold">{{ arcDisclosure.usdc_volume_min_b != null ? arcDisclosure.usdc_volume_min_b * 10 + '+ 亿美元' : '—' }}</dd></div>
              <div><dt class="text-text-3">日交易笔数</dt><dd class="mt-0.5 text-sm font-semibold">{{ arcDisclosure.daily_transactions_approx != null ? '约 ' + arcDisclosure.daily_transactions_approx.toLocaleString('zh-CN') : '—' }}</dd></div>
            </dl>
          </div>
          <div v-if="arcRwa" class="rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-4">
            <div>
              <h3 class="text-sm font-semibold text-text">Arc 非稳定币 RWA（{{ arcRwa.scope === 'provider_sample' ? '数据商样本' : '已核合约' }}）</h3>
              <p class="mt-1 text-xs text-text-3">{{ arcRwa.as_of }} · {{ arcRwa.coverage }}</p>
            </div>
            <div class="text-right shrink-0">
              <div class="text-xl font-bold text-text tnum">{{ fmtNum(arcRwa.balance_m * 100, 1) }} <span class="text-xs font-normal text-text-3">万美元</span></div>
              <a v-if="arcRwa.source.startsWith('https://')" :href="arcRwa.source" target="_blank" rel="noopener noreferrer" class="text-xs text-accent hover:underline">来源 ↗</a>
            </div>
          </div>
        </div>

        <!-- 机构进展证据 -->
        <section v-if="institutionEvidence.length" class="card-elevated rounded-xl border border-border bg-card p-5">
          <div class="flex items-baseline justify-between gap-2 pb-3 mb-2 border-b border-border-subtle">
            <h2 class="font-editorial text-base font-semibold text-text">机构商用与试点进展</h2>
            <a v-if="filingBreakdownSource" :href="filingBreakdownSource" target="_blank" rel="noopener noreferrer" class="text-xs text-accent hover:underline">10-Q 收入拆解附注 ↗</a>
          </div>
          <ul class="divide-y divide-border-subtle">
            <li v-for="row in institutionEvidence" :key="`${row.institution}:${row.as_of}:${row.product}`" class="py-3 grid gap-1.5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-4">
              <div>
                <div class="text-sm font-semibold text-text">{{ row.institution }} <span class="ml-1 text-xs font-normal text-text-3">{{ row.product }}</span></div>
                <div class="mt-0.5 text-xs text-text-3 tnum">{{ row.stage }} · {{ row.as_of }}</div>
              </div>
              <div class="text-xs leading-relaxed text-text-2">
                {{ row.evidence }}
                <a v-if="row.source.startsWith('https://')" :href="row.source" target="_blank" rel="noopener noreferrer" class="ml-1 whitespace-nowrap text-accent underline">{{ row.source_label }} ↗</a>
              </div>
            </li>
          </ul>
        </section>

        <!-- 待披露追踪清单（替代空大卡） -->
        <section v-if="pendingDisclosures.length" class="card-elevated rounded-xl border border-border bg-card p-5">
          <h2 class="font-editorial text-base font-semibold text-text pb-3 mb-2 border-b border-border-subtle">第二曲线待披露核验清单</h2>
          <table class="w-full text-xs">
            <thead>
              <tr class="border-b border-border text-text-3 text-left">
                <th class="py-2 pr-4 font-medium">追踪指标</th>
                <th class="py-2 pr-4 font-medium">当前状态</th>
                <th class="py-2 font-medium">下一季核验条件</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-border-subtle">
              <tr v-for="item in pendingDisclosures" :key="item.name" class="hover:bg-hover-wash transition-colors">
                <td class="py-2.5 pr-4 font-medium text-text whitespace-nowrap">{{ item.name }}</td>
                <td class="py-2.5 pr-4 text-text-3">{{ item.status }}</td>
                <td class="py-2.5 text-text-2">{{ item.nextCheck }}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>

      <!-- ── TAB 4: 里程碑、告警与日志 ──────────────────────────────────── -->
      <div v-else key="events" class="space-y-5">
        <section class="card-elevated rounded-xl border border-border bg-card p-5">
          <h2 class="font-editorial text-base font-semibold text-text pb-3 mb-3 border-b border-border-subtle">告警规则状态 · {{ triggeredRules.length }} 条触发</h2>
          <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-3">
            <div v-for="r in rules" :key="r.rule"
              class="px-3.5 py-3 rounded-xl border bg-surface/70 flex flex-col gap-1.5"
              :class="LEVEL_STYLE[r.level]?.ring ?? 'border-border'">
              <div class="flex items-center justify-between gap-2">
                <span class="px-1.5 py-0.5 rounded text-[10px] font-medium" :class="LEVEL_STYLE[r.level]?.badge ?? 'bg-card text-text-3'">
                  {{ LEVEL_STYLE[r.level]?.label ?? r.level }}
                </span>
                <span class="px-2 py-0.5 rounded-full text-[10px] font-medium" :class="r.status === 'triggered' ? LEVEL_STYLE[r.level]?.badge : STATUS_LABEL[r.status]?.cls">
                  {{ STATUS_LABEL[r.status]?.text ?? r.status }}
                </span>
              </div>
              <div class="text-xs font-medium text-text leading-snug">{{ r.description }}</div>
              <div class="text-[11px] text-text-3 leading-snug">{{ r.message || '—' }}</div>
              <div class="text-[10px] text-text-4 mt-auto pt-1 tnum">{{ fmtTs(r.ts) }}</div>
            </div>
          </div>
        </section>

        <section class="card-elevated rounded-xl border border-border bg-card p-5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border-subtle">
            <div>
              <h2 class="font-editorial text-base font-semibold text-text">监管、商用与财报里程碑</h2>
              <p class="text-[11px] text-text-3">更新于 {{ eventsUpdatedAt ?? '—' }}</p>
            </div>
            <div class="flex items-center rounded-lg border border-border p-0.5 text-[11px]" role="group" aria-label="事件分类过滤">
              <button v-for="[k, lbl] in ([['all','全部'], ['regulatory','监管'], ['commercial','商用与合作'], ['macro','财报与宏观']] as const)" :key="k" type="button"
                class="rounded px-2.5 py-1 transition-colors" :class="eventFilter === k ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text'"
                @click="eventFilter = k">{{ lbl }}</button>
            </div>
          </div>
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div v-for="ev in visibleEvents" :key="`${ev.date}:${ev.title}`"
              class="flex gap-3 px-3.5 py-3 rounded-xl border border-border bg-surface/60">
              <div class="shrink-0 w-[82px]">
                <time class="block text-xs font-semibold text-text tnum" :datetime="ev.date">{{ ev.date }}</time>
                <span class="inline-block mt-1 px-1.5 py-0.5 rounded text-[10px]" :class="CATEGORY_CLS[ev.category] ?? 'bg-card text-text-3 border border-border'">{{ ev.category }}</span>
              </div>
              <div class="min-w-0">
                <div class="text-[13px] font-medium text-text">
                  {{ ev.title }}
                  <span class="ml-1.5 text-xs" :class="EVENT_STATUS_CLS[ev.status] ?? 'text-text-3'">{{ ev.status }}</span>
                </div>
                <div class="text-xs text-text-3 mt-1 leading-relaxed">{{ ev.detail }}</div>
                <a v-if="ev.source.startsWith('https://')" :href="ev.source" target="_blank" rel="noopener noreferrer" class="inline-block mt-1 text-xs text-accent underline">来源 ↗</a>
              </div>
            </div>
          </div>
          <button v-if="filteredEvents.length > 12" type="button" class="text-xs text-accent hover:underline" @click="eventsExpanded = !eventsExpanded">
            {{ eventsExpanded ? '收起早期事件' : `查看全部 ${filteredEvents.length} 条事件` }}
          </button>
        </section>

        <section class="card-elevated bg-card border border-border rounded-xl p-5">
          <button class="w-full flex items-center justify-between gap-2 text-left" @click="logsOpen = !logsOpen" :aria-expanded="logsOpen">
            <h3 class="text-sm font-semibold text-text">
              采集与告警日志
              <span class="text-text-3 text-xs font-normal ml-2">{{ logs.length }} 条 · 最近 {{ logs.length ? fmtTs(logs[0].ts) : '—' }}</span>
            </h3>
            <span class="text-text-3 text-xs shrink-0">{{ logsOpen ? '收起 ▲' : '展开 ▼' }}</span>
          </button>
          <div v-if="logsOpen" class="mt-3 overflow-x-auto">
            <table class="w-full text-xs tnum">
              <thead>
                <tr class="text-left text-text-3 border-b border-border">
                  <th class="py-1.5 pr-3 font-medium">时间 (UTC)</th><th class="py-1.5 pr-3 font-medium">来源</th>
                  <th class="py-1.5 pr-3 font-medium">状态</th><th class="py-1.5 pr-3 font-medium">信息</th>
                  <th class="py-1.5 font-medium text-right">耗时</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(l, i) in logs" :key="i" class="border-b border-border-subtle last:border-0 hover:bg-hover-wash transition-colors">
                  <td class="py-2 pr-3 text-text-3 whitespace-nowrap">{{ fmtTs(l.ts) }}</td>
                  <td class="py-2 pr-3 text-text-2 font-mono text-[11px]">{{ l.source }}</td>
                  <td class="py-2 pr-3"><span class="px-1.5 py-0.5 rounded text-[10px] font-medium" :class="l.status === 'ok' ? 'bg-up-soft text-up' : l.status === 'error' ? 'bg-down-soft text-down' : 'bg-warn-soft text-warn'">{{ l.status }}</span></td>
                  <td class="py-2 pr-3 text-text-2 max-w-[420px] truncate" :title="l.message">{{ l.message }}</td>
                  <td class="py-2 text-right text-text-3">{{ l.duration_ms >= 0 ? l.duration_ms + 'ms' : '' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
      </Transition>
    </PageState>
  </div>
</template>
