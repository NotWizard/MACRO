import { describe, it, expect } from 'vitest'
import { createLoad } from '@/react/state'
import { ApiError } from '@/api/client'
describe('React route loader', () => {
  it('publishes successful and failed reads', async () => {
    const r = createLoad<number>()
    expect(r.get().loading).toBe(true)
    await r.run(async () => 1)
    expect(r.get()).toEqual({ data: 1, error: null, loading: false })
    await r.run(async () => {
      throw new ApiError('server', '请求失败')
    })
    expect(r.get()).toEqual({ data: null, error: '请求失败', loading: false })
  })
  it('can retain the last good result for an explicit same-scope refresh', async () => {
    const r = createLoad<number>()
    await r.run(async () => 1)
    await r.run(async () => {
      throw Error('offline')
    }, true)
    expect(r.get()).toEqual({ data: 1, error: 'offline', loading: false })
  })
  it('does not publish abort errors', async () => {
    const r = createLoad()
    await r.run(async () => {
      throw new ApiError('aborted', '取消')
    })
    expect(r.get().error).toBeNull()
  })
  it('an unmounted or superseded response cannot publish', async () => {
    const r = createLoad<number>()
    let finish!: () => void, signal!: AbortSignal
    const first = r.run((s) => {
      signal = s
      return new Promise((resolve) => {
        finish = () => resolve(1)
      })
    })
    await r.run(async () => 2)
    finish()
    await first
    expect(signal.aborted).toBe(true)
    expect(r.get().data).toBe(2)
    const last = r.run(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(3)
        }),
    )
    r.cancel()
    finish()
    await last
    expect(r.get().data).toBeNull()
  })
})
