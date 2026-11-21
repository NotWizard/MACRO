<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useRefreshStore } from '@/stores/refresh'
import { useFiltersStore, type Preset } from '@/stores/filters'
import { themeMode, toggleTheme } from '@/stores/theme'
import HealthLight from './HealthLight.vue'

const refresh = useRefreshStore()
const filters = useFiltersStore()
const route = useRoute()
const router = useRouter()
const pages = router.options.routes.filter(r => r.meta?.title && r.path !== '/overview/report')
function navigate(event: Event) {
  void router.push((event.target as HTMLSelectElement).value)
}
onMounted(() => refresh.loadStatus())

const presets: Exclude<Preset, 'CUSTOM'>[] = ['1Y', '3Y', '5Y', '10Y', '20Y', 'ALL']
const showCustom = ref(false)
const customStart = ref(filters.start?.slice(0, 7) ?? '')
const customEnd = ref(filters.end?.slice(0, 7) ?? '')
const fullRefresh = ref(false)

const showDateFilter = computed(() => route.meta.dateFilter !== false)
const refreshKind = computed(() => route.meta.refreshKind === undefined ? 'macro' : route.meta.refreshKind)
const canRefresh = computed(() => refreshKind.value !== null)
const busyElsewhere = computed(() => refresh.running && refresh.kind !== refreshKind.value)
const runningHere = computed(() => refresh.running && refresh.kind === refreshKind.value)
const lastResult = computed(() => refreshKind.value === 'crcl' ? refresh.lastCrclResult : refreshKind.value === 'macro' ? refresh.lastResult : null)

const contextTitle = computed(() => {
  if (route.path === '/ai-compute') return 'AI 算力全景 · 只读研究看板'
  if (route.path === '/ai-settings') return 'AI 模型与模板配置'
  if (route.path === '/overview/report') return '中国宏观分析报告'
  if (refreshKind.value === 'crcl') return 'Circle (CRCL) 双曲线监控'
  return ''
})

function selectPreset(p: Exclude<Preset, 'CUSTOM'>) {
  showCustom.value = false
  filters.applyPreset(p)
}

function toggleCustom() {
  showCustom.value = !showCustom.value
  if (showCustom.value) {
    customStart.value = filters.start?.slice(0, 7) ?? ''
    customEnd.value = filters.end?.slice(0, 7) ?? ''
  }
}

function applyCustom() {
  filters.setCustomRange(customStart.value || null, customEnd.value || null)
  showCustom.value = false
}

function clearCustom() {
  customStart.value = ''
  customEnd.value = ''
  filters.applyPreset('ALL')
  showCustom.value = false
}

function trigger() {
  const k = refreshKind.value
  if (k === null) return
  refresh.stream(k === 'macro' ? fullRefresh.value : false, k)
}
</script>

<template>
  <div class="sticky top-0 z-[110] flex flex-wrap items-center gap-x-2.5 gap-y-2 px-4 py-2 bg-surface/90 backdrop-blur-md border-b border-border sm:flex-nowrap sm:gap-3 sm:px-6">
    <select class="md:hidden max-w-[9.5rem] min-h-9 rounded-md border border-border bg-card px-2 text-xs text-text" aria-label="切换功能板块" :value="route.path === '/overview/report' ? '/overview' : route.path" @change="navigate">
      <option v-for="page in pages" :key="page.path" :value="page.path">{{ page.meta?.title }}</option>
    </select>

    <!-- 宏观日期预设 + 自定义区间 -->
    <div v-if="showDateFilter" class="relative flex items-center gap-1.5">
      <div class="flex items-center rounded-lg border border-border p-0.5 gap-0.5" role="group" aria-label="日期范围">
        <button
          v-for="p in presets" :key="p"
          type="button"
          class="px-2 py-1 text-[11px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap"
          :class="filters.preset === p
            ? 'bg-accent-soft text-accent'
            : 'text-text-3 hover:text-text-2'"
          :aria-pressed="filters.preset === p"
          @click="selectPreset(p)"
        >{{ p === 'ALL' ? '全部' : p }}</button>
        <button
          type="button"
          class="px-2 py-1 text-[11px] font-medium rounded-md transition-colors duration-150 whitespace-nowrap"
          :class="filters.preset === 'CUSTOM' || showCustom
            ? 'bg-accent-soft text-accent'
            : 'text-text-3 hover:text-text-2'"
          :aria-expanded="showCustom"
          @click="toggleCustom"
        >{{ filters.preset === 'CUSTOM' ? `${filters.start?.slice(0, 7) ?? '…'}~${filters.end?.slice(0, 7) ?? '今'}` : '自定义' }}</button>
      </div>

      <div
        v-if="showCustom"
        role="dialog"
        aria-label="自定义起止月份"
        class="absolute left-0 top-full mt-2 z-[125] flex flex-wrap items-center gap-2 rounded-xl border border-border-hi bg-card p-3 shadow-lg text-xs"
      >
        <label class="flex items-center gap-1 text-text-3">起
          <input v-model="customStart" type="month" class="rounded border border-border bg-surface px-2 py-1 text-text tnum" aria-label="开始月份">
        </label>
        <label class="flex items-center gap-1 text-text-3">止
          <input v-model="customEnd" type="month" class="rounded border border-border bg-surface px-2 py-1 text-text tnum" aria-label="结束月份">
        </label>
        <button type="button" class="px-2.5 py-1 rounded-md bg-accent text-accent-ink font-medium" @click="applyCustom">应用</button>
        <button type="button" class="px-2 py-1 rounded-md border border-border text-text-2 hover:text-text" @click="clearCustom">重置</button>
      </div>
    </div>

    <div v-else-if="contextTitle" class="hidden md:block shrink-0 text-xs font-medium text-text-3">
      {{ contextTitle }}
    </div>

    <div v-if="showDateFilter" class="hidden sm:block shrink-0 w-px h-4 bg-border" />

    <HealthLight v-if="refreshKind === 'macro'" />

    <div v-if="canRefresh" class="flex items-center gap-1.5 shrink-0">
      <div v-if="refreshKind === 'macro'" class="hidden sm:flex items-center rounded-lg border border-border p-0.5 text-[11px]" role="group" aria-label="刷新模式">
        <button
          type="button"
          class="px-2 py-1 rounded-md transition-colors"
          :class="!fullRefresh ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text-2'"
          :aria-pressed="!fullRefresh"
          @click="fullRefresh = false"
        >增量</button>
        <button
          type="button"
          class="px-2 py-1 rounded-md transition-colors"
          :class="fullRefresh ? 'bg-accent-soft text-accent font-medium' : 'text-text-3 hover:text-text-2'"
          :aria-pressed="fullRefresh"
          @click="fullRefresh = true"
        >全量</button>
      </div>
      <button
        type="button"
        class="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all duration-150 disabled:cursor-not-allowed active:scale-[0.98] whitespace-nowrap"
        :class="refresh.running
          ? 'border border-border text-text-3 cursor-wait'
          : 'bg-accent text-accent-ink hover:bg-accent-hi'"
        :disabled="refresh.running"
        :title="busyElsewhere ? '另一项采集正在进行，请稍候' : undefined"
        @click="trigger"
      >
        <span v-if="runningHere" class="inline-block w-3 h-3 rounded-full border-2 border-accent-ink/30 border-t-accent-ink animate-spin" aria-hidden="true" />
        {{ runningHere ? '采集中…' : busyElsewhere ? '其他采集中…' : (refreshKind === 'crcl' ? '采集 CRCL' : (fullRefresh ? '全量刷新' : '刷新数据')) }}
      </button>
      <button
        v-if="refresh.running"
        type="button"
        class="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-border-hi text-text-2 hover:border-accent transition-colors duration-150"
        @click="refresh.cancel()"
      >取消</button>
    </div>

    <div v-if="refresh.running" class="flex-1 max-w-[200px] h-1 bg-border rounded-full overflow-hidden" role="progressbar" :aria-valuenow="Math.round(refresh.progress*100)" aria-valuemin="0" aria-valuemax="100">
      <div class="h-full bg-accent rounded-full transition-all duration-200" :style="{ width: (refresh.progress * 100).toFixed(0) + '%' }" />
    </div>
    <div v-else-if="lastResult" role="status" aria-live="polite" :title="lastResult.msg" class="min-w-0 flex-1 text-[11px] text-text-3 truncate">
      {{ lastResult.msg }}{{ lastResult.ts ? ' · ' + lastResult.ts.replace('T', ' ') : '' }}
    </div>
    <div v-else class="flex-1" />

    <button
      type="button"
      class="ml-auto shrink-0 w-8 h-8 flex items-center justify-center rounded-lg border border-border text-text-3 hover:text-text hover:border-border-hi transition-colors duration-150"
      :aria-label="themeMode === 'dark' ? '切换为亮色主题' : '切换为暗色主题'"
      :title="themeMode === 'dark' ? '切换为亮色主题' : '切换为暗色主题'"
      @click="toggleTheme()"
    >
      <svg v-if="themeMode === 'dark'" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" stroke-linecap="round" />
      </svg>
      <svg v-else class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" stroke-linejoin="round" />
      </svg>
    </button>
  </div>
</template>
