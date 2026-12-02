import type { ReactNode } from 'react'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/coss/ui/empty'
import { Button } from '@/coss/ui/button'


export function OverviewState({
  loading,
  error,
  hasData,
  empty,
  emptyTitle,
  emptyHint,
  minHeight,
  onRetry,
  children,
}: {
  loading: boolean
  error: string | null
  hasData: boolean
  empty: boolean
  emptyTitle: string
  emptyHint: string
  minHeight: string
  onRetry: () => void
  children: ReactNode
}) {
  return (
    <>
      {error && (
        <div className="mb-3 rounded-lg border border-down p-3 text-sm text-down" role="alert">
          {error}
          {hasData && ' · 显示上次成功读取的数据'}{' '}
          <Button size="sm" onClick={onRetry}>
            重试
          </Button>
        </div>
      )}
      {loading && (
        <p role="status" className="text-sm text-text-3">
          {hasData ? '更新中…' : '加载中…'}
        </p>
      )}
      {hasData &&
        (empty ? (
          <Empty style={{ minHeight }}>
            <EmptyHeader>
              <EmptyTitle>{emptyTitle}</EmptyTitle>
              <EmptyDescription>{emptyHint}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          children
        ))}
    </>
  )
}
