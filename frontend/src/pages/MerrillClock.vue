<script setup lang="ts">
import { markRaw, computed } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import SectionCommentary from '@/components/layout/SectionCommentary.vue'
import { buildScatterQuadrant, buildMultiLine } from '@/components/charts/options'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { CycleFrame } from '@/api/types'
import { themedOption } from '@/composables/useThemedOption'
import { fmt, latestJoint } from './macroEvidence'

const filters = useFiltersStore()
const refresh = useRefreshStore()
type Rec = Record<string, string | number | null>

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const [r, cp, cm, d] = await Promise.all([
    api.getCycle('merrill', filters.start ?? undefined, filters.end ?? undefined, { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,cpi_yoy,ppi_yoy', false, { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,cpi_mom,ppi_mom', false, { signal }),
    api.getTable('domestic_demand', filters.start ?? undefined, filters.end ?? undefined, { signal }),
  ])
  return {
    merrill: markRaw(r),
    cpiPpi: markRaw(cp.records),
    cpiMom: markRaw(cm.records),
    demand: markRaw(d.records),
  }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const merrill = computed<CycleFrame | null>(() => data.value?.merrill ?? null)
const cpiPpi = computed<Rec[]>(() => data.value?.cpiPpi ?? [])
const cpiMom = computed<Rec[]>(() => data.value?.cpiMom ?? [])
const demand = computed<Rec[]>(() => data.value?.demand ?? [])
const clockReading = computed(() => latestJoint(merrill.value?.series ?? [], ['gdp_yoy', 'gdp_trend', 'cpi_yoy']))

const quadrant = computed(() =>
  (merrill.value?.series ?? []).map((r) => ({
    ...r,
    gdp_gap:
      typeof r.gdp_yoy === 'number' && typeof r.gdp_trend === 'number'
        ? r.gdp_yoy - r.gdp_trend
        : null,
  })),
)
const clockOpt = themedOption(() => (buildScatterQuadrant(quadrant.value, 'gdp_gap', 'cpi_yoy', 'GDP同比−潜在增长(pp)', 'CPI同比(%)', 2, 0, { tr: 'overheating', tl: 'stagflation', br: 'recovery', bl: 'recession' })))
const cpiPpiOpt = themedOption(() => buildMultiLine(cpiPpi.value, [
  { col: 'cpi_yoy', name: 'CPI 同比' }, { col: 'ppi_yoy', name: 'PPI 同比' },
], '%', 0, '零线'))
const cpiMomOpt = themedOption(() => buildMultiLine(cpiMom.value, [
  { col: 'cpi_mom', name: 'CPI 环比' }, { col: 'ppi_mom', name: 'PPI 环比' },
], '%', 0, '零线'))
const demandOpt = themedOption(() => (buildMultiLine(demand.value, [
  { col: 'retail_yoy', name: '社零当月同比' },
  { col: 'retail_cum_yoy', name: '社零累计同比' },
  { col: 'fai_yoy', name: '固定资产投资当月同比' },
], '%', 0, '零线')))
const employmentOpt = themedOption(() => (buildMultiLine(demand.value, [
  { col: 'unemployment_rate', name: '全国城镇调查失业率' },
  { col: 'unemployment_31_city', name: '31 大城市调查失业率' },
], '%')))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">美林时钟</h1>
      <div v-if="merrill?.latest_phase && clockReading" class="inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2 tnum">
        <span class="w-2 h-2 rounded-full shrink-0" :style="{ background: phaseColor(merrill.latest_phase) }" />
        <span>{{ clockReading.period.slice(0, 4) }} 年：<b class="text-text">{{ phaseLabel(merrill.latest_phase) }}</b></span>
        <span class="text-text-3">GDP {{ fmt(clockReading.values[0]) }}%（趋势 {{ fmt(clockReading.values[1]) }}%）· 年内 CPI 均值 {{ fmt(clockReading.values[2]) }}%</span>
      </div>
    </header>

    <GraphCard title="美林投资时钟" tip="每年一个点：横轴为当年最新 GDP 累计同比减近五个年度中位数（pp），纵轴为当年已公布 CPI 同比月均（%）。增长低于趋势逾 0.5pp 需连续两期确认向下，通胀以 2% 为界；未完年度属阶段状态。" :loading="loading" :error="error" @retry="load">
      <EChart :option="clockOpt" :not-merge="true" height="380px" />
    </GraphCard>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="CPI vs PPI 同比" tip="居民消费价格 vs 工业生产者出厂价格同比，观察价格传导。" :loading="loading" :error="error" @retry="load">
        <EChart :option="cpiPpiOpt" group="merrill-m" height="300px" />
      </GraphCard>
      <GraphCard title="CPI vs PPI 环比" tip="PPI 环比取自国家统计局公布值及公开历史归档，缺月留空不推算。" :loading="loading" :error="error" @retry="load">
        <EChart :option="cpiMomOpt" group="merrill-m" height="300px" />
      </GraphCard>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="消费与固定资产投资" tip="社会消费品零售总额当月/累计同比 + 固定资产投资（不含农户）当月同比。" :loading="loading" :error="error" @retry="load">
        <EChart :option="demandOpt" group="merrill-m" height="300px" />
      </GraphCard>
      <GraphCard title="城镇就业景气" tip="全国与 31 个大城市城镇调查失业率（独立抽样，缺月保留断点）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="employmentOpt" group="merrill-m" height="300px" />
      </GraphCard>
    </div>

    <SectionCommentary section="merrill" />
  </div>
</template>
