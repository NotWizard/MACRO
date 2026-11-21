<script setup lang="ts">
import { markRaw, computed } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import SectionCommentary from '@/components/layout/SectionCommentary.vue'
import { buildMultiLine, buildSpreadChart } from '@/components/charts/options'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { themedOption } from '@/composables/useThemedOption'
import { latestJoint, fmt, signed } from './macroEvidence'

type Rec = Record<string, string | number | null>
const filters = useFiltersStore()
const refresh = useRefreshStore()

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const [f, x] = await Promise.all([
    api.getTable('fiscal', filters.start ?? undefined, filters.end ?? undefined, { signal }),
    api.getTable('external_demand', filters.start ?? undefined, filters.end ?? undefined, { signal }),
  ])
  return { fiscal: markRaw(f.records), ext: markRaw(x.records) }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const fiscal = computed<Rec[]>(() => data.value?.fiscal ?? [])
const ext = computed<Rec[]>(() => data.value?.ext ?? [])
const fiscalPair = computed(() => latestJoint(fiscal.value, ['expenditure_cum_yoy', 'revenue_cum_yoy']))
const tradePair = computed(() => latestJoint(ext.value, ['exports_yoy', 'imports_yoy']))

const revYoyOpt = themedOption(() => (buildMultiLine(fiscal.value, [{ col: 'revenue_cum_yoy', name: '财政收入累计同比' }, { col: 'expenditure_cum_yoy', name: '财政支出累计同比' }], '%')))
const revCumOpt = themedOption(() => (buildMultiLine(fiscal.value, [{ col: 'revenue_cum', name: '财政收入(累计)' }, { col: 'expenditure_cum', name: '财政支出(累计)' }], '亿元')))
const tradeYoyOpt = themedOption(() => (buildMultiLine(ext.value, [{ col: 'exports_yoy', name: '出口同比(美元)' }, { col: 'imports_yoy', name: '进口同比(美元)' }], '%', 0, '零线')))
const balanceOpt = themedOption(() => (buildSpreadChart(ext.value, 'trade_balance', '贸易差额', '亿美元', 0)))
const ismOpt = themedOption(() => (buildMultiLine(ext.value, [{ col: 'us_ism_pmi', name: '美国ISM制造业PMI' }], '', 50)))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">财政与外需</h1>
      <div v-if="data" class="flex flex-wrap items-center gap-2 text-xs text-text-2 tnum">
        <span v-if="fiscalPair" class="px-3 py-1 rounded-lg bg-card border border-border">
          {{ fiscalPair.period }} 财政：支出 {{ fmt(fiscalPair.values[0]) }}% · 收入 {{ fmt(fiscalPair.values[1]) }}%（差 {{ signed(fiscalPair.values[0] - fiscalPair.values[1]) }}pp）
        </span>
        <span v-if="tradePair" class="px-3 py-1 rounded-lg bg-card border border-border">
          {{ tradePair.period }} 贸易：出口 {{ fmt(tradePair.values[0]) }}% · 进口 {{ fmt(tradePair.values[1]) }}%
        </span>
      </div>
    </header>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="财政收支累计同比" tip="国家一般公共预算收支年初至今累计同比（%）；同月收支增速差不等于实际赤字额。" :loading="loading" :error="error" @retry="load">
        <EChart :option="revYoyOpt" group="fe-m" height="300px" />
      </GraphCard>
      <GraphCard title="财政收支累计值" tip="国家一般公共预算收入/支出累计值（亿元）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="revCumOpt" group="fe-m" height="300px" />
      </GraphCard>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="进出口同比（美元计）" tip="货物出口/进口美元计价当月同比增长（%）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="tradeYoyOpt" group="fe-m" height="300px" />
      </GraphCard>
      <GraphCard title="贸易差额" tip="进出口差额当期值（亿美元）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="balanceOpt" group="fe-m" height="300px" />
      </GraphCard>
    </div>

    <GraphCard title="美国 ISM 制造业 PMI" tip="外需景气参照（50 荣枯线）；按数据所属月对齐。" :loading="loading" :error="error" @retry="load">
      <EChart :option="ismOpt" group="fe-m" height="280px" />
    </GraphCard>

    <SectionCommentary section="fiscal_external" />
  </div>
</template>
