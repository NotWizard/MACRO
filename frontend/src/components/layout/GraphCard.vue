<script setup lang="ts">
import ChartTip from '@/components/controls/ChartTip.vue'
import { provide, ref, toRef, type Ref } from 'vue'

export interface GraphCardContext {
  title: Ref<string>
  showTable: Ref<boolean>
  setHasTableData: (has: boolean) => void
}

const props = defineProps<{ title: string; tip?: string; loading?: boolean; height?: string; error?: string | null }>()
const showTable = ref(false)
const hasTableData = ref(false)

provide('graph-title', toRef(props, 'title'))
provide<GraphCardContext>('graph-card', {
  title: toRef(props, 'title'),
  showTable,
  setHasTableData: (has: boolean) => { hasTableData.value = has },
})
defineEmits<{ retry: [] }>()
</script>

<template>
  <section class="card-elevated bg-card border border-border rounded-xl p-5 transition-colors duration-150 hover:border-border-hi">
    <div v-if="title || $slots.actions || hasTableData" class="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3.5 border-b border-border-subtle">
      <h3 v-if="title" class="inline font-editorial text-[15px] font-semibold text-text">{{ title }}<ChartTip v-if="tip" :text="tip" /></h3>
      <div class="ml-auto flex items-center gap-2">
        <slot name="actions" />
        <button
          v-if="hasTableData"
          type="button"
          class="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-medium text-text-3 hover:text-text hover:border-border-hi hover:bg-hover-wash transition-colors"
          :aria-pressed="showTable"
          :aria-label="(title || '图表') + (showTable ? '：切换回图表' : '：查看数据表')"
          @click="showTable = !showTable"
        >{{ showTable ? '图表' : '数据表' }}</button>
      </div>
    </div>
    <div class="relative" :style="{ minHeight: height ?? '320px' }">
      <slot />
      <div v-if="loading"
           class="absolute inset-0 flex items-center justify-center rounded-xl bg-card/75 text-text-3 text-xs">
        加载中…
      </div>
      <div v-else-if="error" role="alert"
           class="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl bg-card/85 text-down text-xs">
        <span>{{ error }}</span>
        <button type="button"
                class="px-3 py-1 rounded-lg border border-border text-text-2 hover:border-accent transition-colors"
                @click="$emit('retry')">
          重试
        </button>
      </div>
    </div>
  </section>
</template>
