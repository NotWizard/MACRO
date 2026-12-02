// Immutable snapshots for React; factories also allow tests to isolate independent sessions.
export function external<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set: (patch: Partial<T>) => {
      state = { ...state, ...patch }
      listeners.forEach((fn) => fn())
    },
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
  }
}
