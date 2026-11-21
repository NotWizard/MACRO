<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { ComputePanel, ComputeEntity, ComputeMetric, ComputeSeries, ComputeInterpretation } from '@/api/compute'
import EChart from '@/components/charts/EChart.vue'
import ChartTip from '@/components/controls/ChartTip.vue'
import { compareOption, computeOption, formatCompute, preferredSeries } from '@/components/charts/computeOptions'
import { themedOption } from '@/composables/useThemedOption'

const props = defineProps<{
  panel: ComputePanel
  entities: Record<string, ComputeEntity>
  metrics: Record<string, ComputeMetric>
  analysis?: ComputeInterpretation
  analysisStale?: boolean
}>()
const emit = defineEmits<{ source: [series: ComputeSeries] }>()
const company = defineModel<string>('company')
const chartChoice = defineModel<string>('chartChoice')

const isRental = computed(() => props.panel.id === 'rental')
const primaryChart = computed(() => ['manufacturing', 'demand'].includes(props.panel.id) ? props.panel.charts[0]?.[0] : undefined)
const capexMetrics = new Set(['cash_capex', 'reported_capex', 'finance_lease_additions', 'finance_lease_principal'])

const viewMode = ref<'single' | 'compare'>('single')
const selectedCompareMetric = ref('')
const selectedCompareCurrency = ref<string | null>(null)
const compareChosen = ref<string[]>([])

const companyRail = ref<HTMLElement>()
const companyDetails = ref<HTMLDetailsElement>()
const featuredIds = ['DELL', 'HPE', 'TW6669', 'TW2382', 'TW2317', 'TW3231', 'TSM', 'SKHYNIX', 'AVGO', 'MU']

const watchedMetrics = computed(() => new Set(props.panel.charts.flatMap(([, metrics]) => metrics)))

const trends = computed(() =>
  preferredSeries(
    props.panel.series.filter(s =>
      s.kind === 'actual'
      && watchedMetrics.value.has(s.metric)
      && (props.panel.id !== 'demand' || !capexMetrics.has(s.metric) || s.frequency === 'quarterly'),
    ),
  ).filter(s => s.points.length >= 2),
)

const available = computed(() => new Set(trends.value.map(s => s.entity)))
const selected = computed(() =>
  company.value && available.value.has(company.value)
    ? company.value
    : props.panel.entities.find(e => available.value.has(e)) ?? '',
)

const pilot = computed(() => props.panel.eps_pilot?.[selected.value])
const valuation = computed(() => !isRental.value ? props.panel.valuation?.[selected.value] : undefined)
const isDeployment = computed(() => props.panel.id === 'power' && props.entities[selected.value]?.group === '部署')

const featuredAvailable = computed(() => {
  const base = props.panel.id === 'manufacturing'
    ? featuredIds.filter(e => props.panel.entities.includes(e))
    : props.panel.entities
  return base.filter(e => available.value.has(e))
})

const quickCompanies = computed(() =>
  selected.value && available.value.has(selected.value) && !featuredAvailable.value.includes(selected.value)
    ? [...featuredAvailable.value, selected.value]
    : featuredAvailable.value,
)

const moreAvailableCompanies = computed(() => {
  const byGroup = new Map<string, string[]>()
  for (const id of props.panel.entities) {
    if (!available.value.has(id) || featuredAvailable.value.includes(id)) continue
    const group = props.entities[id]?.group ?? '其他'
    const list = byGroup.get(group) ?? []
    list.push(id)
    byGroup.set(group, list)
  }
  return [...byGroup]
})

const pendingCompanies = computed(() =>
  props.panel.entities
    .filter(id => !available.value.has(id))
    .map(id => {
      const hasValuation = Boolean(props.panel.valuation?.[id])
      const hasSingleSeries = props.panel.series.some(s => s.entity === id && s.points.length > 0)
      return {
        id,
        name: props.entities[id]?.name ?? id,
        group: props.entities[id]?.group ?? '其他',
        status: hasValuation ? '已有日频估值，连续财报待补' : hasSingleSeries ? '仅单期快照（不足两期趋势）' : '暂无连续披露，待 Agent 补充',
      }
    }),
)

const leadMetric: Record<string, string> = { earnings: 'revenue_yoy', demand: 'cash_capex', manufacturing: 'monthly_revenue_3m_yoy', power: 'orders_yoy', quality: 'dio' }
const focusMetric = computed(() => isDeployment.value ? 'it_capacity_mw' : leadMetric[props.panel.id])

const rawSingleCharts = computed(() =>
  props.panel.charts.flatMap(([title, wanted]) => {
    const rows = trends.value
      .filter(s => (isRental.value ? /^(GETDEPLOYING|SEMIANALYSIS)_/.test(s.entity) : s.entity === selected.value) && wanted.includes(s.metric))
      .sort((a, b) =>
        isRental.value
          ? props.panel.entities.indexOf(a.entity) - props.panel.entities.indexOf(b.entity)
          : wanted.indexOf(a.metric) - wanted.indexOf(b.metric),
      )
    if (!rows.length && title !== primaryChart.value) return []
    const units = [...new Set(rows.map(s => s.unit + ':' + s.currency))].slice(0, 2)
    const chosen = rows.filter(s => units.includes(s.unit + ':' + s.currency))
    const readings = chosen.filter((s, i, list) =>
      s.frequency !== 'annual' && list.findIndex(x => isRental.value ? x.entity === s.entity : x.metric === s.metric) === i,
    ).slice(0, 4)
    return [{
      title: isDeployment.value && title === '设备交付' ? '公司收入' : title,
      rawTitle: title,
      series: chosen,
      readings,
    }]
  }),
)

const singleChartCards = themedOption(() =>
  rawSingleCharts.value.map(c => ({
    ...c,
    option: c.series.length ? computeOption(c.series, props.metrics) : null,
  })),
)

// Comparable metrics across multiple companies inside this panel
function pickEntitySeries(series: ComputeSeries[]): ComputeSeries {
  return series.slice().sort((a, b) => {
    const aScope = a.scope === 'consolidated' ? 0 : 1
    const bScope = b.scope === 'consolidated' ? 0 : 1
    if (aScope !== bScope) return aScope - bScope
    const aBasis = a.basis === 'non-GAAP' ? 1 : 0
    const bBasis = b.basis === 'non-GAAP' ? 1 : 0
    if (aBasis !== bBasis) return aBasis - bBasis
    return b.points.length - a.points.length
  })[0]!
}

const comparableMetrics = computed(() => {
  if (isRental.value) return []
  const ordered = [...new Set(props.panel.charts.flatMap(([, ms]) => ms))]
  return ordered.filter(m => {
    const byCurr = new Map<string, Set<string>>()
    for (const s of trends.value) {
      if (s.metric !== m) continue
      const key = s.unit === 'currency' ? (s.currency ?? 'USD') : s.unit
      const set = byCurr.get(key) ?? new Set<string>()
      set.add(s.entity)
      byCurr.set(key, set)
    }
    return [...byCurr.values()].some(set => set.size >= 2)
  })
})

const activeCompareMetric = computed(() => {
  if (selectedCompareMetric.value && comparableMetrics.value.includes(selectedCompareMetric.value)) {
    return selectedCompareMetric.value
  }
  const focus = focusMetric.value
  if (focus && comparableMetrics.value.includes(focus)) return focus
  return comparableMetrics.value[0] ?? ''
})

const compareCurrencyOptions = computed(() => {
  const m = activeCompareMetric.value
  if (!m) return []
  const metricMeta = props.metrics[m]
  if (metricMeta?.unit !== 'currency') return []
  const counts = new Map<string, Set<string>>()
  for (const s of trends.value) {
    if (s.metric !== m) continue
    const cur = s.currency ?? 'USD'
    const set = counts.get(cur) ?? new Set<string>()
    set.add(s.entity)
    counts.set(cur, set)
  }
  return [...counts.entries()]
    .filter(([, set]) => set.size >= 2)
    .sort((a, b) => b[1].size - a[1].size)
    .map(([cur]) => cur)
})

const activeCompareCurrency = computed(() => {
  const opts = compareCurrencyOptions.value
  if (!opts.length) return null
  if (selectedCompareCurrency.value && opts.includes(selectedCompareCurrency.value)) {
    return selectedCompareCurrency.value
  }
  return opts[0]!
})

const compareCandidates = computed(() => {
  const m = activeCompareMetric.value
  if (!m) return [] as ComputeSeries[]
  const metricMeta = props.metrics[m]
  const needCurrency = metricMeta?.unit === 'currency' ? activeCompareCurrency.value : null
  const byEntity = new Map<string, ComputeSeries[]>()
  for (const s of trends.value) {
    if (s.metric !== m) continue
    if (needCurrency && s.currency !== needCurrency) continue
    const list = byEntity.get(s.entity) ?? []
    list.push(s)
    byEntity.set(s.entity, list)
  }
  return props.panel.entities
    .filter(e => byEntity.has(e))
    .map(e => pickEntitySeries(byEntity.get(e)!))
})

watch([activeCompareMetric, activeCompareCurrency, () => props.panel.id], () => {
  compareChosen.value = compareCandidates.value.slice(0, 6).map(s => s.entity)
}, { immediate: true })

const activeCompareSeries = computed(() => {
  const chosenSet = new Set(compareChosen.value)
  const filtered = compareCandidates.value.filter(s => chosenSet.has(s.entity))
  return (filtered.length ? filtered : compareCandidates.value.slice(0, 6)).slice(0, 8)
})

const compareChartOption = themedOption(() =>
  activeCompareSeries.value.length
    ? compareOption(activeCompareSeries.value, props.entities, props.metrics[activeCompareMetric.value])
    : null,
)

const compareRows = computed(() =>
  activeCompareSeries.value
    .map(s => {
      const last = s.points[s.points.length - 1]!
      return { series: s, last }
    })
    .sort((a, b) => b.last.value - a.last.value),
)

function toggleCompareEntity(id: string) {
  const exists = compareChosen.value.includes(id)
  if (exists) {
    if (compareChosen.value.length <= 1) return
    compareChosen.value = compareChosen.value.filter(x => x !== id)
  } else {
    if (compareChosen.value.length >= 8) {
      compareChosen.value = [...compareChosen.value.slice(1), id]
    } else {
      compareChosen.value = [...compareChosen.value, id]
    }
  }
}

const point = (s: ComputeSeries) => s.points[s.points.length - 1]!

async function chooseGroupedCompany(id: string) {
  company.value = id
  viewMode.value = 'single'
  chartChoice.value = undefined
  if (companyDetails.value) companyDetails.value.open = false
  await nextTick()
  companyRail.value?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus()
}
</script>

<template>
  <section :id="'compute-' + panel.id" class="compute-section" :aria-labelledby="'compute-title-' + panel.id" tabindex="-1">
    <header class="compute-section-header">
      <div class="compute-section-title-row">
        <div>
          <h2 :id="'compute-title-' + panel.id">{{ panel.title }}</h2>
          <p class="compute-section-question">{{ panel.question }}</p>
        </div>
        <div v-if="!isRental && comparableMetrics.length" class="compute-mode-switch" role="group" aria-label="视图模式">
          <button type="button" :aria-pressed="viewMode === 'single'" @click="viewMode = 'single'">单公司深挖</button>
          <button type="button" :aria-pressed="viewMode === 'compare'" @click="viewMode = 'compare'">横向对比</button>
        </div>
      </div>
      <p v-if="analysis" class="compute-section-finding">
        <span>板块判断</span> {{ analysis.headline }}
        <small v-if="analysisStale">待复核</small>
      </p>
    </header>

    <!-- 全板块观察条 -->
    <aside v-if="analysis || panel.caveat" class="compute-analysis" :aria-label="panel.title + '板块解读'">
      <div class="compute-analysis-main">
        <strong>{{ analysis ? '下一步观察' : '板块口径' }}</strong>
        <p>{{ analysis ? analysis.watch : '板块解读待本地 Agent 更新。' }}</p>
      </div>
      <details class="compute-analysis-evidence">
        <summary>{{ analysis ? '判断依据与口径提示' : '展开口径提示' }}</summary>
        <p v-if="analysis">{{ analysis.evidence }}</p>
        <p v-if="panel.caveat" class="compute-muted">{{ panel.caveat }}</p>
      </details>
    </aside>

    <!-- 横向对比模式 -->
    <template v-if="!isRental && viewMode === 'compare' && comparableMetrics.length">
      <section class="compute-compare-controls" aria-label="横向对比配置">
        <div class="compute-compare-row">
          <span class="compute-control-label">对比指标</span>
          <div class="compute-picks" role="group" aria-label="选择对比指标">
            <button
              v-for="m in comparableMetrics"
              :key="m"
              type="button"
              :aria-pressed="activeCompareMetric === m"
              @click="selectedCompareMetric = m"
            >{{ metrics[m]?.label ?? m }}</button>
          </div>
        </div>
        <div v-if="compareCurrencyOptions.length > 1" class="compute-compare-row">
          <span class="compute-control-label">货币口径</span>
          <div class="compute-picks" role="group" aria-label="选择对比币种">
            <button
              v-for="cur in compareCurrencyOptions"
              :key="cur"
              type="button"
              :aria-pressed="activeCompareCurrency === cur"
              @click="selectedCompareCurrency = cur"
            >{{ cur }}</button>
          </div>
        </div>
        <div class="compute-compare-row">
          <span class="compute-control-label">同业公司（最多 8 家）</span>
          <div class="compute-picks" role="group" aria-label="勾选对比公司">
            <button
              v-for="s in compareCandidates"
              :key="s.entity"
              type="button"
              :aria-pressed="activeCompareSeries.some(x => x.entity === s.entity)"
              @click="toggleCompareEntity(s.entity)"
            >{{ entities[s.entity]?.name ?? s.entity }}</button>
          </div>
        </div>
      </section>

      <article v-if="compareChartOption" class="compute-chart compute-chart--full">
        <header class="compute-chart-heading">
          <h3>{{ metrics[activeCompareMetric]?.label ?? activeCompareMetric }} · 多公司横向对比</h3>
          <span class="compute-muted">点击下方条目可打开公司原始披露与口径说明</span>
        </header>
        <EChart :option="compareChartOption" height="340px" :not-merge="true" />
        <div class="compute-compare-table-wrap">
          <table class="compute-compare-table">
            <thead>
              <tr>
                <th>公司</th>
                <th>最新期间</th>
                <th class="num">最新数值</th>
                <th>口径 / 范围</th>
                <th>溯源</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in compareRows" :key="row.series.id">
                <td class="font-medium">{{ entities[row.series.entity]?.name ?? row.series.entity }}</td>
                <td class="tnum text-text-3">{{ row.last.period_end }}{{ row.series.stale ? ' · 滞后' : '' }}</td>
                <td class="num tnum font-semibold">{{ formatCompute(row.last.value, row.series.unit, row.series.currency) }}</td>
                <td class="text-text-3">{{ row.series.basis }} · {{ row.series.scope }}</td>
                <td><button type="button" class="compute-link text-xs" @click="emit('source', row.series)">原文</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </article>
    </template>

    <!-- 单公司深挖模式（含 Rental 双曲线视图） -->
    <template v-else>
      <section v-if="!isRental" class="compute-companies" :aria-label="panel.title + '观察公司'">
        <div class="compute-companies-head">
          <p class="compute-control-label">{{ moreAvailableCompanies.length ? '核心公司（有连续披露）' : '观察公司' }}</p>
        </div>
        <div ref="companyRail" class="compute-picks" role="group" :aria-label="moreAvailableCompanies.length ? '核心公司' : '观察公司'">
          <button
            v-for="e in quickCompanies"
            :key="e"
            type="button"
            :aria-pressed="selected === e"
            @click="company = e"
          >{{ entities[e]?.name ?? e }}</button>
        </div>

        <details v-if="moreAvailableCompanies.length" ref="companyDetails" class="compute-company-details">
          <summary>更多有连续数据公司（{{ moreAvailableCompanies.reduce((n, [, ids]) => n + ids.length, 0) }} 家）</summary>
          <div v-for="[group, ids] in moreAvailableCompanies" :key="group" class="compute-company-group">
            <span>{{ group }}</span>
            <div class="compute-picks" role="group" :aria-label="group">
              <button
                v-for="e in ids"
                :key="e"
                type="button"
                :aria-pressed="selected === e"
                @click="chooseGroupedCompany(e)"
              >{{ entities[e]?.name ?? e }}</button>
            </div>
          </div>
        </details>

        <details v-if="pendingCompanies.length" class="compute-company-details compute-pending-details">
          <summary>待补数 / 单期观察名单（{{ pendingCompanies.length }} 家）</summary>
          <ul class="compute-pending-list">
            <li v-for="item in pendingCompanies" :key="item.id">
              <span class="font-medium text-text-2">{{ item.name }}</span>
              <span class="compute-muted">（{{ item.group }}）· {{ item.status }}</span>
            </li>
          </ul>
        </details>
      </section>

      <!-- 估值快照条 -->
      <section v-if="valuation" class="compute-valuation-strip" :aria-label="(entities[selected]?.name ?? selected) + '估值快照'">
        <div class="compute-valuation-head">
          <span>{{ entities[selected]?.name ?? selected }} · 市场估值快照</span>
          <span class="compute-muted">截至 {{ valuation.as_of }} ·
            <a v-if="valuation.source_url" :href="valuation.source_url" target="_blank" rel="noopener noreferrer" class="compute-link">来源 ↗</a>
          </span>
        </div>
        <div class="compute-valuation-items">
          <div v-if="valuation.forward_pe != null" class="compute-val-item">
            <span>前瞻 P/E</span>
            <strong class="tnum">{{ formatCompute(valuation.forward_pe, 'ratio') }}</strong>
          </div>
          <div v-if="valuation.trailing_pe != null" class="compute-val-item">
            <span>TTM P/E</span>
            <strong class="tnum">{{ formatCompute(valuation.trailing_pe, 'ratio') }}</strong>
          </div>
          <div v-if="valuation.ev_to_ebitda != null" class="compute-val-item">
            <span>EV / EBITDA</span>
            <strong class="tnum">{{ formatCompute(valuation.ev_to_ebitda, 'ratio') }}</strong>
          </div>
          <div v-if="valuation.market_cap != null" class="compute-val-item">
            <span>总市值</span>
            <strong class="tnum">{{ formatCompute(valuation.market_cap, 'currency', valuation.currency) }}</strong>
          </div>
        </div>
      </section>

      <section v-if="pilot" class="compute-eps-pilot" aria-label="固定财季 EPS 预期">
        <h3>{{ entities[selected]?.name }} · {{ pilot.target }} EPS 预期</h3>
        <p v-if="!pilot.cohorts.length">尚无已核实的同源、同财季 EPS 共识快照，修订方向未知。</p>
        <p v-for="c in pilot.cohorts" :key="[c.vendor, c.basis, c.scope, c.version].join('|')">
          {{ c.vendor }} · {{ c.basis }} · {{ c.scope }}：
          <template v-if="c.previous"><a :href="c.previous.url" class="compute-link" target="_blank" rel="noopener noreferrer">{{ c.previous.date }} · {{ c.previous.value }}</a> → </template>
          <a :href="c.latest.url" class="compute-link" target="_blank" rel="noopener noreferrer">{{ c.latest.date }} · {{ c.latest.value }} 美元/股</a>。
          {{ c.delta == null ? '仅一个观测日，方向未知' : c.delta === 0 ? '较前次持平' : (c.delta > 0 ? '上修 ' : '下修 ') + Math.abs(c.delta) + ' 美元/股' }}。
        </p>
      </section>

      <!-- 多图 2 列自适应画廊 -->
      <div
        v-if="singleChartCards.length"
        class="compute-charts-grid"
        :class="{ 'compute-charts-grid--single': singleChartCards.length === 1 }"
      >
        <article v-for="chart in singleChartCards" :key="chart.title" class="compute-chart">
          <header class="compute-chart-heading">
            <h3 aria-live="polite"><template v-if="!isRental && selected">{{ entities[selected]?.name ?? selected }} · </template>{{ chart.title }}</h3>
          </header>

          <p v-if="panel.id === 'demand' && chart.rawTitle === primaryChart" class="compute-attribution">
            现金 CapEx 衡量当季实际现金购买 PP&E；公司披露口径可能计入融资租赁，两者不直接相加。
          </p>

          <div v-if="chart.readings.length" class="compute-readings" aria-label="最新读数">
            <div v-for="s in chart.readings" :key="s.id" class="compute-reading">
              <span class="compute-reading-label">{{ isRental ? entities[s.entity]?.name : metrics[s.metric]?.label }}<ChartTip :text="metrics[s.metric]?.description ?? ''" /></span>
              <button type="button" class="compute-reading-trigger" :aria-label="'查看' + (isRental ? entities[s.entity]?.name : metrics[s.metric]?.label) + '来源'" @click="emit('source', s)">
                <span class="compute-reading-value tnum">{{ formatCompute(point(s).value, s.unit, s.currency) }}</span>
                <span class="compute-reading-date">{{ point(s).period_end }}{{ s.stale ? ' · 滞后' : '' }}</span>
              </button>
            </div>
          </div>

          <template v-if="chart.option">
            <EChart :option="chart.option" :height="singleChartCards.length === 1 ? '320px' : '270px'" :not-merge="true" />
            <div class="compute-chart-source" aria-label="查看图表来源">
              <button v-for="s in chart.series" :key="s.id" type="button" @click="emit('source', s)">
                {{ isRental ? entities[s.entity]?.name : metrics[s.metric]?.label }} · {{ s.points.length }} 期 · 来源
              </button>
            </div>
          </template>
          <p v-else class="compute-empty">{{ panel.id === 'demand'
            ? '暂未取得这家公司的可比单季资本开支。租赁、指引和全年金额不用于补齐。'
            : '暂未取得这家公司的可比订单序列。已核实的交付窗口见板块解读；月营收不代替订单。' }}</p>

          <p v-if="chart.series.some(s => s.metric === 'gpu_hour_price')" class="compute-attribution">
            <a href="https://getdeploying.com/dataset/gpu-prices" target="_blank" rel="noopener noreferrer" class="compute-link">GetDeploying</a> ·
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" class="compute-link">CC BY 4.0</a> · 同型号按需挂牌周中位数，非成交价；本周暂定。
          </p>
          <p v-if="chart.series.some(s => s.metric === 'gpu_rental_composite')" class="compute-attribution">
            <a href="https://gpu-index.semianalysis.com/" target="_blank" rel="noopener noreferrer" class="compute-link">SemiAnalysis Spot-Contract Composite</a> · 部分历史可能重建或修订，不与挂牌周价拼接。
          </p>
        </article>
      </div>
      <p v-else class="compute-empty">本板块暂未取得可比的连续数据。</p>
    </template>
  </section>
</template>
