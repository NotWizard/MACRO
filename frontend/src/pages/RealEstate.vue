<script setup lang="ts">
import { markRaw, computed, ref } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import SectionCommentary from '@/components/layout/SectionCommentary.vue'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { applyTheme, baseAxis, chartTheme } from '@/design/echarts.theme'
import { buildRadar, buildMultiLine } from '@/components/charts/options'

import { use as echartsUse } from 'echarts/core'
import { RadarChart } from 'echarts/charts'
import { RadarComponent } from 'echarts/components'
import { themedOption } from '@/composables/useThemedOption'
import { cityCoverage, fmt, latestJoint, radarReadings } from './macroEvidence'
echartsUse([RadarChart, RadarComponent])

type Rec = Record<string, string | number | null>
const filters = useFiltersStore()
const refresh = useRefreshStore()

const CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '南京', '武汉', '重庆', '天津'] as const
const TIER1 = ['北京', '上海', '广州', '深圳']
const TIER2 = ['杭州', '成都', '南京', '武汉', '重庆', '天津']
type CityGroup = 'all' | 'tier1' | 'tier2' | 'custom'
const cityGroup = ref<CityGroup>('all')
const selectedCities = ref<string[]>([...CITIES])

function applyCityGroup(g: 'all' | 'tier1' | 'tier2') {
  cityGroup.value = g
  selectedCities.value = g === 'all' ? [...CITIES] : g === 'tier1' ? [...TIER1] : [...TIER2]
}
function toggleCity(c: string) {
  cityGroup.value = 'custom'
  if (selectedCities.value.includes(c)) {
    if (selectedCities.value.length > 1) selectedCities.value = selectedCities.value.filter(x => x !== c)
  } else {
    selectedCities.value = CITIES.filter(x => x === c || selectedCities.value.includes(x))
  }
}

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const [h, a, r, activity] = await Promise.all([
    api.getTable('house_price', filters.start ?? undefined, filters.end ?? undefined, { signal }),
    api.getRealEstate([...CITIES], { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,lpr_5y,real_rate', true, { signal }),
    api.getTable('real_estate_activity', filters.start ?? undefined, filters.end ?? undefined, { signal }),
  ])
  return {
    hp: markRaw(h.records),
    assessment: a.assessment ?? {},
    rate: markRaw(r.records),
    activity: markRaw(activity.records),
  }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const hp = computed<Rec[]>(() => data.value?.hp ?? [])
const rate = computed<Rec[]>(() => data.value?.rate ?? [])
const assessment = computed(() => data.value?.assessment ?? {})
const activity = computed<Rec[]>(() => data.value?.activity ?? [])
const priceScope = computed(() => cityCoverage(hp.value, CITIES))
const activityReading = computed(() => latestJoint(activity.value, ['sales_area_yoy', 'funding_yoy', 'new_start_area_yoy']))
const radar = computed(() => radarReadings({ ...assessment.value }))
const completeRadar = computed(() => radar.value.every(d => d.score !== null))

const priceOpt = themedOption(() => {
  const byDate = new Map<string, Record<string, number | null>>()
  for (const r of hp.value) {
    const d = r.date as string
    const c = r.city as string
    if (!byDate.has(d)) byDate.set(d, {})
    const v = r.new_yoy
    byDate.get(d)![c] = typeof v === 'number' ? +(v - 100).toFixed(2) : null
  }
  const dates = Array.from(byDate.keys()).sort()
  const { palette } = chartTheme()
  const visible = selectedCities.value
  const series = visible.map((c) => {
    const color = palette[CITIES.indexOf(c as typeof CITIES[number]) % palette.length]
    return {
      name: c + ' (%)', type: 'line', connectNulls: false, symbol: 'none',
      itemStyle: { color }, lineStyle: { width: 1.7, color },
      data: dates.map((d) => byDate.get(d)?.[c] ?? null),
    }
  })
  return markRaw(applyTheme({
    xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
    yAxis: { type: 'value', ...baseAxis({ name: '同比 %' }) },
    series,
  }))
})

const rateOpt = themedOption(() => (buildMultiLine(rate.value, [{ col: 'lpr_5y', name: 'LPR 5年' }, { col: 'real_rate', name: '实际利率' }], '%')))
const radarOpt = themedOption(() => buildRadar(assessment.value))
const activityOpt = themedOption(() => (buildMultiLine(activity.value, [
  { col: 'investment_yoy', name: '开发投资累计同比' },
  { col: 'sales_area_yoy', name: '销售面积累计同比' },
  { col: 'sales_value_yoy', name: '销售额累计同比' },
  { col: 'funding_yoy', name: '到位资金累计同比' },
  { col: 'new_start_area_yoy', name: '新开工面积累计同比' },
  { col: 'completed_area_yoy', name: '竣工面积累计同比' },
], '%', 0, '零线')))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">房地产市场</h1>
      <div v-if="data" class="flex flex-wrap items-center gap-2 text-xs text-text-2 tnum">
        <span v-if="activityReading" class="px-3 py-1 rounded-lg bg-card border border-border">
          {{ activityReading.period }} 开发：销售 {{ fmt(activityReading.values[0]) }}% · 资金 {{ fmt(activityReading.values[1]) }}% · 新开工 {{ fmt(activityReading.values[2]) }}%
        </span>
        <span v-if="priceScope" class="px-3 py-1 rounded-lg bg-card border border-border">
          {{ priceScope.period }} 样本新房：{{ priceScope.rising }}/{{ priceScope.count }} 城上涨
        </span>
      </div>
    </header>

    <GraphCard title="新建商品住宅价格同比（10 重点城市样本）" tip="NBS 70 城发布中的 10 个重点城市样本，原始指数（上年同月=100）已换算为涨跌 %；十城样本不外推为全国市场。" :loading="loading" :error="error" @retry="load">
      <template #actions>
        <div class="flex items-center rounded-md border border-border p-0.5 text-[11px]" role="group" aria-label="城市分组预设">
          <button type="button" class="rounded px-2 py-0.5" :class="cityGroup === 'all' ? 'bg-accent-soft text-accent font-medium' : 'text-text-3'" @click="applyCityGroup('all')">全部 10 城</button>
          <button type="button" class="rounded px-2 py-0.5" :class="cityGroup === 'tier1' ? 'bg-accent-soft text-accent font-medium' : 'text-text-3'" @click="applyCityGroup('tier1')">一线 4 城</button>
          <button type="button" class="rounded px-2 py-0.5" :class="cityGroup === 'tier2' ? 'bg-accent-soft text-accent font-medium' : 'text-text-3'" @click="applyCityGroup('tier2')">二线 6 城</button>
        </div>
      </template>
      <div class="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="筛选显示城市">
        <button
          v-for="c in CITIES" :key="c" type="button"
          class="rounded-md border px-2 py-0.5 text-[11px] transition-colors"
          :class="selectedCities.includes(c) ? 'border-accent bg-accent-soft text-accent font-medium' : 'border-border text-text-3 hover:text-text'"
          :aria-pressed="selectedCities.includes(c)"
          @click="toggleCity(c)"
        >{{ c }}</button>
      </div>
      <EChart :option="priceOpt" :not-merge="true" height="360px" />
    </GraphCard>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="房地产开发与销售活动" tip="全国统计口径，均为年初至今累计同比（%）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="activityOpt" group="re-m" height="320px" />
      </GraphCard>
      <GraphCard title="利率环境（房贷锚）" tip="5 年期 LPR + 实际利率（LPR 1Y − CPI 同比）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="rateOpt" group="re-m" height="320px" />
      </GraphCard>
    </div>

    <GraphCard title="房地产三维评估 · 最新可用期" tip="采用各维度最新可用期，不受上方历史区间筛选；综合分为已观测维度等权平均，不作价格预测。" :loading="loading" :error="error" height="auto" @retry="load">
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-text-2 mb-2 tnum">
        <span>综合分 <b class="text-sm text-text">{{ assessment.composite_score == null ? '—' : fmt(assessment.composite_score) }}</b>（可用 {{ radar.filter(d => d.score !== null).length }}/3 项）</span>
        <ul class="flex flex-wrap gap-x-4 gap-y-1">
          <li v-for="d in radar" :key="d.label">{{ d.label }}：{{ d.score == null ? '缺观测' : fmt(d.score) + ' · ' + d.period }}</li>
        </ul>
      </div>
      <EChart v-if="completeRadar" :option="radarOpt" height="320px" />
      <p v-else-if="data" class="py-3 text-xs text-text-3">缺项不补 0 分或 50 分，暂不绘制雷达图。</p>
    </GraphCard>

    <SectionCommentary section="real_estate" />
  </div>
</template>
