<script setup lang="ts">
import { connect, use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { LineChart, BarChart, ScatterChart } from 'echarts/charts'
import {
  AriaComponent, GridComponent, TooltipComponent, LegendComponent,
  MarkAreaComponent, MarkLineComponent, DataZoomComponent,
} from 'echarts/components'
import VChart from 'vue-echarts'
import { computed, inject, markRaw, onUnmounted, ref, watch, watchEffect, type Ref } from 'vue'
import { readingSeries } from './chartReadings'
import type { EChartsOption } from 'echarts'
import type { GraphCardContext } from '@/components/layout/GraphCard.vue'

use([
  CanvasRenderer, LineChart, BarChart, ScatterChart,
  AriaComponent, GridComponent, TooltipComponent, LegendComponent,
  MarkAreaComponent, MarkLineComponent, DataZoomComponent,
])

const props = defineProps<{ option: EChartsOption; height?: string; notMerge?: boolean; group?: string }>()

const rawOption = computed(() => markRaw(props.option))
const updateOptions = computed(() => ({ notMerge: props.notMerge ?? false, lazyUpdate: true }))

const card = inject<GraphCardContext | null>('graph-card', null)
const fallbackTitle = inject<Ref<string> | null>('graph-title', null)
const title = computed(() => card?.title.value ?? fallbackTitle?.value ?? '')

const localOpen = ref(false)
const open = computed({
  get: () => (card ? card.showTable.value : localOpen.value),
  set: (v: boolean) => {
    if (card) card.showTable.value = v
    else localOpen.value = v
  },
})

const selected = ref(0)
const page = ref(0)
const sets = computed(() => readingSeries(props.option))
const series = computed(() => sets.value[selected.value])

watchEffect(() => {
  card?.setHasTableData(sets.value.length > 0)
})
watch(() => props.group, (g) => {
  if (g) connect(g)
}, { immediate: true })
onUnmounted(() => {
  card?.setHasTableData(false)
})

watch([() => props.option, selected], () => { page.value = 0; if (!series.value) selected.value = 0 })
const rows = computed(() => {
  const s = series.value
  if (!open.value || !s) return []
  const end = s.length - page.value * 24
  return Array.from({ length: Math.min(24, end) }, (_, i) => s.row(end - i - 1))
})
</script>

<template>
  <div class="relative">
    <div v-if="!card && sets.length" class="mb-1.5 flex justify-end">
      <button
        type="button"
        class="rounded-md border border-border px-2 py-0.5 text-[11px] font-medium text-text-3 hover:text-text hover:border-border-hi transition-colors"
        :aria-pressed="open"
        @click="open = !open"
      >{{ open ? '图表' : '数据表' }}</button>
    </div>
    <VChart
      v-show="!open"
      aria-hidden="true"
      :option="rawOption"
      :group="group"
      :update-options="updateOptions"
      :style="{ height: height ?? '320px', width: '100%' }"
      autoresize
    />
    <div v-if="open && series" class="overflow-x-auto rounded-lg border border-border bg-surface/50 p-3 text-xs text-text-2">
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span class="font-medium text-text">{{ title ? `${title} · ` : '' }}{{ series.name }} {{ series.unit }}</span>
        <select v-if="sets.length > 1" v-model.number="selected" aria-label="选择数据序列" class="max-w-full rounded border border-border bg-card px-2 py-1 text-text">
          <option v-for="(s,i) in sets" :key="i" :value="i">{{ s.name }}</option>
        </select>
      </div>
      <table class="w-full text-left tnum">
        <caption class="sr-only">{{ title }} · {{ series.name }}（最近观测在前）</caption>
        <thead>
          <tr class="border-b border-border text-text-3">
            <th scope="col" class="py-1.5 pr-4 font-medium">期间 / 观测</th>
            <th scope="col" class="py-1.5 font-medium text-right">数值</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(r,i) in rows" :key="i" class="border-b border-border-subtle last:border-0 hover:bg-hover-wash transition-colors">
            <td class="py-1.5 pr-4 text-text-3">{{ r.period }}</td>
            <td class="py-1.5 text-right text-text font-medium">{{ r.value }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="series.length > 24" class="mt-2 flex items-center justify-between pt-1 text-[11px]">
        <button type="button" :disabled="page === 0" class="rounded border border-border px-2 py-1 disabled:opacity-40 hover:border-border-hi" @click="page--">较新</button>
        <span class="text-text-3 tnum">{{ page + 1 }} / {{ Math.ceil(series.length / 24) }} 页（共 {{ series.length }} 期）</span>
        <button type="button" :disabled="(page+1)*24 >= series.length" class="rounded border border-border px-2 py-1 disabled:opacity-40 hover:border-border-hi" @click="page++">较早</button>
      </div>
    </div>
  </div>
</template>
