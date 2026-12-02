import { api } from '@/api/client'
import { buildStackedArea, buildMultiLine } from '@/components/charts/options'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { CycleFrame } from '@/api/types'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'
import { SectionCommentary } from './macro/Commentary'

import { useMemo } from 'react'

type Rec = Record<string, string | number | null>

export default function DebtCycle() {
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
      const [q, rt, c, dqy] = await Promise.all([
        api.getTable('leverage', filters.start ?? undefined, filters.end ?? undefined, { signal }),
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,lpr_1y,lpr_5y,real_rate,bond_10y',
          false,
          { signal },
        ),
        api.getCycle('debt', filters.start ?? undefined, filters.end ?? undefined, { signal }),
        api.getDerivedQuarterly(filters.start ?? undefined, filters.end ?? undefined, { signal }),
      ])
      return { dq: q.records, rate: rt.records, cycle: c, dqi: dqy.records }
    },
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )

  const dq: Rec[] = data?.dq ?? []

  const rateDm: Rec[] = data?.rate ?? []

  const dqi: Rec[] = data?.dqi ?? []

  const cycle: CycleFrame | null = data?.cycle ?? null

  const stackedOpt = useMemo(() => buildStackedArea(dq, ['household', 'non_fin_corp', 'gov_total']), [data, theme])

  const govOpt = useMemo(() => buildStackedArea(dq, ['gov_central', 'gov_local']), [data, theme])

  const rateOpt = useMemo(
    () =>
      buildMultiLine(
        rateDm,
        [
          { col: 'lpr_1y', name: 'LPR 1年' },
          { col: 'lpr_5y', name: 'LPR 5年' },
          { col: 'real_rate', name: '实际利率' },
          { col: 'bond_10y', name: '10年期国债' },
        ],
        '%',
      ),
    [data, theme],
  )

  const hhOpt = useMemo(
    () =>
      buildMultiLine(
        dqi,
        [
          { col: 'household', name: '居民部门杠杆率' },
          { col: 'hh_debt_to_income', name: '居民债务收入比' },
        ],
        '%',
      ),
    [data, theme],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">债务周期</h1>
        {cycle?.latest_phase ? (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2">
            <span className="w-2 h-2 rounded-full" style={{ background: phaseColor(cycle.latest_phase) }} />
            <span>
              总体阶段：<b className="text-text">{phaseLabel(cycle.latest_phase)}</b>
            </span>
          </div>
        ) : null}
      </header>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="分部门宏观杠杆率（堆叠）"
          tip="居民 / 非金融企业 / 政府杠杆率堆叠（占 GDP %，CNBS/NIFD 口径）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={stackedOpt} group="debt-q" height="320px" />
        </GraphCard>
        <GraphCard
          title="政府杠杆：中央 vs 地方"
          tip="政府部门杠杆率拆分为中央政府与地方政府（占 GDP %）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={govOpt} group="debt-q" height="320px" />
        </GraphCard>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="利率环境"
          tip="LPR 1Y/5Y + 实际利率（LPR 1Y − CPI 同比）+ 10 年期国债收益率。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={rateOpt} height="300px" />
        </GraphCard>
        <GraphCard
          actions={
            <>
              {dqi.at(-1)?.hh_gdp_period ? (
                <span className="text-[11px] text-text-3 tnum">
                  {' '}
                  分母 {dqi.at(-1)?.hh_gdp_period} · {dqi.at(-1)?.hh_gdp_basis}
                </span>
              ) : null}
            </>
          }
          title="居民杠杆率与估算债务收入比"
          tip="用季末可得的最近全年 GDP（缺全年时按可得累计 GDP 年化）估算居民债务规模，再除以居民总可支配收入；不回填未来全年值，也不代表实际现金还本付息负担。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={hhOpt} group="debt-q" height="300px" />
        </GraphCard>
      </div>
      <SectionCommentary section="debt" />
    </div>
  )
}
