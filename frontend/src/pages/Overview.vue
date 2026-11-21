<script setup lang="ts">
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import MetricTile, { type TileDelta } from '@/components/layout/MetricTile.vue'
import CommentaryCard from '@/components/layout/CommentaryCard.vue'
import PageState from '@/components/layout/PageState.vue'
import ChartTip from '@/components/controls/ChartTip.vue'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { MacroScoreAxis, MacroScoreComponent, SignalHistoryRow, SignalSummary } from '@/api/types'
import { fmt, signed } from './macroEvidence'

type Rec = Record<string, string | number | null>
const filters = useFiltersStore()
const refresh = useRefreshStore()

const KPI_COLS = 'date,m2_yoy,cpi_yoy,pmi_official,pmi_caixin,m2_m1_spread,m0_yoy'

const { state, data, error, retry, loading } = useAsyncData(async (signal) => {
  const st = filters.start ?? undefined, en = filters.end ?? undefined
  const [kpi, s, h] = await Promise.allSettled([
    api.getDerivedMonthly(st, en, KPI_COLS, undefined, { signal }),
    api.getSignals({ signal }),
    api.getSignalHistory(undefined, { signal }),
  ])
  if (s.status === 'rejected' && kpi.status === 'rejected' && h.status === 'rejected') throw s.reason
  return {
    kpi: kpi.status === 'fulfilled' ? kpi.value.records.slice().reverse() as Rec[] : [],
    signals: s.status === 'fulfilled' ? s.value as SignalSummary : null,
    history: h.status === 'fulfilled' ? h.value.items as SignalHistoryRow[] : [],
    unavailable: [kpi.status === 'rejected' && '关键指标', s.status === 'rejected' && '当前评分', h.status === 'rejected' && '历史快照'].filter(Boolean),
  }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const kpiDm = computed<Rec[]>(() => data.value?.kpi ?? [])
const signals = computed<SignalSummary | null>(() => data.value?.signals ?? null)
const history = computed<SignalHistoryRow[]>(() => data.value?.history ?? [])
const isEmpty = computed(() => !data.value?.unavailable.length && !kpiDm.value.length && !signals.value && !history.value.length)
const onlyFlips = ref(false)
const showRuns = ref(false)
const showAllHistory = ref(false)
const activeAxis = ref<string | null>(null)
const showAllParts = ref(false)

const dataAsOf = computed(() => {
  let best: string | null = null
  for (const t of tiles) {
    for (const r of kpiDm.value) {
      if (typeof r[t.col] === 'number' && typeof r.date === 'string') {
        if (!best || r.date > best) best = r.date
        break
      }
    }
  }
  return best ? best.slice(0, 7) : null
})

function latestWithDelta(col: string, suffix: string): { value: number | null; period: string | null; delta: TileDelta | null } {
  let latest: { value: number; period: string } | null = null
  let prev: { value: number; period: string } | null = null
  for (const r of kpiDm.value) {
    const v = r[col]
    if (typeof v !== 'number' || typeof r.date !== 'string') continue
    const observation = { value: v, period: r.date.slice(0, 7) }
    if (latest === null) latest = observation
    else { prev = observation; break }
  }
  if (latest === null || prev === null) return { value: latest?.value ?? null, period: latest?.period ?? null, delta: null }
  const d = latest.value - prev.value
  const label = `较 ${prev.period}`
  if (Math.abs(d) < 1e-9) return { ...latest, delta: { text: `${label} 持平`, dir: 'flat' } }
  const differenceUnit = suffix === '%' || suffix === 'pp' ? 'pp' : ' 点'
  return { ...latest, delta: { text: `${label} ${d > 0 ? '+' : ''}${d.toFixed(1)}${differenceUnit}`, dir: d > 0 ? 'up' : 'down' } }
}

const FRAMEWORKS = ['merrill', 'credit', 'inventory', 'debt'] as const
type Fw = typeof FRAMEWORKS[number]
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

const macro = computed(() => signals.value?.macro_score ?? null)
const macroScore = computed(() => macro.value?.score ?? null)
const scoreTone = computed(() => {
  const s = macroScore.value
  if (s == null) return 'text-text'
  return s >= 55 ? 'text-up' : s <= 45 ? 'text-down' : 'text-text'
})
const scorePos = computed(() => macroScore.value ?? 50)
const macroComponents = computed(() =>
  Object.values(macro.value?.components ?? {}).sort((a, b) => b.weight - a.weight),
)
const macroAxes = computed<MacroScoreAxis[]>(() => {
  const axes = Object.values(macro.value?.axes ?? {})
  if (axes.length) return axes
  return []
})
const COMPONENT_TIPS: Record<string, string> = {
  growth: '融合官方制造/非制造 PMI（锚定 Sigmoid）、工业增加值/社零/调查失业率（60月因果滚动稳健Z）及 GDP 相对趋势。',
  housing: '新房与二手房环比 12 月均值（平滑 Sigmoid）及 10 城样本上涨城市占比，衡量房价动能与广度。',
  credit: 'M2 信贷脉冲、M2−M1 剪刀差（中性归正至 +2pp）、12 个月社融与新增贷款同比及实际利率（反向稳健Z）。',
  fiscal: '最近共同月份的财政支出累计同比减收入累计同比（平滑 Sigmoid）。',
  external: '近三月出口同比均值与美国 ISM 制造业 PMI，采用平滑 Sigmoid 避免极端值硬截断。',
  price: 'CPI 同比与 PPI 同比的方向性温度映射，区分通缩偏冷与温和/过热通胀。',
}
function componentTip(c: MacroScoreComponent) {
  const parts = c.parts.map(p => `${p.label} ${Math.round(p.weight * 100)}%`).join('；')
  return `${COMPONENT_TIPS[c.key] ?? c.label}\n\n总权重 ${Math.round(c.weight * 100)}%；子项：${parts}。50 为中性，贡献 =（维度分 − 50）× 有效权重。`
}
function componentComparison(c: MacroScoreComponent) {
  const previous = macro.value?.comparison
  if (!previous) return ''
  const row = previous.components[c.key]
  if (!row) return `与 ${previous.period} 无可比记录`
  return `较 ${previous.period}：${fmt(row.previous_score)} → ${fmt(c.score!)}（${signed(row.score_change)}）；贡献 ${signed(row.contribution_change)}`
}
const evidence = computed(() => {
  if (macroScore.value == null) return '尚无可用于判断的维度'
  const ranked = macroComponents.value.filter(c => c.contribution != null)
    .sort((a, b) => b.contribution! - a.contribution!)
  const support = ranked.find(c => c.score! > 52)
  const drags = ranked.filter(c => c.score! < 48).reverse().slice(0, 2)
  const clauses = [support ? `${support.label}支撑` : '', drags.length ? `${drags.map(c => c.label).join('、')}偏弱` : '']
  return clauses.filter(Boolean).join('，') || '各维度均在中性附近'
})
const componentTone = (score: number | null) =>
  score == null ? 'text-text-4' : score >= 55 ? 'text-up' : score <= 45 ? 'text-down' : 'text-text-2'

const expandedComponents = computed(() => {
  if (showAllParts.value) return macroComponents.value
  if (!activeAxis.value) return []
  const ax = macro.value?.axes?.[activeAxis.value]
  if (!ax) return []
  return ax.component_keys.map(k => macro.value?.components[k]).filter((x): x is MacroScoreComponent => !!x)
})

const fwChips = computed(() => {
  const s = signals.value
  if (!s) return []
  return FRAMEWORKS.map((k) => {
    const f = s[k] as { phase?: string } | undefined
    const ph = f?.phase ?? ''
    return { key: k, label: FW[k], to: FW_ROUTES[k], phaseZh: phaseLabel(ph), color: phaseColor(ph) }
  })
})

const monthlyHistory = computed(() => {
  const groups = new Map<string, SignalHistoryRow>()
  for (const row of history.value) {
    const key = `${row.data_as_of?.slice(0, 7) ?? row.ts}:${row.score_version}`
    const group = groups.get(key)
    if (!group || row.ts > group.ts) groups.set(key, row)
  }
  return [...groups.values()].sort((a, b) => (b.data_as_of ?? '').localeCompare(a.data_as_of ?? ''))
})
const allHistoryRows = computed(() => {
  if (showRuns.value) return history.value.filter(r => !onlyFlips.value || r.flips.length)
  const groups = monthlyHistory.value
  const rows = groups.map((row, i) => {
    const previous = groups.slice(i + 1).find(r => r.score_version === row.score_version && r.data_as_of && row.data_as_of && row.data_as_of < row.data_as_of)
    return { ...row, flips: !previous ? [] : FRAMEWORKS.filter(k => row[k] != null && previous[k] != null && row[k] !== previous[k])
      .map(k => ({ framework: k, prev: previous[k], curr: row[k] })) }
  })
  return rows.filter(r => !onlyFlips.value || r.flips.length)
})
const historyRows = computed(() => showAllHistory.value ? allHistoryRows.value : allHistoryRows.value.slice(0, 10))
const isFlipped = (r: SignalHistoryRow, f: Fw) => r.flips.some(fl => fl.framework === f)
const historyScore = (r: SignalHistoryRow) => r.macro_score != null ? r.macro_score.toFixed(1) : '—'
const rowAria = (r: SignalHistoryRow) => `${r.data_as_of ?? '观测月未知'} 扩张度 ${historyScore(r)}；记录于 ${r.ts}`
const historyTip = '默认按观测月与模型版本去重展示最近快照；不同版本的历史评分不跨版比较。'

const tiles = [
  { label: 'M2 同比', col: 'm2_yoy', suffix: '%', to: '/credit-cycle', tip: '广义货币供应量 M2 同比增速（money_supply.m2_yoy）。' },
  { label: 'CPI 同比', col: 'cpi_yoy', suffix: '%', to: '/merrill-clock', tip: '居民消费价格指数同比，2% 为美林模型通胀分界。' },
  { label: 'PMI 官方', col: 'pmi_official', to: '/inventory-cycle', tip: '国家统计局制造业采购经理指数，50 为荣枯线。' },
  { label: 'RatingDog PMI', col: 'pmi_caixin', to: '/inventory-cycle', tip: 'RatingDog / S&P Global 制造业 PMI（原财新），50 为荣枯线。' },
  { label: 'M2-M1 剪刀差', col: 'm2_m1_spread', suffix: 'pp', to: '/credit-cycle', tip: 'M2 同比减 M1 同比，衡量企业活期存款与资金活化程度。' },
  { label: 'M0 同比', col: 'm0_yoy', suffix: '%', to: '/credit-cycle', tip: '流通中现金 M0 同比增速。' },
]

const signalTip = `macro-expansion-v3（50=中性）：按「国内实体活动 65%（实体 53% + 地产 12%）/ 政策与信用动能 20%（信用 14% + 财政 6%）/ 外需与价格环境 15%（外需 10% + 价格 5%）」加权。\n\n采用平滑 Sigmoid 与 60 个月因果滚动稳健 Z-score，避免极端值截断主导总分。`

const kpiComputed = computed(() => new Map(tiles.map((t) => [t.col, latestWithDelta(t.col, t.suffix ?? '')])))

const lagNum = (k: string): number | null => {
  const v = (signals.value?.cross_lags as Record<string, unknown> | undefined)?.[k]
  return typeof v === 'number' ? v : null
}
const fmtLag = (k: string) => lagNum(k) ?? '—'
const fmtCorr = (k: string) => lagNum(k) !== null ? lagNum(k)!.toFixed(2) : '—'
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">综合概览</h1>
      <div v-if="macro?.as_of || dataAsOf" class="text-xs text-text-3 tnum">
        基准月 {{ macro?.as_of?.slice(0, 7) ?? dataAsOf }}
      </div>
    </header>

    <PageState
      :state="state"
      :error="error"
      :has-data="data != null"
      :empty="isEmpty"
      empty-title="数据库暂无宏观数据"
      empty-hint="后端已连接，但尚无宏观记录。点击顶部「刷新数据」执行一次采集。"
      min-height="320px"
      @retry="retry"
    >
      <div class="space-y-5">
        <p v-if="data?.unavailable.length" role="status" class="text-sm text-warn">
          {{ data.unavailable.join('、') }}暂时未读到，其余数据正常展示。
          <button class="underline" @click="retry">重试</button>
        </p>

        <!-- 宏观扩张度 Hero：编辑部研报导语 + 无嵌套三轴拆分 -->
        <section class="card-elevated relative overflow-hidden bg-card border border-border rounded-xl px-6 py-5 space-y-5">
          <div class="flex flex-wrap items-center gap-x-10 gap-y-4">
            <div class="min-w-[260px]">
              <h2 class="font-editorial text-xl sm:text-[22px] font-bold text-text">宏观状态：{{ macro?.label ?? '数据不足' }}</h2>
              <p v-if="macroScore != null" class="mt-1 text-sm text-text-2">{{ evidence }} · {{ macro?.structure }}</p>
              <div class="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <div class="flex items-baseline gap-1.5">
                  <span class="text-xs text-text-3">扩张总分<ChartTip :text="signalTip" /></span>
                  <strong class="text-3xl tnum font-extrabold" :class="scoreTone">{{ macroScore == null ? '—' : macroScore.toFixed(1) }}</strong>
                  <span class="text-xs text-text-3">/100</span>
                </div>
                <span v-if="macro?.comparison" class="text-xs text-text-2 tnum">
                  较 {{ macro.comparison.period }}（{{ macro.comparison.score.toFixed(1) }}）
                  <b :class="macro.comparison.change > 0 ? 'text-up' : macro.comparison.change < 0 ? 'text-down' : 'text-text-3'">
                    {{ macro.comparison.change === 0 ? '持平' : (macro.comparison.change > 0 ? '+' : '') + macro.comparison.change.toFixed(1) }}
                  </b>
                </span>
              </div>
              <div v-if="macro" class="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
                <span>数据完备 <b class="text-text-2 tnum">{{ (macro.data_reliability ?? macro.confidence).toFixed(1) }}%</b><ChartTip :text="`仅衡量底层指标覆盖（${macro.coverage}%）与期次新鲜度（${macro.freshness}%），不受经济结构分化影响。`" label="数据完备度说明" /></span>
                <span>结构分化 <b class="text-text-2 tnum">{{ (macro.divergence ?? (100 - macro.agreement)).toFixed(1) }}%</b><ChartTip text="跨维度加权离散度折算，越高说明实体、政策与外需之间的冷暖劈叉越明显。" label="结构分化度说明" /></span>
                <span>价格象限 <b class="text-text-2">{{ macro.price_regime ?? '未知' }}</b></span>
                <span v-if="macro.pressure != null">综合压力 <b class="text-text-2 tnum">{{ macro.pressure.toFixed(1) }}</b></span>
              </div>
            </div>

            <div v-if="macroScore != null" class="w-full sm:w-auto sm:flex-1 sm:min-w-[240px] max-w-md" aria-hidden="true">
              <div class="signal-track relative h-2 rounded-full">
                <span class="signal-tick absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-3" />
                <span
                  class="signal-marker absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-2 border-bg transition-all duration-300"
                  :class="(macroScore ?? 50) >= 55 ? 'bg-up text-up' : (macroScore ?? 50) <= 45 ? 'bg-down text-down' : 'bg-text-2 text-text-2'"
                  :style="{ left: scorePos + '%' }"
                />
              </div>
              <div class="flex justify-between mt-1.5 text-[10px] tnum text-text-4">
                <span>0 收缩</span><span>50 中性</span><span>100 扩张</span>
              </div>
            </div>
          </div>

          <!-- 无套框三轴编辑部条带（极细竖向分隔线 + 点击展开下钻） -->
          <div v-if="macroAxes.length" class="grid grid-cols-1 md:grid-cols-3 border-t border-border-subtle pt-4 divide-y md:divide-y-0 md:divide-x divide-border-subtle">
            <div
              v-for="ax in macroAxes"
              :key="ax.key"
              class="py-3 first:pt-0 last:pb-0 md:py-0.5 md:px-5 md:first:pl-0 md:last:pr-0 transition-colors"
            >
              <button
                type="button"
                class="w-full text-left group rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-hover-wash transition-colors"
                :aria-expanded="activeAxis === ax.key"
                @click="activeAxis = activeAxis === ax.key ? null : ax.key; showAllParts = false"
              >
                <div class="flex items-baseline justify-between gap-2">
                  <span class="text-sm font-semibold transition-colors" :class="activeAxis === ax.key ? 'text-accent' : 'text-text group-hover:text-accent'">{{ ax.label }}</span>
                  <span class="text-[11px] text-text-3">{{ ax.role }}</span>
                </div>
                <div class="mt-1.5 flex items-baseline gap-2.5 tnum">
                  <span class="text-xl font-bold" :class="componentTone(ax.score)">{{ ax.score == null ? '—' : ax.score.toFixed(1) }}</span>
                  <span class="text-xs text-text-3">权重 {{ Math.round(ax.weight * 100) }}%</span>
                  <span class="text-xs font-medium" :class="(ax.contribution ?? 0) >= 0 ? 'text-up' : 'text-down'">
                    {{ ax.contribution == null ? '—' : (ax.contribution > 0 ? '+' : '') + ax.contribution.toFixed(2) + ' 分' }}
                  </span>
                </div>
              </button>

              <!-- 旗下子维度直达列表 -->
              <div class="mt-3 space-y-1.5 border-t border-border-subtle pt-2.5">
                <div
                  v-for="ck in ax.component_keys"
                  :key="ck"
                  class="flex items-center justify-between gap-2 text-xs"
                >
                  <template v-if="macro?.components[ck]">
                    <span class="inline-flex items-center text-text-2 min-w-0">
                      <span class="truncate">{{ macro.components[ck].label }}</span>
                      <span class="ml-1 text-[10px] text-text-3 tnum">{{ Math.round(macro.components[ck].weight * 100) }}%</span>
                      <ChartTip :text="componentTip(macro.components[ck])" :label="`${macro.components[ck].label}说明`" />
                    </span>
                    <span class="flex items-center gap-2 shrink-0 tnum">
                      <span class="font-semibold" :class="componentTone(macro.components[ck].score)">
                        {{ macro.components[ck].score == null ? '—' : macro.components[ck].score!.toFixed(1) }}
                      </span>
                      <RouterLink
                        :to="COMP_ROUTES[ck] || '/overview'"
                        class="rounded px-1.5 py-0.5 text-[11px] text-text-3 hover:text-accent hover:bg-hover-wash transition-colors"
                        :aria-label="`进入${macro.components[ck].label}详情`"
                      >详情 →</RouterLink>
                    </span>
                  </template>
                </div>
              </div>
            </div>
          </div>

          <!-- 底层指标下钻详情 -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs">
            <button
              type="button"
              class="font-medium text-text-2 hover:text-accent transition-colors"
              :aria-expanded="showAllParts || activeAxis !== null"
              @click="showAllParts = !showAllParts; if (!showAllParts) activeAxis = null"
            >
              {{ showAllParts ? '收起底层指标明细 ▲' : activeAxis ? '展开全部六个维度明细 ▼' : '查看全部底层指标、权重与观测期 ▼' }}
            </button>
            <span v-if="activeAxis && !showAllParts" class="text-text-3">
              当前仅展开「{{ macro?.axes?.[activeAxis]?.label }}」 · <button type="button" class="underline hover:text-text" @click="activeAxis = null">收起</button>
            </span>
          </div>

          <div v-if="expandedComponents.length" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 text-xs text-text-2">
            <div v-for="c in expandedComponents" :key="c.key" class="rounded-lg border border-border-subtle bg-surface/65 p-3">
              <div class="flex items-center justify-between gap-2 mb-1.5">
                <b class="text-text">{{ c.label }} · {{ c.score == null ? '—' : c.score.toFixed(1) }}</b>
                <RouterLink :to="COMP_ROUTES[c.key] || '/overview'" class="text-accent hover:underline">查看图表 →</RouterLink>
              </div>
              <p v-if="macro?.comparison" class="mb-1.5 text-[11px] text-text-3">{{ componentComparison(c) }}</p>
              <ul class="space-y-1">
                <li v-for="p in c.parts" :key="p.name" class="flex items-baseline justify-between gap-2">
                  <span class="text-text-3">{{ p.label }} ({{ Math.round(p.weight * 100) }}%)</span>
                  <span class="tnum text-right">
                    <template v-if="p.value == null || p.score == null">缺值</template>
                    <template v-else>{{ p.value }}{{ p.unit }} → <b>{{ p.score }}</b> <span class="text-text-4">{{ p.as_of?.slice(0, 7) }}</span></template>
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <!-- 四大周期相位直达药丸 -->
          <div v-if="fwChips.length" class="flex flex-wrap items-center gap-2 pt-1">
            <RouterLink
              v-for="c in fwChips" :key="c.key" :to="c.to"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border bg-surface text-[11px] text-text-2 hover:border-accent hover:text-text transition-colors"
            >
              <span class="w-1.5 h-1.5 rounded-full" :style="{ background: c.color }" />
              {{ c.label }} <span class="text-text font-medium">{{ c.phaseZh }}</span>
              <span class="text-text-4">→</span>
            </RouterLink>
          </div>
          <div v-if="macro?.warnings.length" class="text-[11px] text-warn">
            {{ macro.warnings.join('；') }}
          </div>
        </section>

        <!-- KPI 网格：可直达对应周期页 -->
        <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <MetricTile
            v-for="t in tiles" :key="t.col" :label="t.label"
            :value="kpiComputed.get(t.col)?.value ?? null"
            :suffix="t.suffix" :tip="t.tip" :to="t.to"
            :period="kpiComputed.get(t.col)?.period"
            :deltas="kpiComputed.get(t.col)?.delta ? [kpiComputed.get(t.col)!.delta!] : []"
          />
        </div>

        <CommentaryCard />

        <div v-if="signals?.cross_lags" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div class="card-elevated px-4 py-3 rounded-xl bg-card border border-border flex items-baseline justify-between gap-3">
            <span class="text-xs font-medium text-text-2">M1 → PPI 样本内最大相关滞后</span>
            <span class="text-sm text-text tnum"><b>{{ fmtLag('m1_ppi_best_lag') }}</b> 个月 <span class="text-xs text-text-3 ml-1">r={{ fmtCorr('m1_ppi_max_corr') }}</span></span>
          </div>
          <div class="card-elevated px-4 py-3 rounded-xl bg-card border border-border flex items-baseline justify-between gap-3">
            <span class="text-xs font-medium text-text-2">剪刀差 → CPI 样本内最大相关滞后</span>
            <span class="text-sm text-text tnum"><b>{{ fmtLag('spread_cpi_best_lag') }}</b> 个月 <span class="text-xs text-text-3 ml-1">r={{ fmtCorr('spread_cpi_max_corr') }}</span></span>
          </div>
        </div>

        <section class="card-elevated bg-card border border-border rounded-xl p-5">
          <div class="flex flex-wrap items-center justify-between gap-3 pb-3 mb-3 border-b border-border-subtle">
            <h3 class="font-editorial text-[15px] font-semibold text-text">信号与相位历史<ChartTip :text="historyTip" /></h3>
            <div class="flex flex-wrap items-center gap-4 text-xs text-text-2">
              <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="showRuns" type="checkbox" class="accent-warn"> 逐次刷新</label>
              <label class="flex items-center gap-1.5 cursor-pointer"><input v-model="onlyFlips" type="checkbox" class="accent-warn"> 仅看翻转</label>
            </div>
          </div>
          <ol role="list" class="space-y-1">
            <li v-for="r in historyRows" :key="r.ts"
                class="grid grid-cols-[auto_1fr] sm:grid-cols-[5.5rem_2.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-2.5 py-1.5 rounded-lg transition-colors"
                :class="r.flips.length ? 'bg-warn-soft border border-warn/40' : 'hover:bg-hover-wash'"
                :tabindex="r.flips.length ? 0 : undefined"
                :aria-label="rowAria(r)">
              <span class="text-xs text-text-3 tnum">{{ r.data_as_of?.slice(0, 7) ?? '未知' }}
                <small class="block text-[10px]">{{ r.score_version?.replace('macro-expansion-', '') ?? '旧版' }}</small>
                <small v-if="showRuns" class="block text-[10px]">{{ r.ts.replace('T', ' ') }}</small>
              </span>
              <span class="text-xs font-bold text-right sm:text-center tnum"
                    :class="r.macro_score != null && r.macro_score >= 55 ? 'text-up' : r.macro_score != null && r.macro_score <= 45 ? 'text-down' : 'text-text-2'">
                {{ historyScore(r) }}
              </span>
              <span class="col-span-2 sm:col-span-1 flex flex-wrap gap-1">
                <span v-for="f in FRAMEWORKS" :key="f"
                      class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border bg-surface text-[11px] text-text-2"
                      :class="isFlipped(r, f) ? 'border-warn text-text' : 'border-border'">
                  <span class="w-1.5 h-1.5 rounded-full" :style="{ background: phaseColor(r[f]) }" />
                  {{ FW[f] }}·{{ phaseLabel(r[f]) }}
                </span>
              </span>
            </li>
          </ol>
          <button
            v-if="allHistoryRows.length > 10"
            type="button"
            class="mt-3 text-xs text-accent hover:underline"
            @click="showAllHistory = !showAllHistory"
          >{{ showAllHistory ? '收起历史' : `查看全部（共 ${allHistoryRows.length} 条）` }}</button>
          <p v-if="!loading && !historyRows.length && !data?.unavailable.includes('历史快照')" class="text-xs text-text-3">
            {{ history.length ? '暂无翻转行——取消「仅看翻转」可查看全部快照。' : '暂无历史快照——每次成功刷新后记录一条。' }}
          </p>
        </section>
      </div>
    </PageState>
  </div>
</template>

<style scoped>
.signal-track {
  background-image: linear-gradient(
    to right,
    color-mix(in srgb, var(--down) 26%, transparent),
    color-mix(in srgb, var(--text-4) 14%, transparent),
    color-mix(in srgb, var(--up) 26%, transparent)
  );
}
.signal-tick {
  background: color-mix(in srgb, var(--text-4) 55%, transparent);
}
.signal-marker {
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.18),
    0 0 0 4px color-mix(in srgb, currentColor 22%, transparent);
}
</style>
