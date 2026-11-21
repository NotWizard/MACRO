<script setup lang="ts">
import { toRef } from 'vue'
import { RouterLink } from 'vue-router'
import { useCountUp } from '@/composables/useCountUp'
import ChartTip from '@/components/controls/ChartTip.vue'

export interface TileDelta {
  text: string
  dir?: 'up' | 'down' | 'flat'
}

const props = withDefaults(defineProps<{
  label: string
  value: number | null
  suffix?: string
  period?: string | null
  accent?: boolean
  tip?: string
  deltas?: TileDelta[]
  digits?: number
  to?: string
}>(), { digits: 1 })

const display = useCountUp(toRef(() => props.value), 600, props.digits)
</script>

<template>
  <div class="card-elevated group bg-card border border-border rounded-xl px-4 pt-3.5 pb-3 transition-all duration-150 hover:border-border-hi hover:bg-card-hover">
    <div class="flex items-start justify-between gap-1 text-[11px] font-medium text-text-3 tracking-wide">
      <span>{{ label }}<ChartTip v-if="tip" :text="tip" /></span>
      <RouterLink
        v-if="to"
        :to="to"
        class="shrink-0 text-[11px] text-text-3 hover:text-accent transition-transform duration-150 group-hover:translate-x-0.5"
        :aria-label="`查看${label}详情`"
      >→</RouterLink>
    </div>
    <component
      :is="to ? RouterLink : 'div'"
      :to="to"
      class="block mt-1.5 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      <div class="text-[26px] font-extrabold tnum leading-tight" :class="accent ? 'text-accent' : 'text-text'">
        {{ display }}<span v-if="suffix" class="text-[13px] font-medium text-text-3 ml-0.5">{{ suffix }}</span>
      </div>
      <div v-if="period" class="mt-1 text-[11px] tnum text-text-3">{{ period }}</div>
      <div v-if="deltas?.length" class="flex flex-wrap gap-x-2.5 gap-y-0.5 mt-1.5 text-xs tnum leading-normal">
        <span
          v-for="(d, i) in deltas"
          :key="i"
          class="text-pretty"
          :class="d.dir === 'up' ? 'text-up' : d.dir === 'down' ? 'text-down' : 'text-text-4'"
        >{{ d.dir === 'up' ? '▲' : d.dir === 'down' ? '▼' : '·' }} {{ d.text }}</span>
      </div>
    </component>
  </div>
</template>
