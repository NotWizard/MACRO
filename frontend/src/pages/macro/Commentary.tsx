import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '@/coss/ui/button'
import { useMacroCommentary } from './useMacroCommentary'
import { MdLiteText } from './ReportText'

const LABELS: Record<string, string> = {
  merrill: '美林时钟',
  credit: '信用周期',
  inventory: '库存周期',
  debt: '债务周期',
  real_estate: '房地产',
  fiscal_external: '财政与外需',
}
let reportReturn = false
let reportOrigin: string | null = null
export function restoreReportFocus() {
  reportReturn = true
}

function Commentary({ section }: { section?: string }) {
  const { data, message, busy, retry, regenerate } = useMacroCommentary()
  const { key } = useLocation()
  const open = useRef<HTMLAnchorElement>(null)
  const ready = data?.report_status === 'ready' && !!data.report
  useEffect(() => {
    if (!section && ready && (reportReturn || reportOrigin === key) && open.current) {
      reportReturn = false
      reportOrigin = null
      open.current.focus({ preventScroll: true })
    }
  }, [section, ready, key])
  const text = section ? data?.sections?.[section] : data?.overall
  if (section && !message && (!data || (data.status === 'ok' && !text) || (data.status === 'empty' && !data.hint)))
    return null
  const title = section ? 'AI 评论 · ' + LABELS[section] : 'AI 宏观分析评论'
  const fromLast = data?.status === 'generating' && !!text && !!data.regenerating
  const p = data?.provenance
  return (
    <section aria-label={title} className="card-elevated bg-card border border-border rounded-xl p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-border-subtle">
        <h2 className="text-sm font-semibold text-text">
          {title} {data?.stale && <small className="rounded bg-warn-soft px-2 text-warn">历史分析</small>}
        </h2>
        {!section && (
          <div className="flex flex-wrap items-center gap-2">
            {ready ? (
              <Button
                render={
                  <Link
                    data-restore-focus
                    onClick={(e) => {
                      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey)
                        reportOrigin = key
                    }}
                    ref={open}
                    to="/overview/report"
                    state={{ reportFromOverview: true }}
                  />
                }
                size="sm"
              >
                {data?.stale ? '查看旧版报告' : '查看全文'}
              </Button>
            ) : (
              <Button size="sm" disabled title={data?.report_msg || '本批次暂无全文报告'}>
                查看全文
              </Button>
            )}
            <Button disabled={busy} size="sm" onClick={regenerate}>
              {busy ? '生成中…' : '重新分析'}
            </Button>
          </div>
        )}
      </div>
      <div role="status" className="text-sm text-text-2 leading-relaxed">
        {!data ? (
          !message && '读取评论中…'
        ) : data.status === 'generating' && !fromLast ? (
          data.msg || '评论生成中…'
        ) : data.status === 'empty' ? (
          <>
            {data.msg || '暂无评论'}{' '}
            {data.hint && (
              <Link to={data.hint} className="text-accent underline">
                前往 AI 设置
              </Link>
            )}
          </>
        ) : data.status === 'error' ? (
          <span className="text-down">{data.msg || '评论生成失败'}</span>
        ) : data.stale ? (
          section ? (
            <details>
              <summary>展开旧版评论（不适用于本期）</summary>
              <MdLiteText text={text || ''} />
            </details>
          ) : (
            '上一版分析与当前数据或配置不一致。' + (fromLast ? '新版正在生成。' : '点击「重新分析」生成本期解读。')
          )
        ) : (
          <MdLiteText text={text || ''} />
        )}
      </div>
      {message && (
        <div role="alert" className="mt-2 text-sm text-down">
          {message}{' '}
          <Button size="xs" onClick={retry}>
            重新读取
          </Button>
        </div>
      )}
      {p && (data?.status === 'ok' || fromLast) && (
        <p className="mt-3 text-xs text-text-3" title={p.template_hash ? 'tpl ' + p.template_hash : undefined}>
          {[
            p.model,
            p.generated_at,
            !section && p.data_as_of?.macro_score && '基准月 ' + p.data_as_of.macro_score,
            !section && p.profile,
            fromLast && '正在重新生成',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </section>
  )
}
export const CommentaryCard = () => <Commentary />
export const SectionCommentary = ({ section }: { section: string }) => <Commentary section={section} />
