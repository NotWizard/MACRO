// Global date-range filter — the cross-chart linking lever.
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type Preset = '1Y' | '3Y' | '5Y' | '10Y' | '20Y' | 'ALL' | 'CUSTOM'

function lastDayOfMonth(ym: string): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return `${ym}-28`
  const d = new Date(y, m, 0).getDate()
  return `${yStr}-${mStr}-${String(d).padStart(2, '0')}`
}

export const useFiltersStore = defineStore('filters', () => {
  const start = ref<string | null>(null)
  const end = ref<string | null>(null)
  const preset = ref<Preset>('ALL')

  function applyPreset(p: Preset) {
    preset.value = p
    if (p === 'ALL') { start.value = null; end.value = null; return }
    if (p === 'CUSTOM') return
    const now = new Date()
    const years = p === '1Y' ? 1 : p === '3Y' ? 3 : p === '5Y' ? 5 : p === '10Y' ? 10 : 20
    const y = now.getFullYear() - years
    const m = String(now.getMonth() + 1).padStart(2, '0')
    start.value = `${y}-${m}-01`
    end.value = null
  }

  function setCustomRange(startMonth: string | null, endMonth: string | null) {
    const s = startMonth?.trim() || null
    const e = endMonth?.trim() || null
    if (!s && !e) {
      applyPreset('ALL')
      return
    }
    preset.value = 'CUSTOM'
    start.value = s ? (s.length === 7 ? `${s}-01` : s) : null
    end.value = e ? (e.length === 7 ? lastDayOfMonth(e) : e) : null
  }

  function reset() {
    preset.value = 'ALL'
    start.value = null
    end.value = null
  }

  const params = computed(() => ({
    start: start.value ?? undefined,
    end: end.value ?? undefined,
  }))

  return { start, end, preset, applyPreset, setCustomRange, reset, params }
})
