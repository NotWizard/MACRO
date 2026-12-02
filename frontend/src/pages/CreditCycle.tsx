import { api } from '@/api/client'
import {
  buildCreditM2Chart,
  buildCreditImpulseChart,
  buildBarLineCombo,
  buildMultiLine,
  buildSpreadChart,
} from '@/components/charts/options'
import { phaseColor, phaseLabel } from '@/design/phases'
import type { CycleFrame } from '@/api/types'
import { loanComparison } from './macroEvidence'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'
import { SectionCommentary } from './macro/Commentary'
import { Choices } from '@/coss/choices'
import { useMemo, useState } from 'react'

type Rec = Record<string, string | number | null>

export default function CreditCycle() {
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
      const [m12, sp, sf, nc, cc] = await Promise.all([
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,m1_yoy,m2_yoy',
          false,
          { signal },
        ),
        api.getDerivedMonthly(filters.start ?? undefined, filters.end ?? undefined, 'date,m2_m1_spread', false, {
          signal,
        }),
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,total,sf_stock_yoy',
          false,
          { signal },
        ),
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,new_rmb_loan,loan_yoy,loan_yoy_change',
          false,
          { signal },
        ),
        api.getCycle('credit', filters.start ?? undefined, filters.end ?? undefined, { signal }),
      ])
      return {
        m1m2: m12.records,
        spread: sp.records,
        sf: sf.records,
        nc: nc.records,
        credit: cc,
      }
    },
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )

  const m1m2Dm: Rec[] = data?.m1m2 ?? []

  const spreadDm: Rec[] = data?.spread ?? []

  const sfDm: Rec[] = data?.sf ?? []

  const ncDm: Rec[] = data?.nc ?? []

  const credit: CycleFrame | null = data?.credit ?? null

  const latestLoan = ncDm.findLast((row) => typeof row.new_rmb_loan === 'number')

  const loanNote = (() => {
    const row = latestLoan
    const comparison = row && loanComparison(row)
    if (!row || !comparison) return ''
    return `${String(row.date).slice(0, 7)}：${comparison}。`
  })()

  const [loanMode, setLoanMode] = useState<'amount' | 'percent'>('amount')

  const m2Opt = useMemo(() => buildCreditM2Chart(m1m2Dm, credit?.series ?? []), [data, theme])

  const m1m2Opt = useMemo(
    () =>
      buildMultiLine(
        m1m2Dm,
        [
          { col: 'm1_yoy', name: 'M1 同比' },
          { col: 'm2_yoy', name: 'M2 同比' },
        ],
        '%',
        0,
        '零线',
      ),
    [data, theme],
  )

  const spreadOpt = useMemo(() => buildSpreadChart(spreadDm, 'm2_m1_spread'), [data, theme])

  const impulseOpt = useMemo(() => buildCreditImpulseChart(credit?.series ?? []), [data, theme])

  const sfOpt = useMemo(
    () => buildBarLineCombo(sfDm, 'total', 'sf_stock_yoy', '当月社融增量', '近 12 月累计增量同比', '亿元', '%'),
    [data, theme],
  )

  const ncOpt = useMemo(
    () =>
      loanMode === 'amount'
        ? buildMultiLine(
            ncDm,
            [
              { col: 'new_rmb_loan', name: '本期新增贷款' },
              { col: 'loan_yoy_change', name: '较上年同月多增／少增' },
            ],
            '亿元',
            0,
            '零线',
          )
        : buildBarLineCombo(
            ncDm,
            'new_rmb_loan',
            'loan_yoy',
            '当月新增贷款',
            '按上年绝对值计算的同比变动',
            '亿元',
            '%',
            loanComparison,
          ),
    [data, theme, loanMode],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">信用周期</h1>
        {credit?.latest_phase ? (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2 tnum">
            <span className="w-2 h-2 rounded-full" style={{ background: phaseColor(credit.latest_phase) }} />
            <span>
              当前阶段：<b className="text-text">{phaseLabel(credit.latest_phase)}</b>
            </span>
            {credit.latest_value != null ? (
              <span className="text-text-3">M2 同比 {credit.latest_value.toFixed(1)}%</span>
            ) : null}
          </div>
        ) : null}
      </header>
      <GraphCard
        title="M2 同比与趋势"
        tip="蓝线为 M2 同比，橙线为最近最多 12 个有效观测的均值（至少 6 个），背景色为信用周期阶段。1991–1996 年早期仅有年末观测，不视作连续月线；1997 年 11 月起才有连续 12 个月的样本。"
        loading={loading}
        error={error}
        onRetry={load}
      >
        <EChart option={m2Opt} group="credit-m" height="340px" />
      </GraphCard>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="M1 vs M2 同比"
          tip="M1 反映企业活期存款与资金活化程度。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={m1m2Opt} group="credit-m" height="290px" />
        </GraphCard>
        <GraphCard
          title="M2−M1 剪刀差"
          tip="M2 同比减 M1 同比（百分点）。>0 资金定期化偏强；0 线为增速持平。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={spreadOpt} group="credit-m" height="290px" />
        </GraphCard>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="信贷脉冲（M2 趋势偏离）"
          tip="M2 同比减去其 12 月移动平均（百分点）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={impulseOpt} group="credit-m" height="290px" />
        </GraphCard>
        <GraphCard
          title="社会融资规模：增量与增量同比"
          tip="柱为当月社融增量（亿元），线为近 12 个月累计增量同比（非官方存量同比）；双轴共用零线。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={sfOpt} group="credit-m" height="290px" />
        </GraphCard>
      </div>
      <GraphCard
        actions={
          <>
            <Choices
              label="新增贷款比较口径"
              options={[
                { value: 'amount', label: '金额差额' },
                { value: 'percent', label: '同比%' },
              ]}
              value={loanMode}
              change={(v) => setLoanMode(v === 'percent' ? 'percent' : 'amount')}
            />
          </>
        }
        title="新增人民币贷款与同比"
        tip="金额视图中负值表示净减少；百分比视图按（本期 − 上年同月）÷ |上年同月| 计算，零基数不报比例。"
        loading={loading}
        error={error}
        onRetry={load}
      >
        {loanNote ? <p className="mb-2 text-xs text-text-3 tnum">{loanNote}</p> : null}
        <EChart option={ncOpt} notMerge={true} group="credit-m" height="300px" />
      </GraphCard>
      <SectionCommentary section="credit" />
    </div>
  )
}
