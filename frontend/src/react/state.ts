import { useEffect, useRef, useState, useSyncExternalStore, type DependencyList } from 'react'
import { ApiError } from '@/api/client'
import { filters } from '@/stores/filters'
import { refresh } from '@/stores/refresh'
import { theme } from '@/stores/theme'
import { external } from '@/stores/external'

export function useFilters() {
  return {
    ...useSyncExternalStore(filters.subscribe, filters.get),
    applyPreset: filters.applyPreset,
    setCustomRange: filters.setCustomRange,
    params: filters.params,
  }
}
export const useRefresh = () => useSyncExternalStore(refresh.subscribe, refresh.get)
export const useTheme = () => useSyncExternalStore(theme.subscribe, theme.get).mode

// Only the current request may publish. Abort also frees the browser connection
// when a route or history filter changes, even if the server continues its work.
export function createLoad<T>() {
  const store = external({ data: null as T | null, error: null as string | null, loading: true })
  let active: AbortController | undefined
  const cancel = () => {
    active?.abort()
    active = undefined
  }
  async function run(fetcher: (signal: AbortSignal) => Promise<T>, keepData = false) {
    cancel()
    const own = (active = new AbortController())
    store.set({ loading: true, error: null, ...(keepData ? {} : { data: null }) })
    try {
      const data = await fetcher(own.signal)
      if (active === own) store.set({ data, loading: false })
    } catch (e) {
      if (
        active === own &&
        !(e instanceof ApiError && e.kind === 'aborted') &&
        (e as Error)?.name !== 'AbortError'
      )
        store.set({ error: e instanceof Error ? e.message : String(e), loading: false })
    }
  }
  return { ...store, run, cancel }
}
export function useLoad<T>(
  fetcher: (s: AbortSignal) => Promise<T>,
  deps: DependencyList = [],
  { keepData = false }: { keepData?: boolean } = {},
) {
  const [load] = useState(createLoad<T>)
  const current = useRef({ fetcher, keepData })
  useEffect(() => {
    current.current = { fetcher, keepData }
  })
  const [retry] = useState(() => () => load.run((s) => current.current.fetcher(s), current.current.keepData))
  useEffect(() => {
    void retry()
    return load.cancel
  }, deps)
  return { ...useSyncExternalStore(load.subscribe, load.get), retry }
}
