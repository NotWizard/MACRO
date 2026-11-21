<script setup lang="ts">
import { markRaw, computed, ref } from 'vue'
import { api } from '@/api/client'
import { useAsyncData } from '@/composables/useAsyncData'
import { useFiltersStore } from '@/stores/filters'
import { useRefreshStore } from '@/stores/refresh'
import SectionCommentary from '@/components/layout/SectionCommentary.vue'
import { buildCreditM2Chart, buildCreditImpulseChart, buildBarLineCombo, buildMultiLine, buildSpreadChart } from '@/components/charts/options'
import EChart from '@/components/charts/EChart.vue'
import GraphCard from '@/components/layout/GraphCard.vue'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { CycleFrame } from '@/api/types'
import { themedOption } from '@/composables/useThemedOption'
import { loanComparison } from './macroEvidence'

const filters = useFiltersStore()
const refresh = useRefreshStore()
type Rec = Record<string, string | number | null>

const { data, errorText: error, loading, retry: load } = useAsyncData(async (signal) => {
  const [m12, sp, sf, nc, cc] = await Promise.all([
    api.getDerivedMonthly(filters.start ?? '1996-12-01', filters.end ?? undefined, 'date,m1_yoy,m2_yoy', true, { signal }),
    api.getDerivedMonthly(filters.start ?? '1996-12-01', filters.end ?? undefined, 'date,m2_m1_spread', true, { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,total,sf_stock_yoy', false, { signal }),
    api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,new_rmb_loan,loan_yoy,loan_yoy_change', false, { signal }),
    api.getCycle('credit', filters.start ?? undefined, filters.end ?? undefined, { signal }),
  ])
  return {
    m1m2: markRaw(m12.records), spread: markRaw(sp.records),
    sf: markRaw(sf.records), nc: markRaw(nc.records), credit: markRaw(cc),
  }
}, { watch: [() => filters.start, () => filters.end, () => refresh.lastRefreshedAt] })

const m1m2Dm = computed<Rec[]>(() => data.value?.m1m2 ?? [])
const spreadDm = computed<Rec[]>(() => data.value?.spread ?? [])
const sfDm = computed<Rec[]>(() => data.value?.sf ?? [])
const ncDm = computed<Rec[]>(() => data.value?.nc ?? [])
const credit = computed<CycleFrame | null>(() => data.value?.credit ?? null)
const latestLoan = computed(() => ncDm.value.findLast((row) => typeof row.new_rmb_loan === 'number'))
const loanNote = computed(() => {
  const row = latestLoan.value
  const comparison = row && loanComparison(row)
  if (!row || !comparison) return ''
  return `${String(row.date).slice(0, 7)}：${comparison}。`
})
const loanMode = ref<'amount' | 'percent'>('amount')

const m2Opt = themedOption(() => (buildCreditM2Chart(m1m2Dm.value, credit.value?.series ?? [])))
const m1m2Opt = themedOption(() => buildMultiLine(m1m2Dm.value, [
  { col: 'm1_yoy', name: 'M1 同比' }, { col: 'm2_yoy', name: 'M2 同比' },
], '%', 0, '零线'))
const spreadOpt = themedOption(() => (buildSpreadChart(spreadDm.value, 'm2_m1_spread')))
const impulseOpt = themedOption(() => (buildCreditImpulseChart(credit.value?.series ?? [])))
const sfOpt = themedOption(() => (buildBarLineCombo(sfDm.value, 'total', 'sf_stock_yoy', '当月社融增量', '近 12 月累计增量同比', '亿元', '%')))
const ncOpt = themedOption(() => loanMode.value === 'amount'
  ? buildMultiLine(ncDm.value, [{ col: 'new_rmb_loan', name: '本期新增贷款' }, { col: 'loan_yoy_change', name: '较上年同月多增／少增' }], '亿元', 0, '零线')
  : buildBarLineCombo(ncDm.value, 'new_rmb_loan', 'loan_yoy', '当月新增贷款', '按上年绝对值计算的同比变动', '亿元', '%', loanComparison))
</script>

<template>
  <div class="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
    <header class="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
      <h1 class="font-editorial text-2xl font-bold text-text">信用周期</h1>
      <div v-if="credit?.latest_phase" class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2 tnum">
        <span class="w-2 h-2 rounded-full" :style="{ background: phaseColor(credit.latest_phase) }" />
        <span>当前阶段：<b class="text-text">{{ phaseLabel(credit.latest_phase) }}</b></span>
        <span v-if="credit.latest_value != null" class="text-text-3">M2 同比 {{ credit.latest_value.toFixed(1) }}%</span>
      </div>
    </header>

    <GraphCard title="M2 同比与趋势" tip="M2 同比增速 vs 12 月均线趋势；背景色为信用周期宽松/紧缩阶段。1992–1996 仅年度结存。" :loading="loading" :error="error" @retry="load">
      <EChart :option="m2Opt" group="credit-m" height="340px" />
    </GraphCard>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="M1 vs M2 同比" tip="M1 反映企业活期存款与资金活化程度。" :loading="loading" :error="error" @retry="load">
        <EChart :option="m1m2Opt" group="credit-m" height="290px" />
      </GraphCard>
      <GraphCard title="M2−M1 剪刀差" tip="M2 同比减 M1 同比（百分点）。>0 资金定期化偏强；0 线为增速持平。" :loading="loading" :error="error" @retry="load">
        <EChart :option="spreadOpt" group="credit-m" height="290px" />
      </GraphCard>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <GraphCard title="信贷脉冲（M2 趋势偏离）" tip="M2 同比减去其 12 月移动平均（百分点）。" :loading="loading" :error="error" @retry="load">
        <EChart :option="impulseOpt" group="credit-m" height="290px" />
      </GraphCard>
      <GraphCard title="社会融资规模：增量与增量同比" tip="柱为当月社融增量（亿元），线为近 12 个月累计增量同比（非官方存量同比）；双轴共用零线。" :loading="loading" :error="error" @retry="load">
        <EChart :option="sfOpt" group="credit-m" height="290px" />
      </GraphCard>
    </div>

    <GraphCard title="新增人民币贷款与同比" tip="金额视图中负值表示净减少；百分比视图按（本期 − 上年同月）÷ |上年同月| 计算，零基数不报比例。" :loading="loading" :error="error" @retry="load">
      <template #actions>
        <div class="flex items-center rounded-md border border-border p-0.5 text-[11px]" role="group" aria-label="新增贷款比较口径">
          <button v-for="mode in (['amount', 'percent'] as const)" :key="mode" type="button" :aria-pressed="loanMode === mode"
            class="rounded px-2 py-0.5 transition-colors" :class="loanMode === mode ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text-2'"
            @click="loanMode = mode">{{ mode === 'amount' ? '金额差额' : '同比%' }}</button>
        </div>
      </template>
      <p v-if="loanNote" class="mb-2 text-xs text-text-3 tnum">{{ loanNote }}</p>
      <EChart :option="ncOpt" :not-merge="true" group="credit-m" height="300px" />
    </GraphCard>

    <SectionCommentary section="credit" />
  </div>
</template>
