import { api } from '@/api/client'
import { buildMultiLine, buildSpreadChart, monthlySlots } from '@/components/charts/options'
import { latestJoint, fmt, signed } from './macroEvidence'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'
import { SectionCommentary } from './macro/Commentary'

import { useMemo } from 'react'

type Rec = Record<string, string | number | null>

export default function FiscalExternal() {
  const filters = useFilters()

  const refresh = useRefresh()
  const theme = useTheme()

  const {
    data,
    error,
    loading,
    retry: load,
  } = useLoad(
    async (signal) => {
      const [f, x] = await Promise.all([
        api.getTable('fiscal', filters.start ?? undefined, filters.end ?? undefined, { signal }),
        api.getTable('external_demand', filters.start ?? undefined, filters.end ?? undefined, { signal }),
      ])
      return { fiscal: monthlySlots(f.records), ext: monthlySlots(x.records) }
    },
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )

  const fiscal: Rec[] = data?.fiscal ?? []

  const ext: Rec[] = data?.ext ?? []

  const fiscalPair = latestJoint(fiscal, ['expenditure_cum_yoy', 'revenue_cum_yoy'])

  const tradePair = latestJoint(ext, ['exports_yoy', 'imports_yoy'])

  const revYoyOpt = useMemo(
    () =>
      buildMultiLine(
        fiscal,
        [
          { col: 'revenue_cum_yoy', name: '财政收入累计同比' },
          { col: 'expenditure_cum_yoy', name: '财政支出累计同比' },
        ],
        '%',
      ),
    [data, theme],
  )

  const revCumOpt = useMemo(
    () =>
      buildMultiLine(
        fiscal,
        [
          { col: 'revenue_cum', name: '财政收入(累计)' },
          { col: 'expenditure_cum', name: '财政支出(累计)' },
        ],
        '亿元',
      ),
    [data, theme],
  )

  const tradeYoyOpt = useMemo(
    () =>
      buildMultiLine(
        ext,
        [
          { col: 'exports_yoy', name: '出口同比(美元)' },
          { col: 'imports_yoy', name: '进口同比(美元)' },
        ],
        '%',
        0,
        '零线',
      ),
    [data, theme],
  )

  const balanceOpt = useMemo(() => buildSpreadChart(ext, 'trade_balance', '贸易差额', '亿美元', 0), [data, theme])

  const ismOpt = useMemo(
    () => buildMultiLine(ext, [{ col: 'us_ism_pmi', name: '美国ISM制造业PMI' }], '', 50),
    [data, theme],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">财政与外需</h1>
        {data ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-2 tnum">
            {fiscalPair ? (
              <span className="px-3 py-1 rounded-lg bg-card border border-border">
                {fiscalPair.period} 财政：支出 {fmt(fiscalPair.values[0])}% · 收入 {fmt(fiscalPair.values[1])}%（差{' '}
                {signed(fiscalPair.values[0] - fiscalPair.values[1])}pp）{' '}
              </span>
            ) : null}
            {tradePair ? (
              <span className="px-3 py-1 rounded-lg bg-card border border-border">
                {tradePair.period} 贸易：出口 {fmt(tradePair.values[0])}% · 进口 {fmt(tradePair.values[1])}%{' '}
              </span>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="财政收支累计同比"
          tip="国家一般公共预算收支年初至今累计同比（%）；未单列 1 月不拆分；同月收支增速差不等于实际赤字额。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={revYoyOpt} group="fe-m" height="300px" />
        </GraphCard>
        <GraphCard
          title="财政收支累计值"
          tip="国家一般公共预算收入/支出累计值（亿元）。只有 1–2 月合报的年份不画单独 1 月。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={revCumOpt} group="fe-m" height="300px" />
        </GraphCard>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="进出口同比（美元计）"
          tip="货物出口/进口美元计价当月同比增长（%）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={tradeYoyOpt} group="fe-m" height="300px" />
        </GraphCard>
        <GraphCard
          title="贸易差额"
          tip="进出口差额当期值（亿美元）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={balanceOpt} group="fe-m" height="300px" />
        </GraphCard>
      </div>
      <GraphCard
        title="美国 ISM 制造业 PMI"
        tip="外需景气参照（50 荣枯线）；按数据所属月对齐。"
        loading={loading}
        error={error}
        onRetry={load}
      >
        <EChart option={ismOpt} group="fe-m" height="280px" />
      </GraphCard>
      <SectionCommentary section="fiscal_external" />
    </div>
  )
}
