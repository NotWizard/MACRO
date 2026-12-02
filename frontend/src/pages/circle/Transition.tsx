import { useMemo } from 'react'
import { MetricTile } from '@/react/ui'
import { EChart, GraphCard } from '@/react/charts'
import { useTheme } from '@/react/state'
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell, TableCaption } from '@/coss/ui/table'
import type { Queries } from './data'
import * as charts from './charts'
import { fmtNum, num, priorQuarter, scaled, revenue, priorDisclosure as compare } from './model'

function Source({ href, title }: { href: string; title: string }) {
  return href.startsWith('https://') ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent underline">
      {title} ↗
    </a>
  ) : null
}
export function TransitionEvidence({ q }: { q: Queries }) {
  const theme = useTheme(),
    loading = q.arc.pending,
    errorText = q.arc.error ?? null,
    retry = q.arc.retry
  const [arcSizeOpt, arcDexOpt] = useMemo(
    () => [charts.arcSizeOpt(q.arc.data ?? {}), charts.arcDexOpt(q.arc.data ?? {})],
    [q.arc.data, theme],
  )
  const fundamentals = q.fundamentals.data,
    quarters = fundamentals?.quarters ?? [],
    latestQ = quarters.at(-1),
    prior = priorQuarter(quarters)
  const priorDisclosure = (k: string, s: number, d: number, u: string) => compare(prior, k, s, d, u)
  const adjusted = revenue(latestQ).adjusted,
    adjustedOtherIncome = adjusted == null ? null : adjusted / 100
  const subscriptionRevenueWan = scaled(latestQ, 'subscription_services_revenue_m', 100),
    transactionRevenueWan = scaled(latestQ, 'transaction_revenue_m', 100)
  const annualizedCpnTpv = scaled(latestQ, 'cpn_tpv_annualized_b', 10),
    inst = num(latestQ, 'cpn_institutions'),
    prev = num(prior, 'cpn_institutions')
  const diff = inst != null && prev != null ? inst - prev : null
  const cpnInstDeltas = [
    diff == null
      ? { text: '环比 —' }
      : {
          text: '环比 ' + (diff >= 0 ? '+' : '') + diff + ' 家',
          dir: diff > 0 ? ('up' as const) : diff < 0 ? ('down' as const) : ('flat' as const),
        },
  ]
  const s = latestQ?.revenue_breakdown_source,
    filingBreakdownSource = typeof s === 'string' && s.startsWith('https://') ? s : null
  const second = fundamentals?.second_curve,
    arcDisclosure = fundamentals?.arc,
    arcRwa = second?.arc_rwa,
    b2bPayments = second?.b2b_payments
  const arcGasRows = second?.arc_gas ?? [],
    arcGas = arcGasRows.at(-1),
    ref = second?.arc_gas_reference
  const arcGasReference = ref && !arcGasRows.some((r) => r.month === ref.month) ? ref : null
  const institutionEvidence = [...(second?.institutions ?? [])].sort((a, b) => b.as_of.localeCompare(a.as_of))
  const rows: { name: string; status: string; nextCheck: string }[] = []
  if (num(latestQ, 'recurring_service_revenue_m') == null) {
    rows.push({
      name: '经常性服务收入',
      status: '当季财报未单列（不以其他收入扣除一次性替代）',
      nextCheck: '下一季财报 / 10-Q 附注单列订阅与稳定运维收入',
    })
  }
  if (num(latestQ, 'cpn_quarter_tpv_b') == null) {
    rows.push({
      name: 'CPN 整季实际支付量',
      status: `仅披露季末30天年化（${annualizedCpnTpv != null ? fmtNum(annualizedCpnTpv, 0) + '亿美元' : '—'}）`,
      nextCheck: '财报披露完整财季 TPV 与活跃交易机构数',
    })
  }
  if (num(latestQ, 'mint_active_enterprises_90d') == null) {
    rows.push({
      name: 'Circle Mint 90天活跃企业',
      status: '尚未披露去重生产主体数量',
      nextCheck: '管理层披露去重企业客户数与交易留存',
    })
  }
  if (!b2bPayments) {
    rows.push({
      name: 'B2B 贸易与商户结算占比',
      status: '暂无同口径已分类支付样本',
      nextCheck: '取得同源同期去重支付样本拆解',
    })
  }
  if (!arcGas) {
    rows.push({
      name: 'Arc 主网完整月度手续费',
      status: arcGasReference
        ? `已有 ${arcGasReference.month} 日均参考（${arcGasReference.average_daily_usdc.toLocaleString()} USDC/日）`
        : '精确月合计待链上回执核验',
      nextCheck: '按 UTC 完整月汇总主网 gasUsed × effectiveGasPrice 及 Circle 归属',
    })
  }

  const pendingDisclosures = rows
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <MetricTile
          label="其他收入（剔除一次性）"
          value={adjustedOtherIncome}
          suffix="亿美元"
          digits={3}
          accent
          tip="扣除已标注一次性项目后的其他收入，仍不等同经常性服务收入。"
        />
        <MetricTile
          label="订阅与服务收入"
          value={subscriptionRevenueWan}
          suffix="万美元"
          digits={1}
          deltas={[priorDisclosure('subscription_services_revenue_m', 100, 1, '万')]}
          tip="10-Q 附注分项，含集成等按交付确认收入。"
        />
        <MetricTile
          label="交易收入"
          value={transactionRevenueWan}
          suffix="万美元"
          digits={1}
          deltas={[priorDisclosure('transaction_revenue_m', 100, 1, '万')]}
          tip="10-Q 附注分项。"
        />
        <MetricTile
          label="CPN 30天年化支付量"
          value={annualizedCpnTpv}
          suffix="亿美元"
          digits={0}
          deltas={[priorDisclosure('cpn_tpv_annualized_b', 10, 0, '亿')]}
          tip="季末前 30 天年化，非当季实际总额。"
        />
        <MetricTile
          label="CPN 累计登记机构"
          value={num(latestQ, 'cpn_institutions')}
          suffix="家"
          digits={0}
          deltas={cpnInstDeltas}
          tip="累计登记机构数不等同活跃付费机构。"
        />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="Arc 主网：DeFi TVL 与稳定币市值"
          tip="DefiLlama 链上观测，两者有交集不相加。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {arcSizeOpt ? (
            <EChart option={arcSizeOpt} group="arc-d" height="270px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
        <GraphCard
          title="Arc 主网：DEX 日成交量"
          tip="按完整 UTC 自然日统计的链上 DEX 成交额。"
          loading={loading}
          error={errorText}
          onRetry={retry}
        >
          {arcDexOpt ? (
            <EChart option={arcDexOpt} group="arc-d" height="270px" />
          ) : !loading && !errorText ? (
            <p className="text-sm text-text-3">暂无可绘制的观测记录。</p>
          ) : null}
        </GraphCard>
      </div>
      {arcDisclosure || arcRwa ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {arcDisclosure ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <h3 className="text-sm font-semibold text-text">Arc 官方披露快照 · {arcDisclosure.as_of}</h3>
                {arcDisclosure.source.startsWith('https://') ? (
                  <a
                    href={arcDisclosure.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-accent hover:underline"
                  >
                    业绩演示 ↗
                  </a>
                ) : null}
              </div>
              <dl className="grid grid-cols-3 gap-3 text-xs tnum">
                <div>
                  <dt className="text-text-3">链上资产</dt>
                  <dd className="mt-0.5 text-sm font-semibold">
                    {arcDisclosure.assets_b != null ? fmtNum(arcDisclosure.assets_b * 10, 1) + ' 亿美元' : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-3">USDC 交易量</dt>
                  <dd className="mt-0.5 text-sm font-semibold">
                    {arcDisclosure.usdc_volume_min_b != null
                      ? arcDisclosure.usdc_volume_min_b * 10 + '+ 亿美元'
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-3">日交易笔数</dt>
                  <dd className="mt-0.5 text-sm font-semibold">
                    {arcDisclosure.daily_transactions_approx != null
                      ? '约 ' + arcDisclosure.daily_transactions_approx.toLocaleString('zh-CN')
                      : '—'}
                  </dd>
                </div>
              </dl>
            </div>
          ) : null}
          {arcRwa ? (
            <div className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-text">
                  Arc 非稳定币 RWA（{arcRwa.scope === 'provider_sample' ? '数据商样本' : '已核合约'}）
                </h3>
                <p className="mt-1 text-xs text-text-3">
                  {arcRwa.as_of} · {arcRwa.coverage}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xl font-bold text-text tnum">
                  {fmtNum(arcRwa.balance_m * 100, 1)}{' '}
                  <span className="text-xs font-normal text-text-3">万美元</span>
                </div>
                {arcRwa.source.startsWith('https://') ? (
                  <a
                    href={arcRwa.source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-accent hover:underline"
                  >
                    RWA 样本来源 ↗
                  </a>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <section aria-label="已核实的服务与链上使用证据" className="space-y-2 text-sm">
        {arcGasRows.map((row) => (
          <p key={row.month}>
            {row.month} · Arc 主网整月手续费 {row.network_fees_usdc.toLocaleString('zh-CN')} USDC；
            {row.circle_fees_usdc == null
              ? '归属 Circle 的金额未披露'
              : '归属 Circle ' + row.circle_fees_usdc.toLocaleString('zh-CN') + ' USDC'}
            。 <Source href={row.source} title="月度手续费核验来源" />
          </p>
        ))}
        {arcGasReference && (
          <p>
            {arcGasReference.month} · 公开样本覆盖 {arcGasReference.days_covered} 天，日均{' '}
            {arcGasReference.average_daily_usdc.toLocaleString('zh-CN')} USDC；不是核实的整月合计。{' '}
            <Source href={arcGasReference.source} title="Arc 日均手续费来源" />
          </p>
        )}
        {b2bPayments && (
          <p>
            {b2bPayments.period} · B2B 已核实支付 {fmtNum(b2bPayments.verified_b2b_m)} 百万美元，占同期已分类样本{' '}
            {b2bPayments.classified_payments_m > 0
              ? fmtNum((b2bPayments.verified_b2b_m / b2bPayments.classified_payments_m) * 100) + '%'
              : '—'}
            ；{b2bPayments.coverage}。 <Source href={b2bPayments.source} title="已分类支付样本来源" />
          </p>
        )}
        {num(latestQ, 'recurring_service_revenue_m') != null && (
          <p>已单列经常性服务收入：{fmtNum(num(latestQ, 'recurring_service_revenue_m'))} 百万美元。</p>
        )}
        {num(latestQ, 'cpn_quarter_tpv_b') != null && (
          <p>当季实际 CPN 支付量：{fmtNum(scaled(latestQ, 'cpn_quarter_tpv_b', 10))} 亿美元，非年化。</p>
        )}
        {num(latestQ, 'mint_active_enterprises_90d') != null && (
          <p>Circle Mint 近 90 天去重活跃企业：{num(latestQ, 'mint_active_enterprises_90d')} 家。</p>
        )}
      </section>
      {institutionEvidence.length ? (
        <section className="card-elevated rounded-xl border border-border bg-card p-5">
          <div className="flex items-baseline justify-between gap-2 pb-3 mb-2 border-b border-border-subtle">
            <h2 className="font-editorial text-base font-semibold text-text">机构商用与试点进展</h2>
            {filingBreakdownSource ? (
              <a
                href={filingBreakdownSource}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-accent hover:underline"
              >
                10-Q 收入拆解附注 ↗
              </a>
            ) : null}
          </div>
          <ul className="divide-y divide-border-subtle">
            {institutionEvidence.map((row) => (
              <li
                key={`${row.institution}:${row.as_of}:${row.product}`}
                className="py-3 grid gap-1.5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-4"
              >
                <div>
                  <div className="text-sm font-semibold text-text">
                    {row.institution} <span className="ml-1 text-xs font-normal text-text-3">{row.product}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-text-3 tnum">
                    {row.stage} · {row.as_of}
                  </div>
                </div>
                <div className="text-xs leading-relaxed text-text-2">
                  {row.evidence}{' '}
                  {row.source.startsWith('https://') ? (
                    <a
                      href={row.source}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ml-1 break-words text-accent underline"
                    >
                      {row.source_label} ↗
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {latestQ && pendingDisclosures.length ? (
        <section className="card-elevated rounded-xl border border-border bg-card p-5">
          <h2 className="font-editorial text-base font-semibold text-text pb-3 mb-2 border-b border-border-subtle">
            第二曲线待披露核验清单
          </h2>
          <Table className="w-full text-xs">
            <TableCaption className="sr-only">第二曲线待披露指标和核验条件</TableCaption>
            <TableHeader>
              <TableRow className="border-b border-border text-text-3 text-left">
                <TableHead scope="col" className="py-2 pr-4 font-medium">
                  追踪指标
                </TableHead>
                <TableHead scope="col" className="py-2 pr-4 font-medium">
                  当前状态
                </TableHead>
                <TableHead scope="col" className="py-2 font-medium">
                  下一季核验条件
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border-subtle">
              {pendingDisclosures.map((item) => (
                <TableRow key={item.name} className="hover:bg-hover-wash transition-colors">
                  <TableCell className="py-2.5 pr-4 font-medium text-text whitespace-nowrap">
                    {item.name}
                  </TableCell>
                  <TableCell className="py-2.5 pr-4 text-text-3 !whitespace-normal min-w-32">
                    {item.status}
                  </TableCell>
                  <TableCell className="py-2.5 text-text-2 !whitespace-normal min-w-32">
                    {item.nextCheck}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
    </div>
  )
}
