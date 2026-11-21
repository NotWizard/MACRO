<script setup lang="ts">
import { RouterLink, useRoute } from 'vue-router'

const route = useRoute()

type IconKey = 'overview' | 'merrill' | 'credit' | 'inventory' | 'debt' | 'estate' | 'demo' | 'fiscal' | 'compute' | 'crcl' | 'settings'

const groups: { label: string; items: { to: string; label: string; icon: IconKey }[] }[] = [
  {
    label: '宏观分析',
    items: [
      { to: '/overview', label: '综合概览', icon: 'overview' },
      { to: '/merrill-clock', label: '美林时钟', icon: 'merrill' },
      { to: '/credit-cycle', label: '信用周期', icon: 'credit' },
      { to: '/inventory-cycle', label: '库存周期', icon: 'inventory' },
      { to: '/debt-cycle', label: '债务周期', icon: 'debt' },
      { to: '/real-estate', label: '房地产市场', icon: 'estate' },
      { to: '/demographics', label: '人口与城镇化', icon: 'demo' },
      { to: '/fiscal-external', label: '财政与外需', icon: 'fiscal' },
    ],
  },
  {
    label: '追踪与配置',
    items: [
      { to: '/ai-compute', label: 'AI 算力全景', icon: 'compute' },
      { to: '/crcl-monitor', label: 'CRCL 监控', icon: 'crcl' },
      { to: '/ai-settings', label: 'AI 设置', icon: 'settings' },
    ],
  },
]

const isActive = (to: string): boolean => route.path.startsWith(to)
</script>

<template>
  <aside class="hidden md:flex w-[216px] shrink-0 h-screen bg-surface border-r border-border fixed top-0 left-0 overflow-y-auto z-[100] flex-col">
    <div class="px-5 pt-6 pb-4 border-b border-border-subtle">
      <div class="font-editorial text-xl font-bold tracking-[0.14em] text-text">MACRO</div>
      <div class="text-[11px] text-text-3 mt-1">宏观与产业研究终端</div>
    </div>

    <nav class="flex-1 px-3 py-4" aria-label="主导航">
      <div v-for="g in groups" :key="g.label" class="mt-5 first:mt-0">
        <div class="px-2.5 mb-2 text-[10px] font-semibold tracking-[0.12em] text-text-4 select-none">{{ g.label }}</div>
        <RouterLink
          v-for="it in g.items"
          :key="it.to"
          :to="it.to"
          :aria-label="it.label"
          :title="it.label"
          class="group relative flex items-center gap-2.5 px-2.5 py-[7px] mb-0.5 rounded-lg text-[13px] font-medium transition-colors duration-150"
          :class="isActive(it.to)
            ? 'bg-accent-soft text-accent'
            : 'text-text-2 hover:bg-hover-wash hover:text-text'"
        >
          <!-- 统一 1.5px 线性 SVG 图标系统 -->
          <svg
            class="w-4 h-4 shrink-0 transition-colors"
            :class="isActive(it.to) ? 'text-accent' : 'text-text-3 group-hover:text-text-2'"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.65"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <template v-if="it.icon === 'overview'">
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </template>
            <template v-else-if="it.icon === 'merrill'">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3v18M3 12h18" />
            </template>
            <template v-else-if="it.icon === 'credit'">
              <path d="M3 17l6-6 4 4 8-8" />
              <path d="M17 7h4v4" />
            </template>
            <template v-else-if="it.icon === 'inventory'">
              <path d="M21 8l-9-5-9 5v8l9 5 9-5V8z" />
              <path d="M3 8l9 5 9-5M12 13v8" />
            </template>
            <template v-else-if="it.icon === 'debt'">
              <path d="M12 3v18M5 8h14M6 8l-2 6h4l-2-6zM18 8l-2 6h4l-2-6z" />
            </template>
            <template v-else-if="it.icon === 'estate'">
              <path d="M4 21V9l6-4v16M10 13l10-5v13M4 21h16" />
              <path d="M7 12h.01M7 16h.01M14 14h.01M17 14h.01M14 17h.01M17 17h.01" />
            </template>
            <template v-else-if="it.icon === 'demo'">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
            </template>
            <template v-else-if="it.icon === 'fiscal'">
              <circle cx="12" cy="12" r="9" />
              <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
            </template>
            <template v-else-if="it.icon === 'compute'">
              <rect x="6" y="6" width="12" height="12" rx="2" />
              <rect x="10" y="10" width="4" height="4" />
              <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
            </template>
            <template v-else-if="it.icon === 'crcl'">
              <circle cx="12" cy="12" r="9" />
              <path d="M14.5 9a3.5 3.5 0 0 0-5 0c-1 1-1 5 0 6a3.5 3.5 0 0 0 5 0" />
            </template>
            <template v-else>
              <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />
            </template>
          </svg>
          <span>{{ it.label }}</span>
        </RouterLink>
      </div>
    </nav>

    <div class="px-5 py-4 border-t border-border-subtle text-[10px] text-text-4 leading-relaxed">
      <div>数据来源 · AKShare / NBS / PBoC</div>
      <div class="mt-0.5">FastAPI · Vue 3 · ECharts</div>
    </div>
  </aside>
</template>
