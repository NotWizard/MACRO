<script setup lang="ts">
import { markRaw, computed } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import SectionCommentary from '@/components/layout/SectionCommentary.vue'
import { buildDualAxisLine, buildScatterQuadrant, buildMultiLine } from '@/components/charts/options'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { CycleFrame } from '@/api/types'
import { themedOption } from '@/composables/useThemedOption'
import { fmt, latestJoint } from './macroEvidence'
import type { ScatterSeriesOption } from 'echarts'

const filters = useFiltersStore()
const refresh = useRefreshStore()
type Rec = Record<string, string | number | null>

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const [ip, cx, c, detail] = await Promise.all([
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,pmi_official,ip_yoy,ip_cumulative', true, { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,pmi_official,pmi_caixin,pmi_non_mfg,pmi_caixin_svc', true, { signal }),
    api.getCycle('inventory', filters.start ?? undefined, filters.end ?? undefined, { signal }),
    api.getTable('pmi_detail', filters.start ?? undefined, filters.end ?? undefined, { signal }),
  ])
  return {
    ip: markRaw(ip.records),
    pmi: markRaw(cx.records),
    cycle: markRaw(c),
    detail: markRaw(detail.records),
  }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const ipDm = computed<Rec[]>(() => data.value?.ip ?? [])
const pmiDm = computed<Rec[]>(() => data.value?.pmi ?? [])
const cycle = computed<CycleFrame | null>(() => data.value?.cycle ?? null)
const detailDm = computed<Rec[]>(() => data.value?.detail ?? [])
const stockEvidence = computed(() => latestJoint(detailDm.value, ['new_orders', 'production', 'raw_material_inventory', 'finished_goods_inventory']))
const inventoryAxes = computed(() => (cycle.value?.series ?? []).map(r => ({ ...r,
  production_gap: typeof r.ip_yoy === 'number' && typeof r.ip_trend === 'number' ? r.ip_yoy - r.ip_trend : null,
})))
const modelPeriod = computed(() => cycle.value?.series.at(-1))

const ipOpt = themedOption(() => {
  const option = buildDualAxisLine(ipDm.value, 'pmi_official', 'ip_yoy')
  const joint: ScatterSeriesOption = {
    name: '工业增加值 1–2 月合报 (%)', type: 'scatter', yAxisIndex: 1,
    symbol: 'diamond', symbolSize: 9,
    data: ipDm.value.flatMap((r): [string, number][] =>
      String(r.date).slice(5, 7) === '02' && typeof r.ip_cumulative === 'number'
        ? [[String(r.date), r.ip_cumulative]] : []),
  }
  if (Array.isArray(option.series)) option.series.push(joint)
  return option
})
const quadOpt = themedOption(() => buildScatterQuadrant(inventoryAxes.value, 'pmi_used', 'production_gap', '制造业 PMI（点）', '工业同比减趋势（百分点）', 0, 50))
const pmiOpt = themedOption(() => (buildMultiLine(pmiDm.value, [{ col: 'pmi_official', name: '官方制造业' }, { col: 'pmi_caixin', name: 'RatingDog 制造业' }, { col: 'pmi_non_mfg', name: '官方非制造业' }, { col: 'pmi_caixin_svc', name: 'RatingDog 服务业' }], '', 50)))
const detailOpt = themedOption(() => (buildMultiLine(detailDm.value, [
  { col: 'new_orders', name: '新订单' },
  { col: 'production', name: '生产' },
  { col: 'raw_material_inventory', name: '原材料库存' },
  { col: 'finished_goods_inventory', name: '产成品库存' },
], '', 50)))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">库存周期</h1>
      <div v-if="cycle?.latest_phase" class="inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2 tnum">
        <span class="w-2 h-2 rounded-full" :style="{ background: phaseColor(cycle.latest_phase) }" />
        <span>{{ String(modelPeriod?.date ?? '').slice(0, 7) }}：<b class="text-text">{{ cycle.latest_phase === 'insufficient_data' ? '数据不足' : phaseLabel(cycle.latest_phase) }}</b></span>
        <span v-if="stockEvidence" class="text-text-3">订单 {{ fmt(stockEvidence.values[0]) }} · 生产 {{ fmt(stockEvidence.values[1]) }} · 原材料 {{ fmt(stockEvidence.values[2]) }} · 产成品 {{ fmt(stockEvidence.values[3]) }}</span>
        <span v-if="Number(modelPeriod?.pmi_stale_months) > 0" class="text-warn">（沿用 {{ modelPeriod?.pmi_stale_months }} 月前 PMI）</span>
      </div>
    </header>

    <div class="grid grid-cols-1 xl:grid-cols-2 gap-5">
      <GraphCard title="PMI vs 工业增加值同比" tip="折线仅画单月同比；菱形为 1–2 月累计同比合报值（不进入库存相位判定）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="ipOpt" group="inv-m" height="330px" />
      </GraphCard>
      <GraphCard title="库存周期四象限" tip="横轴为制造业 PMI（50 荣枯线），纵轴为工业增加值同比减 6 月均值。以产出代理生产、PMI 代理需求，非直接实物库存统计。" :loading="loading" :error="error" @retry="load">
        <EChart :option="quadOpt" :not-merge="true" height="330px" />
      </GraphCard>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="PMI 订单、生产与库存分项" tip="NBS 制造业 PMI 分项（13 个滚动月累积）：订单强于生产且库存低位偏向主动补库，订单走弱而产成品累库偏向被动补库。" :loading="loading" :error="error" @retry="load">
        <EChart :option="detailOpt" group="inv-m" height="300px" />
      </GraphCard>
      <GraphCard title="PMI：官方与民间调查" tip="官方制造/非制造 vs RatingDog 制造/服务业（50 荣枯线）；不同样本口径分开比较。" :loading="loading" :error="error" @retry="load">
        <EChart :option="pmiOpt" group="inv-m" height="300px" />
      </GraphCard>
    </div>

    <SectionCommentary section="inventory" />
  </div>
</template>
