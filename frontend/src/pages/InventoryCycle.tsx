import { api } from '@/api/client'
import { buildDualAxisLine, buildScatterQuadrant, buildMultiLine, monthlySlots } from '@/components/charts/options'
import { phaseColor, phaseLabel } from '@/design/phases'
import { chartTheme } from '@/design/echarts.theme'
import type { CycleFrame } from '@/api/types'
import { fmt, latestJoint } from './macroEvidence'
import type { ScatterSeriesOption } from 'echarts'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'
import { SectionCommentary } from './macro/Commentary'

import { useMemo } from 'react'

type Rec = Record<string, string | number | null>

export default function InventoryCycle() {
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
      const [ip, cx, c, detail] = await Promise.all([
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,pmi_official,ip_yoy,ip_cumulative',
          false,
          { signal },
        ),
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,pmi_official,pmi_caixin,pmi_non_mfg,pmi_caixin_svc',
          false,
          { signal },
        ),
        api.getCycle('inventory', filters.start ?? undefined, filters.end ?? undefined, { signal }),
        api.getTable('pmi_detail', filters.start ?? undefined, filters.end ?? undefined, { signal }),
      ])
      return {
        ip: ip.records,
        pmi: cx.records,
        cycle: c,
        detail: monthlySlots(detail.records),
      }
    },
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )

  const ipDm: Rec[] = data?.ip ?? []

  const pmiDm: Rec[] = data?.pmi ?? []

  const cycle: CycleFrame | null = data?.cycle ?? null

  const detailDm: Rec[] = data?.detail ?? []

  const stockEvidence = latestJoint(detailDm, [
    'new_orders',
    'production',
    'raw_material_inventory',
    'finished_goods_inventory',
  ])

  const inventoryAxes = (cycle?.series ?? []).map((r) => ({
    ...r,
    production_gap: typeof r.ip_yoy === 'number' && typeof r.ip_trend === 'number' ? r.ip_yoy - r.ip_trend : null,
  }))

  const modelPeriod = cycle?.series.at(-1)

  const ipOpt = useMemo(() => {
    const option = buildDualAxisLine(ipDm, 'pmi_official', 'ip_yoy')
    const { palette, colors } = chartTheme()
    const joint: ScatterSeriesOption = {
      name: '工业增加值 1–2 月合报 (%)',
      type: 'scatter',
      yAxisIndex: 1,
      symbol: 'diamond',
      symbolSize: 9,
      itemStyle: { color: palette[2], opacity: 1, borderColor: colors.card, borderWidth: 1 },
      data: ipDm.flatMap((r): [string, number][] =>
        String(r.date).slice(5, 7) === '02' && typeof r.ip_cumulative === 'number'
          ? [[String(r.date), r.ip_cumulative]]
          : [],
      ),
    }
    if (Array.isArray(option.series)) option.series.push(joint)
    // Keep the second legend row above both axis titles when the card narrows.
    option.media = [
      { query: { maxWidth: 480 }, option: { grid: { top: 66 } } },
      { option: { grid: { top: 42 } } },
    ]
    return option
  }, [data, theme])

  const quadOpt = useMemo(
    () =>
      buildScatterQuadrant(
        inventoryAxes,
        'pmi_used',
        'production_gap',
        '制造业 PMI（点）',
        '工业同比减趋势（百分点）',
        0,
        50,
      ),
    [data, theme],
  )

  const pmiOpt = useMemo(
    () =>
      buildMultiLine(
        pmiDm,
        [
          { col: 'pmi_official', name: '官方制造业' },
          { col: 'pmi_caixin', name: 'RatingDog 制造业' },
          { col: 'pmi_non_mfg', name: '官方非制造业' },
          { col: 'pmi_caixin_svc', name: 'RatingDog 服务业' },
        ],
        '',
        50,
      ),
    [data, theme],
  )

  const detailOpt = useMemo(
    () =>
      buildMultiLine(
        detailDm,
        [
          { col: 'new_orders', name: '新订单' },
          { col: 'production', name: '生产' },
          { col: 'raw_material_inventory', name: '原材料库存' },
          { col: 'finished_goods_inventory', name: '产成品库存' },
        ],
        '',
        50,
      ),
    [data, theme],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">库存周期</h1>
        {cycle?.latest_phase ? (
          <div className="inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-lg bg-card border border-border text-xs text-text-2 tnum">
            <span className="w-2 h-2 rounded-full" style={{ background: phaseColor(cycle.latest_phase) }} />
            <span>
              {String(modelPeriod?.date ?? '').slice(0, 7)}：
              <b className="text-text">
                {cycle.latest_phase === 'insufficient_data' ? '数据不足' : phaseLabel(cycle.latest_phase)}
              </b>
            </span>
            {stockEvidence ? (
              <span className="text-text-3">
                订单 {fmt(stockEvidence.values[0])} · 生产 {fmt(stockEvidence.values[1])} · 原材料{' '}
                {fmt(stockEvidence.values[2])} · 产成品 {fmt(stockEvidence.values[3])}
              </span>
            ) : null}
            {Number(modelPeriod?.pmi_stale_months) > 0 ? (
              <span className="text-warn">（沿用 {modelPeriod?.pmi_stale_months} 月前 PMI）</span>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <GraphCard
          title="PMI vs 工业增加值同比"
          tip="左轴蓝色实线是官方制造业 PMI（点）；右轴橙色实线是工业增加值单月同比（%）。紫色菱形是 1–2 月累计同比，不是单月值，也不进入库存相位判定。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={ipOpt} group="inv-m" height="330px" />
        </GraphCard>
        <GraphCard
          title="库存周期四象限"
          tip="横轴为制造业 PMI（50 荣枯线），纵轴为工业增加值同比减 6 月均值。以产出代理生产、PMI 代理需求，非直接实物库存统计。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={quadOpt} notMerge={true} height="330px" />
        </GraphCard>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="PMI 订单、生产与库存分项"
          tip="国家统计局制造业 PMI 历次披露的分项：订单强于生产且库存低位偏向主动补库，订单走弱而产成品累库偏向被动补库。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={detailOpt} group="inv-m" height="300px" />
        </GraphCard>
        <GraphCard
          title="PMI：官方与民间调查"
          tip="官方制造/非制造 vs RatingDog 制造/服务业（50 荣枯线）；不同样本口径分开比较。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={pmiOpt} group="inv-m" height="300px" />
        </GraphCard>
      </div>
      <SectionCommentary section="inventory" />
    </div>
  )
}
