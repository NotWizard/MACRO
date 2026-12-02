import { useCallback, useEffect, useRef } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/coss/ui/button'
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from '@/coss/ui/empty'
import { useMacroCommentary } from './macro/useMacroCommentary'
import { restoreReportFocus } from './macro/Commentary'
import { ReportText } from './macro/ReportText'

export default function MacroReport() {
  const { data, message, retry } = useMacroCommentary()
  const location = useLocation()
  const navigate = useNavigate()
  const title = useRef<HTMLHeadingElement>(null)
  const close = useCallback(() => {
    restoreReportFocus()
    if (location.state?.reportFromOverview) void navigate(-1)
    else void navigate('/overview', { replace: true })
  }, [location.state, navigate])
  useEffect(() => {
    title.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [close])
  const p = data?.provenance
  return (
    <div className="min-h-full bg-bg">
      <header className="border-b border-border px-4 py-4 sm:px-6">
        <div className="max-w-[980px] mx-auto flex items-start justify-between gap-3">
          <div>
            <h1 ref={title} tabIndex={-1} className="font-editorial text-xl font-bold text-text">
              中国宏观分析报告{data?.stale ? ' · 历史版本' : ''}
            </h1>
            {p && (
              <p className="mt-1 text-xs text-text-3">
                {[
                  p.generated_at && '生成 ' + p.generated_at,
                  p.data_as_of?.macro_score && '评分基准月 ' + p.data_as_of.macro_score,
                  p.model,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
          </div>
          <Button aria-label="关闭完整报告并返回综合概览" onClick={close}>
            关闭
          </Button>
        </div>
      </header>
      <article className="max-w-[940px] mx-auto p-4 sm:p-8">
        {message && (
          <p role="alert" className="mb-3 text-sm text-down">
            {message} <Button onClick={retry}>重新读取</Button>
          </p>
        )}
        {data?.report ? (
          <>
            {data.status === 'generating' && (
              <p role="status" className="mb-4 text-accent">
                新版本正在生成，当前显示上一版报告。
              </p>
            )}
            {data.stale && (
              <p role="status" className="mb-4 rounded-lg bg-warn-soft p-3 text-warn">
                这份报告与当前数据或配置不一致，仅供回看。评分基准月：{p?.data_as_of?.macro_score ?? '—'}。
              </p>
            )}
            <div className="bg-card border border-border rounded-xl px-5 py-6 sm:px-12 sm:py-11">
              <ReportText text={data.report} />
            </div>
            <div className="mt-4 text-right">
              <Button onClick={close}>关闭报告</Button>
            </div>
          </>
        ) : (
          <Empty role="status">
            <EmptyHeader>
              <EmptyTitle>
                {!data
                  ? message
                    ? '完整报告加载失败'
                    : '读取报告中…'
                  : data.status === 'generating'
                    ? '完整报告生成中…'
                    : data.status === 'error'
                      ? '完整报告加载失败'
                      : '本批次暂无完整报告'}
              </EmptyTitle>
              <EmptyDescription>
                {data?.report_msg || data?.msg || (data && '可从综合概览的「重新分析」生成摘要和完整报告。')}
              </EmptyDescription>
            </EmptyHeader>
            {data?.hint && (
              <Link className="text-accent underline" to={data.hint}>
                前往 AI 设置
              </Link>
            )}
            <Button onClick={close}>返回综合概览</Button>
          </Empty>
        )}
      </article>
    </div>
  )
}
