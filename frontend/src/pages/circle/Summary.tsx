import { Link } from 'react-router-dom'
import { Choices } from '@/coss/choices'
import { MetricTile, Tip } from '@/react/ui'
import {
  estimate,
  fmtNum,
  num,
  pctChip,
  scaled,
  seriesDelta,
  revenue,
  priorQuarter,
  priorDisclosure as compare,
} from './model'
import type { Queries, Tab } from './data'

const rateOptions = [-100, -50, 0, 25, 50].map((v) => ({
  value: String(v),
  label: v === 0 ? '当前' : (v > 0 ? '+' : '') + v + 'bp',
}))
const multipleOptions = [8, 12, 15, 20].map((v) => ({ value: String(v), label: v + 'x' }))
export type Scenario = { rateDeltaBp: number; multipleX: number; deductOpex: boolean }
export function Summary({
  q,
  locationFor,
  scenario,
  update,
}: {
  q: Queries
  locationFor: (id: Tab) => string
  scenario: Scenario
  update: (patch: Partial<Scenario>) => void
}) {
  const { rateDeltaBp, multipleX, deductOpex } = scenario
  const setRateDeltaBp = (rateDeltaBp: number) => update({ rateDeltaBp })
  const setMultipleX = (multipleX: number) => update({ multipleX })
  const setDeductOpex = (deductOpex: boolean) => update({ deductOpex })
  const quarters = q.fundamentals.data?.quarters ?? [],
    latestQ = quarters.at(-1),
    prior = priorQuarter(quarters)
  const priorDisclosure = (k: string, s: number, d: number, u: string) => compare(prior, k, s, d, u)
  const metrics = q.price.data ?? {},
    priceSeries = metrics.crcl_close?.points ?? [],
    price = priceSeries.at(-1),
    previous = priceSeries.at(-2)
  const snap = q.overview.data?.snapshots,
    valuation = (snap?.valuation ?? {}) as Record<string, number | null>
  const latestDailyAmount = (k: string) => {
    const v = metrics[k]?.points.at(-1)?.value ?? snap?.stablecoins?.[k]
    return v == null ? null : Number(v) / 1e8
  }
  const priceDeltas = [
    pctChip('日环比', price && previous?.value ? (price.value / previous.value - 1) * 100 : null),
    pctChip('同比', seriesDelta(priceSeries, 365)),
  ]
  const usdcDeltas = [
    pctChip('同比', seriesDelta(metrics.usdc_circ?.points, 365)),
    pctChip('季环比', seriesDelta(metrics.usdc_circ?.points, 90)),
  ]
  if (snap?.stablecoins?.usdc_share_pct != null)
    usdcDeltas.push({ text: '占美元锚定总盘 ' + snap.stablecoins.usdc_share_pct + '%' })
  const quarterMoney = (key: string) => scaled(latestQ, key, 0.01)
  const reported = revenue(latestQ),
    adjustedShare = reported.share,
    disclosed = num(latestQ, 'nonreserve_share_pct')
  const nonreserveDeltas = [
    ...(disclosed == null ? [] : [{ text: '披露占比 ' + fmtNum(disclosed) + '%' }]),
    ...(reported.oneOff > 0 ? [{ text: '含一次性 ' + fmtNum(reported.oneOff / 100) + ' 亿' }] : []),
  ]
  const reserve = num(latestQ, 'reserve_revenue_m'),
    reserveYoy = num(latestQ, 'reserve_revenue_yoy_pct')
  const reserveShare =
    reserve != null && reported.total && reported.total > 0 ? (reserve / reported.total) * 100 : null
  const reserveState =
    reserveShare == null
      ? '缺少可比的储备与总收入'
      : reserveShare > 50
        ? '储备收入仍占多数'
        : reserveShare === 50
          ? '储备收入占总收入一半'
          : '储备收入占比已低于 50%'
  const annualizedCpnTpv = scaled(latestQ, 'cpn_tpv_annualized_b', 10),
    recurring = num(latestQ, 'recurring_service_revenue_m')
  const transitionState = !latestQ
    ? '暂无季报数据'
    : recurring != null
      ? recurring > 0
        ? '已单列经常性服务收入'
        : '经常性服务收入披露为零'
      : (annualizedCpnTpv ?? 0) > 0
        ? '已见支付放量，经常性服务收入尚未单列'
        : (num(latestQ, 'cpn_institutions') ?? 0) > 0
          ? '机构已接入，持续付费尚未单列'
          : '尚无可核验的持续收入证据'
  const thesisModel = estimate(
    latestDailyAmount('usdc_circ'),
    valuation.market_cap == null ? null : valuation.market_cap / 1e8,
    num(latestQ, 'reserve_return_rate_pct') ?? metrics.treasury_3m?.points.at(-1)?.value ?? null,
    num(latestQ, 'distribution_cost_ratio_pct'),
    scaled(latestQ, 'operating_expenses_m', 0.04),
    rateDeltaBp,
    multipleX,
    deductOpex,
  )
  const alerts = q.overview.data?.alert_summary
  const alertsHeadline = !alerts?.rule_count
    ? '告警状态暂不可用'
    : alerts.triggered.length
      ? '已触发 ' + alerts.triggered.length + ' 条：' + alerts.triggered.map((r) => r.message).join('；')
      : '当前无已触发规则（含待评估项）'
  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2">
        <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs text-text-3">
              <span>第一曲线 · 储备金主业</span>
              <span className="tnum">{latestQ?.period ?? '—'}</span>
            </div>
            <p className="mt-1.5 text-base font-semibold text-text">{reserveState}</p>
            {reserveShare != null ? (
              <p className="mt-1 text-sm text-text-2 tnum">
                {' '}
                储备收入 {fmtNum(quarterMoney('reserve_revenue_m'))} 亿美元（占总收入 {fmtNum(reserveShare, 1)}%
                {reserveYoy != null ? (
                  <span>
                    {' '}
                    · 同比 {reserveYoy >= 0 ? '+' : ''}
                    {fmtNum(reserveYoy, 1)}%
                  </span>
                ) : null}
                ）{' '}
              </p>
            ) : null}
          </div>
          <Link className="mt-3 w-fit text-xs font-medium text-accent hover:underline" to={locationFor('reserve')}>
            {' '}
            查看多季经营表与竞争曲线 →{' '}
          </Link>
        </article>
        <article className="flex flex-col justify-between rounded-xl border border-border bg-card p-4">
          <div>
            <div className="flex items-center justify-between gap-2 text-xs text-text-3">
              <span>第二曲线 · 金融服务转型</span>
              <span className="tnum">{latestQ?.period ?? '—'}</span>
            </div>
            <p className="mt-1.5 text-base font-semibold text-text">{transitionState}</p>
            <p className="mt-1 text-sm text-text-2 tnum">
              {adjustedShare != null ? <span>剔除一次性后非储备占比 {fmtNum(adjustedShare)}%</span> : null}
              {annualizedCpnTpv != null ? <span> · CPN 30天年化 {fmtNum(annualizedCpnTpv, 0)} 亿美元</span> : null}
            </p>
          </div>
          <Link
            className="mt-3 w-fit text-xs font-medium text-accent hover:underline"
            to={locationFor('transition')}
          >
            {' '}
            查看第二曲线证据与待核清单 →{' '}
          </Link>
        </article>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <MetricTile
          label="CRCL 收盘价"
          deltas={priceDeltas}
          value={priceSeries.at(-1)?.value ?? null}
          suffix="美元"
          digits={2}
          period={priceSeries.at(-1)?.date}
        />
        <MetricTile
          label="市值"
          value={valuation.market_cap != null ? valuation.market_cap / 1e8 : null}
          suffix="亿美元"
          digits={1}
          tip="Yahoo Finance 最新市值快照。"
        />
        <MetricTile
          label="前瞻 P/E"
          value={valuation.forward_pe ?? null}
          suffix="倍"
          digits={1}
          deltas={valuation.trailing_pe != null ? [{ text: `TTM P/E ${fmtNum(valuation.trailing_pe, 1)}倍` }] : []}
          tip="前瞻 P/E 基于一致预期盈利，TTM P/E 基于过去四季实现盈利（含一次性项目）；两者差不等于预期修正。"
        />
        <MetricTile
          label="USDC 最新流通量"
          deltas={usdcDeltas}
          value={latestDailyAmount('usdc_circ')}
          suffix="亿美元"
          digits={1}
          period={metrics.usdc_circ?.points.at(-1)?.date}
          tip="DefiLlama 全链实时流通量与市占率。"
        />
        <MetricTile
          label="季度储备收入"
          value={quarterMoney('reserve_revenue_m')}
          suffix="亿美元"
          digits={2}
          accent
          deltas={[
            pctChip('同比', num(latestQ, 'reserve_revenue_yoy_pct')),
            priorDisclosure('reserve_revenue_m', 0.01, 2, '亿'),
          ]}
        />
        <MetricTile
          label="剔除已知一次性后的非储备收入占比"
          value={adjustedShare}
          suffix="%"
          digits={2}
          deltas={nonreserveDeltas}
          tip={reported.tip}
        />
      </div>
      {thesisModel ? (
        <section className="card-elevated rounded-xl border border-border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
            <div>
              <h2 className="font-editorial text-base font-semibold text-text">
                {' '}
                估值拆解与利率敏感度测算{' '}
                <Tip text="依据 CRCL 论点核心公式（当前市值 = 储备利息业务估值 + 平台化期权溢价），采用当前 USDC 规模、最近季报储备收益率与分发成本率进行情景拆解；属静态敏感度参考，不作盈利预测。" />
              </h2>
              <p className="text-xs text-text-3 mt-0.5 tnum">
                {' '}
                基准输入：USDC {fmtNum(thesisModel.usdcB, 1)} 亿美元 · 基准收益率{' '}
                {fmtNum(thesisModel.baseYield, 2)}% · 分发成本率 {fmtNum(thesisModel.distRatio, 1)}%{' '}
                {thesisModel.annualOpexB != null ? (
                  <span> · 年化营业费用 {fmtNum(thesisModel.annualOpexB, 2)} 亿美元</span>
                ) : null}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div>
                <span className="text-text-3">利率情景</span>
                <Choices
                  label="利率情景偏移"
                  options={rateOptions}
                  value={String(rateDeltaBp)}
                  change={(v) => setRateDeltaBp(Number(v))}
                />
              </div>
              <div>
                <span className="text-text-3">主业估值倍数</span>
                <Choices
                  label="主业估值倍数"
                  options={multipleOptions}
                  value={String(multipleX)}
                  change={(v) => setMultipleX(Number(v))}
                />
              </div>
              {thesisModel.annualOpexB != null ? (
                <label className="flex items-center gap-1.5 text-text-2 cursor-pointer">
                  <input
                    checked={deductOpex}
                    onChange={(e) => setDeductOpex(e.target.checked)}
                    type="checkbox"
                    className="accent-accent"
                  />{' '}
                  扣除年化 OpEx{' '}
                </label>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tnum">
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <div className="text-[11px] text-text-3">情景年化毛储备收入</div>
              <div className="mt-1 text-lg font-bold text-text">
                {fmtNum(thesisModel.grossReserveRevB, 2)}{' '}
                <span className="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div className="mt-0.5 text-[11px] text-text-3">
                收益率 {fmtNum(thesisModel.scenarioYield, 2)}% · ±25bp ≈ ±{fmtNum(thesisModel.per25bpGrossB, 2)} 亿
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <div className="text-[11px] text-text-3">
                {deductOpex && thesisModel.annualOpexB != null
                  ? '扣分发与 OpEx 后年化基准'
                  : '扣分发成本后年化净贡献'}
              </div>
              <div
                className={
                  'mt-1 text-lg font-bold' +
                  ' ' +
                  (thesisModel.annualBaseEarningsB >= 0 ? 'text-text' : 'text-down')
                }
              >
                {fmtNum(thesisModel.annualBaseEarningsB, 2)}{' '}
                <span className="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div className="mt-0.5 text-[11px] text-text-3">
                扣分发净贡献 {fmtNum(thesisModel.netAfterDistB, 2)} 亿 · ±25bp ≈ ±
                {fmtNum(thesisModel.per25bpNetB, 2)} 亿
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <div className="text-[11px] text-text-3">储备主业估算价值 ({multipleX}x)</div>
              <div className="mt-1 text-lg font-bold text-accent">
                {fmtNum(thesisModel.reserveImpliedValueB, 1)}{' '}
                <span className="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div className="mt-0.5 text-[11px] text-text-3">
                {thesisModel.mcapB
                  ? `占当前市值 ${fmtNum(Math.min(100, (thesisModel.reserveImpliedValueB / thesisModel.mcapB) * 100), 1)}%`
                  : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-border bg-surface/60 p-3">
              <div className="text-[11px] text-text-3">市值隐含第二曲线期权</div>
              <div
                className={
                  'mt-1 text-lg font-bold' +
                  ' ' +
                  ((thesisModel.optionPremiumB ?? 0) >= 0 ? 'text-warn' : 'text-up')
                }
              >
                {thesisModel.optionPremiumB == null ? '—' : fmtNum(thesisModel.optionPremiumB, 1)}{' '}
                <span className="text-xs font-normal text-text-3">亿美元</span>
              </div>
              <div className="mt-0.5 text-[11px] text-text-3">
                {thesisModel.optionSharePct == null
                  ? '—'
                  : `隐含期权占比 ${fmtNum(thesisModel.optionSharePct, 1)}%（相对 ${fmtNum(thesisModel.mcapB, 1)} 亿市值）`}
              </div>
            </div>
          </div>
        </section>
      ) : null}
      <Link
        className="w-full flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-left text-xs hover:border-border-hi transition-colors"
        to={locationFor('events')}
      >
        <span className="font-medium text-text">告警规则状态：{alertsHeadline}</span>
        <span className="text-accent">查看全部规则与里程碑 →</span>
      </Link>
    </div>
  )
}
