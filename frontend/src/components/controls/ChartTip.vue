<script setup lang="ts">
import { ref, nextTick, onScopeDispose, useId } from 'vue'

withDefaults(defineProps<{ text: string; label?: string }>(), {
  label: '查看图表说明',
})

const visible = ref(false)
const pop = ref<HTMLElement | null>(null)
const style = ref<Record<string, string>>({})
// Stable id so the trigger can point at the Teleported popup via
// aria-describedby — without it the whole data-lineage text (the only place the
// derivation is documented) is unreachable for screen readers.
const popId = `chart-tip-${useId()}`

// Teleport to <body> so NO ancestor's overflow can ever clip the popup, and
// position via the icon's viewport rect with flip/clamp — always visible.
async function show(e: MouseEvent | FocusEvent) {
  const target = e.currentTarget as HTMLElement
  const r = target.getBoundingClientRect()
  clearHide()
  visible.value = true
  await nextTick()
  const ph = pop.value?.offsetHeight ?? 100
  const pw = Math.min(340, window.innerWidth - 24)

  // prefer below the icon; flip above if it would overflow the bottom
  let top = r.bottom + 8
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8)
  // left-align with the icon, clamp into the viewport
  let left = r.left
  if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12
  if (left < 12) left = 12

  style.value = { top: `${top}px`, left: `${left}px`, width: `${pw}px` }
}

// The popup is pointer-interactive (text must be selectable), but it lives in
// <body> — so leaving the icon starts a short grace period that entering the
// popup cancels. blur / Escape close immediately.
let hideTimer: ReturnType<typeof setTimeout> | null = null
function clearHide() {
  if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
}
function scheduleHide() {
  clearHide()
  hideTimer = setTimeout(() => { visible.value = false; hideTimer = null }, 150)
}
function hide() {
  clearHide()
  visible.value = false
}
onScopeDispose(clearHide)
</script>

<template>
  <button
    type="button"
    class="tip-trigger ml-1 text-text-3 cursor-help select-none rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
    :aria-label="label"
    :aria-expanded="visible"
    :aria-describedby="visible ? popId : undefined"
    @mouseenter="show"
    @mouseleave="scheduleHide"
    @focus="show"
    @blur="hide"
    @keydown.escape.stop="hide"
  ><svg class="tip-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.6" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="4.9" r="0.85" fill="currentColor"/><path d="M8 7.3v3.8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>
    <Teleport to="body">
      <div v-if="visible && text" :id="popId" ref="pop" role="tooltip" class="chart-tip-pop" :style="style"
           @mouseenter="clearHide" @mouseleave="hide">{{ text }}</div>
    </Teleport>
  </button>
</template>

<style scoped>
/* 触发器：SVG 图标（替代 Unicode 字形 ⓘ——字形随字体度量漂移，CJK 语境下
   align-middle 按拉丁 x-height 对齐会偏低 ~0.15em）。
   vertical-align 负补偿把图标视觉中心对齐到汉字视觉中心（基线上方 ~0.4em）。 */
.tip-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  min-height: 24px;
  appearance: none;
  border: 0;
  padding: 0;
  background: transparent;
  line-height: 0;               /* 触发盒高度 = 图标高度，不随父行高膨胀 */
  vertical-align: middle;
}
.tip-icon {
  display: block;
  width: 1.05em;                /* em 随上下文字号缩放（11px 指标瓦 ~ 14px 卡片标题） */
  height: 1.05em;
}

.chart-tip-pop {
  position: fixed;
  z-index: 9000;
  background: #1e293b;
  color: #f1f5f9;
  border: 1px solid rgba(255, 255, 255, 0.10);
  border-radius: 8px;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.5;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  white-space: pre-line;
  word-break: break-word;
  /* selectable: the tooltip documents 取数 lineage users need to read/copy */
  pointer-events: auto;
  user-select: text;
}
</style>
