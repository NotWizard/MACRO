<script setup lang="ts">
import { markRaw, computed } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import { buildMultiLine } from '@/components/charts/options'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { themedOption } from '@/composables/useThemedOption'

type Rec = Record<string, string | number | null>
const filters = useFiltersStore()
const refresh = useRefreshStore()

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const d = await api.getTable('demographics', undefined, undefined, { signal })
  return markRaw(d.records) as Rec[]
}, { watch: [() => refresh.lastRefreshedAt] })

const dm = computed(() => (data.value ?? []).filter(r =>
  (!filters.start || String(r.date) >= filters.start) && (!filters.end || String(r.date) <= filters.end)))
const yearRows = computed(() => dm.value.map(row => ({ ...row, date: String(row.date).slice(0, 4) })))
const lastYear = computed(() => yearRows.value.at(-1)?.date)
const indicators = [
  ['urbanization_rate', '城镇化率', '%', 1], ['population', '年末总人口', '万人', 0],
  ['birth_rate', '出生率', '‰', 2], ['natural_growth_rate', '自然增长率', '‰', 2],
  ['age_65plus_pct', '65 岁及以上占比', '%', 1], ['dependency_ratio', '抚养比', '%', 1],
] as const
const readings = computed(() => indicators.map(([key, name, unit, dp]) => {
  const current = [...dm.value].reverse().find(row => typeof row[key] === 'number')
  const year = current && Number(String(current.date).slice(0, 4))
  const prior = year && data.value?.find(row => Number(String(row.date).slice(0, 4)) === year - 5)
  const value = current?.[key]
  const diff = typeof value === 'number' && prior && typeof prior[key] === 'number' ? value - prior[key] : null
  return {
    key, name, unit, year, value: typeof value === 'number' ? value.toFixed(dp) : '—',
    change: diff == null ? null : (diff > 0 ? '+' : '') + diff.toFixed(dp) + (unit === '%' ? 'pp' : unit),
  }
}))

const urbanOpt = themedOption(() => (buildMultiLine(yearRows.value, [{ col: 'urbanization_rate', name: '城镇化率' }], '%')))
const popOpt = themedOption(() => (buildMultiLine(yearRows.value, [{ col: 'population', name: '年末总人口' }], '万人')))
const birthOpt = themedOption(() => (buildMultiLine(yearRows.value, [{ col: 'birth_rate', name: '出生率' }, { col: 'natural_growth_rate', name: '自然增长率' }], '‰', 0, '零线')))
const ageOpt = themedOption(() => (buildMultiLine(yearRows.value, [
  { col: 'age_65plus_pct', name: '65 岁以上人口占比' },
  { col: 'dependency_ratio', name: '抚养比' },
], '%')))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">人口与城镇化</h1>
      <span v-if="lastYear" class="text-xs text-text-3 tnum">统计所属年最新 {{ lastYear }}</span>
    </header>

    <div v-if="dm.length" class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      <div v-for="r in readings" :key="r.key" class="card-elevated bg-card border border-border rounded-xl p-4">
        <div class="text-[11px] font-medium text-text-3">{{ r.name }}</div>
        <div class="text-2xl font-extrabold text-text tnum mt-1">{{ r.value }}<span v-if="r.year" class="text-xs font-medium text-text-3 ml-0.5">{{ r.unit }}</span></div>
        <p class="text-[11px] text-text-3 tnum mt-1">
          {{ r.year ? `${r.year} 年` : '未披露' }}
          <span v-if="r.change != null"> · 5年 {{ r.change }}</span>
        </p>
      </div>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="常住人口城镇化率" tip="城镇常住人口占总人口比重（NBS 年度）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="urbanOpt" group="demo-y" height="290px" />
      </GraphCard>
      <GraphCard title="年末总人口" tip="年末常住人口（万人，NBS 年度）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="popOpt" group="demo-y" height="290px" />
      </GraphCard>
      <GraphCard title="出生率与自然增长率" tip="出生率与自然增长率（‰），0 线为人口零增长。" :loading="loading" :error="error" @retry="load">
        <EChart :option="birthOpt" group="demo-y" height="290px" />
      </GraphCard>
      <GraphCard title="人口老龄化与抚养比" tip="65 岁以上人口占比与年龄抚养比（World Bank WDI 年度口径）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="ageOpt" group="demo-y" height="290px" />
      </GraphCard>
    </div>
  </div>
</template>
