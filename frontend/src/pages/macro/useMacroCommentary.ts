import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '@/api/client'
import type { Commentary } from '@/api/types'
import { useRefresh } from '@/react/state'

// These readers are separate routes: keep the last good text between them,
// revalidate on entry. At most one mounted reader owns the polling loop.
let cached: Commentary | null = null
const INTERVAL = 2000
const DEADLINE = 20 * 60 * 1000
export function useMacroCommentary() {
  const { lastRefreshedAt } = useRefresh()
  const [data, setData] = useState<Commentary | null>(cached)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const run = useRef<((write: boolean) => Promise<void>) | null>(null)
  useEffect(() => {
    let request: AbortController | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let deadline = 0
    function poll() {
      if (Date.now() >= deadline) {
        setBusy(false)
        setMessage('等待生成已超过 20 分钟，请重试读取。')
        return
      }
      timer = setTimeout(() => void load(false), INTERVAL)
    }
    async function load(write: boolean) {
      clearTimeout(timer)
      request?.abort()
      const current = new AbortController()
      request = current
      if (write) {
        setBusy(true)
        setMessage('')
        deadline = Date.now() + DEADLINE
      }
      try {
        const next = await (write
          ? api.regenerateCommentary({ signal: current.signal })
          : api.getCommentary({ signal: current.signal }))
        if (current.signal.aborted) return
        cached = next
        setData(next)
        setMessage('')
        setBusy(next.status === 'generating')
        if (next.status === 'generating') {
          if (!deadline) deadline = Date.now() + DEADLINE
          poll()
        } else deadline = 0
      } catch (e) {
        if (current.signal.aborted) return
        // A POST can time out locally while inference continues. Recheck via GET only.
        if (write && !(e instanceof ApiError && e.kind === 'timeout')) deadline = 0
        setMessage((e instanceof Error ? e.message : '暂时取不到评论') + (deadline ? ' · 继续读取生成状态…' : ''))
        if (deadline) poll()
        else setBusy(false)
      }
    }
    run.current = load
    void load(false)
    return () => {
      run.current = null
      clearTimeout(timer)
      request?.abort()
    }
  }, [lastRefreshedAt, version])
  return { data, message, busy, retry: () => setVersion((v) => v + 1), regenerate: () => void run.current?.(true) }
}
