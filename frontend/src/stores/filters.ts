// Global date-range filter — the cross-chart linking lever.
import { external } from './external'

export type Preset = '1Y' | '3Y' | '5Y' | '10Y' | '20Y' | 'ALL' | 'CUSTOM'

function lastDayOfMonth(ym: string): string {
  const [yStr, mStr] = ym.split('-')
  const y = Number(yStr)
  const m = Number(mStr)
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return `${ym}-28`
  const d = new Date(y, m, 0).getDate()
  return `${yStr}-${mStr}-${String(d).padStart(2, '0')}`
}

export function createFilterStore() {
  const store = external({
    start: null as string | null,
    end: null as string | null,
    preset: 'ALL' as Preset,
  })
  function applyPreset(p: Preset) {
    if (p === 'ALL') {
      store.set({ preset: p, start: null, end: null })
      return
    }
    if (p === 'CUSTOM') {
      store.set({ preset: p })
      return
    }
    const now = new Date()
    const years = p === '1Y' ? 1 : p === '3Y' ? 3 : p === '5Y' ? 5 : p === '10Y' ? 10 : 20
    const y = now.getFullYear() - years
    const m = String(now.getMonth() + 1).padStart(2, '0')
    store.set({ preset: p, start: `${y}-${m}-01`, end: null })
  }

  function setCustomRange(startMonth: string | null, endMonth: string | null) {
    const s = startMonth?.trim() || null
    const e = endMonth?.trim() || null
    if (!s && !e) {
      applyPreset('ALL')
      return
    }
    store.set({
      preset: 'CUSTOM',
      start: s ? (s.length === 7 ? s + '-01' : s) : null,
      end: e ? (e.length === 7 ? lastDayOfMonth(e) : e) : null,
    })
  }
  return {
    ...store,
    applyPreset,
    setCustomRange,
    reset: () => applyPreset('ALL'),
    get start() {
      return store.get().start
    },
    get end() {
      return store.get().end
    },
    get preset() {
      return store.get().preset
    },
    get params() {
      const { start, end } = store.get()
      return { start: start ?? undefined, end: end ?? undefined }
    },
  }
}
export const filters = createFilterStore()
