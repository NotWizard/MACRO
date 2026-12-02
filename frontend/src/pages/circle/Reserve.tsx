import { useMemo } from 'react'
import { EChart, GraphCard } from '@/react/charts'
import { MetricTile } from '@/react/ui'
import { useTheme } from '@/react/state'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell, TableCaption } from '@/coss/ui/table'
import type { Queries } from './data'
import * as charts from './charts'
import { num, fmtNum, scaled, priorQuarter, priorDisclosure as compare } from './model'

const rows = [
  ['total_revenue_m', '总收入（亿美元）', 0.01, 2, ''],
  ['reserve_revenue_m', '储备收入（亿美元）', 0.01, 2, ''],
  ['usdc_circ_avg_b', '季度日均 USDC（亿美元）', 10, 1, ''],
  ['reserve_return_rate_pct', '披露储备收益率（%）', 1, 2, '%'],
  ['distribution_cost_ratio_pct', '分发与交易成本率（%）', 1, 2, '%'],
  ['operating_expenses_m', 'GAAP 营业费用 OpEx（亿美元）', 0.01, 2, ''],
  ['net_income_m', '归母净利润（亿美元）', 0.01, 2, ''],
  ['eps_actual', 'GAAP 稀释 EPS（美元）', 1, 2, ''],
  ['adjusted_nonreserve_share_pct', '调整后非储备收入占比（%）', 1, 2, '%'],
] as const
export function Reserve({ q }: { q: Queries }) {
  const theme = useTheme()
  const [usdcShareOpt, competitionOpt, treasuryOpt, crclBtcOpt] = useMemo(() => {
    const metrics = q.competition.data ?? {}
    return [
      charts.usdcShareOpt(metrics),
      charts.competitionOpt(metrics),
      charts.treasuryOpt(metrics),
      charts.crclBtcOpt(metrics),
    ] as const
  }, [q.competition.data, theme])
  const quarters = q.fundamentals.data?.quarters ?? [],
    latestQ = quarters.at(-1),
    prior = priorQuarter(quarters)
  const priorDisclosure = (k: string, s: number, d: number, u: string) => compare(prior, k, s, d, u)
  const stableSnap = q.overview.data?.snapshots.stablecoins ?? {}
  const loading = q.competition.pending,
    errorText = q.competition.error ?? null,
    retry = q.competition.retry
  return (
    <div className="space-y-5">
      {quarters.length ? (
        <section className="card-elevated rounded-xl border border-border bg-card p-5 overflow-x-auto">
          <div className="flex items-baseline justify-between gap-2 pb-3 mb-3 border-b border-border-subtle">
            <h2 className="font-editorial text-base font-semibold text-text">多季经营拆解对照</h2>
            <span className="text-[11px] text-text-3">来源：Circle 10-Q / 业绩演示（缺失留空不填零）</span>
          </div>
          <Table className="w-full text-xs tnum border-collapse">
            <TableCaption className="sr-only">Circle 多季财务与经营指标</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">财务 / 经营指标</TableHead>
                {quarters.map((q) => (
                  <TableHead scope="col" key={q.period} className="text-right">
                    {q.period}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(([key, label, scale, digits, unit]) => (
                <TableRow key={key}>
                  <TableHead scope="row" className="text-left">
                    {label}
                  </TableHead>
                  {quarters.map((q) => {
                    const n = scaled(q, key, scale)
                    return (
                      <TableCell key={q.period} className="text-right">
                        {n == null ? '—' : fmtNum(n, digits) + unit}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="USDC 流通量与市占率"
          tip="左轴 USDC 全链流通量（亿美元），右轴为 USDC 占全链美元锚定稳定币流通量的百分比，仅用同日有值的分子、分母计算；不是全币种市占率。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {usdcShareOpt ? (
            <EChart option={usdcShareOpt} group="crcl-d" height="290px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
        <GraphCard
          title="双寡头竞争：USDC vs USDT vs 总盘"
          tip="DefiLlama 全链日频流通量（亿美元）；总盘仅含美元锚定稳定币。各线从本序列首个观测开始。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {competitionOpt ? (
            <EChart option={competitionOpt} group="crcl-d" height="290px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
        <GraphCard
          title="短端美债收益率（3M / 6M / 1Y）"
          tip="储备利息收益率核心外部锚，来自美国财政部，按公布收益率的日期比较；周末和休市不是缺报价。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {treasuryOpt ? (
            <EChart option={treasuryOpt} group="crcl-d" height="280px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
        <GraphCard
          title="CRCL 股价 vs BTC 加密周期水位"
          tip="左轴 CRCL 收盘价，右轴 BTC-USD 在同一 CRCL 交易日的价格。美股休市日不在此图日历内，不将前收或周末币价填为股票交易日数据。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {crclBtcOpt ? (
            <EChart option={crclBtcOpt} group="crcl-d" height="280px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <MetricTile
          label="季度平均 USDC 流通量"
          value={num(latestQ, 'usdc_circ_avg_b') == null ? null : num(latestQ, 'usdc_circ_avg_b')! * 10}
          suffix="亿美元"
          digits={1}
          deltas={[priorDisclosure('usdc_circ_avg_b', 10, 1, '亿')]}
        />
        <MetricTile
          label="EURC 流通量"
          value={stableSnap.eurc_circ != null ? Number(stableSnap.eurc_circ) / 1e8 : null}
          suffix="亿欧元"
          digits={2}
        />
        <MetricTile
          label="分发与交易成本率"
          value={num(latestQ, 'distribution_cost_ratio_pct')}
          suffix="%"
          digits={2}
          deltas={[priorDisclosure('distribution_cost_ratio_pct', 1, 2, '%')]}
        />
      </div>
    </div>
  )
}
