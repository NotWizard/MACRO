// Refresh store — drives the SSE progress bar + manifest result + sources health.
// Two independent datasets share one store so a page can never own refresh state
// privately (FE-H4: CrclMonitor did, so the global bar's buttons were dead and a
// second concurrent collection could be started by navigating away and back):
//   · macro  → POST /refresh      + /refresh/stream?job_id=…      → lastRefreshedAt
//   · crcl   → POST /crcl/refresh + /crcl/refresh/stream?job_id=… → crclRefreshedAt
import { external } from './external'
import { api, BASE, invalidateCache } from '../api/client'
import type { SourcesHealth } from '../api/types'

export type RefreshKind = 'macro' | 'crcl'

export function createRefreshStore() {
  type Result = { msg: string; ts: string | null } | null
  const store = external({
    running: false,
    progress: 0,
    kind: 'macro' as RefreshKind,
    lastResult: null as Result,
    lastCrclResult: null as Result,
    lastRefreshedAt: 0,
    crclRefreshedAt: 0,
    health: null as SourcesHealth | null,
  })
  let abortController: AbortController | null = null

  async function loadStatus() {
    try {
      const r = await api.getRefreshStatus()
      store.set({ lastResult: { msg: r.msg, ts: r.ts } })
      // The server may be busy with a CLI run (or a different tab) this
      // client cannot subscribe to/cancel. Only stream() owns local running.
    } catch {
      // offline / backend down — don't crash onMounted
      store.set({ lastResult: { msg: '后端未连接', ts: null } })
    }
    loadHealth()
  }

  async function loadHealth() {
    try {
      store.set({ health: await api.getSourcesHealth() })
    } catch {
      store.set({ health: null }) // 后端不可达 → 灰点
    }
  }

  // The dataset changed → every cached response is now potentially stale.
  function markRefreshed(k: RefreshKind) {
    invalidateCache()
    store.set(k === 'crcl' ? { crclRefreshedAt: Date.now() } : { lastRefreshedAt: Date.now() })
  }

  // SSE-driven refresh, two steps since F4:
  //   1. POST /refresh (or /crcl/refresh) — the ONLY thing that starts work; it
  //      carries the local capability token and returns a job_id;
  //   2. GET …/refresh/stream?job_id=… — a pure subscription.
  // That split is what makes an <img src=".../refresh/stream"> or a browser
  // prefetch harmless: a GET without a minted job_id can no longer collect.
  // macro full=true 追加 ?full=1 绕过发布日历（全量抓取）。
  async function stream(full = false, k: RefreshKind = 'macro') {
    if (store.get().running) return
    abortController = new AbortController()
    store.set({ running: true, kind: k, progress: 0 })
    const result = (value: Result) =>
      store.set(k === 'crcl' ? { lastCrclResult: value } : { lastResult: value })
    try {
      const started = k === 'crcl' ? await api.triggerCrclRefresh() : await api.triggerRefresh(full)
      if (!started.job_id) {
        // busy / pool saturated — the backend already said why in msg
        result({ msg: started.msg ?? '刷新未启动', ts: started.ts ?? null })
        return
      }
      const base = k === 'crcl' ? '/crcl/refresh/stream' : '/refresh/stream'
      const path = `${base}?job_id=${encodeURIComponent(started.job_id)}`
      const resp = await fetch(`${BASE}${path}`, {
        signal: abortController.signal,
      })
      if (!resp.ok || !resp.body) {
        result({ msg: `刷新失败: HTTP ${resp.status}`, ts: null })
        return
      }
      const reader = resp.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      let sawDone = false
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const events = buf.split('\n\n')
        buf = events.pop() ?? ''
        for (const ev of events) {
          const line = ev.split('\n').find((l) => l.startsWith('data: '))
          if (!line) continue
          // a single malformed event must not kill the whole stream
          try {
            const payload = JSON.parse(line.slice(6))
            if (payload.progress !== undefined) store.set({ progress: payload.progress })
            if (payload.done) {
              sawDone = true
              result({
                msg: payload.result?.msg ?? (k === 'crcl' ? 'CRCL 采集完成' : '刷新完成'),
                ts: payload.result?.ts ?? null,
              })
              markRefreshed(k)
              loadHealth() // manifest 已变，健康灯同步
            }
          } catch {
            /* skip unparseable SSE event */
          }
        }
      }
      // 流被对端提前关闭（未收到 done）——不谎报成功，但仍让页面重取已落库的部分
      if (!sawDone) {
        result({ msg: '采集流意外结束，结果可能不完整', ts: null })
        markRefreshed(k)
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') {
        result({ msg: '已停止接收进度；后台任务可能仍在运行', ts: null })
      } else {
        result({ msg: `刷新异常: ${(e as Error).message}`, ts: null })
      }
    } finally {
      store.set({ running: false })
      abortController = null
    }
  }

  function cancel() {
    abortController?.abort()
  }

  return { ...store, loadStatus, loadHealth, stream, cancel }
}
export const refresh = createRefreshStore()
