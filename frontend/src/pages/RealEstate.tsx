import { api } from '@/api/client'
import { applyTheme, baseAxis, chartTheme } from '@/design/echarts.theme'
import { buildRadar, buildMultiLine, monthlySlots } from '@/components/charts/options'
import { cityCoverage, fmt, latestJoint, radarReadings } from './macroEvidence'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'
import { SectionCommentary } from './macro/Commentary'
import { Button } from '@/coss/ui/button'
import { Choices } from '@/coss/choices'
import { useMemo, useState } from 'react'

type Rec = Record<string, string | number | null>

const CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '南京', '武汉', '重庆', '天津'] as const

const TIER1 = ['北京', '上海', '广州', '深圳']
const TIER2 = ['杭州', '成都', '南京', '武汉', '重庆', '天津']

type CityGroup = 'all' | 'tier1' | 'tier2' | 'custom'

export default function RealEstate() {
  const filters = useFilters()

  const refresh = useRefresh()
  const theme = useTheme()

  const [cityGroup, setCityGroup] = useState<CityGroup>('all')

  const [selectedCities, setSelectedCities] = useState<string[]>([...CITIES])

  function applyCityGroup(g: 'all' | 'tier1' | 'tier2') {
    setCityGroup(g)
    setSelectedCities(g === 'all' ? [...CITIES] : g === 'tier1' ? TIER1 : TIER2)
  }

  function toggleCity(c: string) {
    if (selectedCities.includes(c) && selectedCities.length === 1) return
    setCityGroup('custom')
    setSelectedCities(
      selectedCities.includes(c)
        ? selectedCities.filter((x) => x !== c)
        : CITIES.filter((x) => x === c || selectedCities.includes(x)),
    )
  }

  const {
    data,
    error,
    loading,
    retry: load,
  } = useLoad(
    async (signal) => {
      const [h, r, activity] = await Promise.all([
        api.getTable('house_price', filters.start ?? undefined, filters.end ?? undefined, { signal }),
        api.getDerivedMonthly(
          filters.start ?? undefined,
          filters.end ?? undefined,
          'date,lpr_5y,real_rate',
          false,
          { signal },
        ),
        api.getTable('real_estate_activity', filters.start ?? undefined, filters.end ?? undefined, { signal }),
      ])
      return {
        hp: h.records,
        rate: r.records,
        activity: monthlySlots(activity.records),
      }
    },
    [filters.start, filters.end, refresh.lastRefreshedAt],
  )

  const hp: Rec[] = data?.hp ?? []

  const rate: Rec[] = data?.rate ?? []

  // The assessment is the latest available observation, not a historical estimate.
  const latest = useLoad((signal) => api.getRealEstate([...CITIES], { signal }), [refresh.lastRefreshedAt])
  const assessment = latest.data?.assessment ?? {}

  const activity: Rec[] = data?.activity ?? []

  const priceScope = cityCoverage(hp, CITIES)

  const activityReading = latestJoint(activity, ['sales_area_yoy', 'funding_yoy', 'new_start_area_yoy'])

  const radar = radarReadings({ ...assessment })

  const completeRadar = radar.every((d) => d.score !== null)

  const priceOpt = useMemo(() => {
    const byDate = new Map<string, Record<string, number | null>>()
    for (const r of hp) {
      const d = r.date as string
      const c = r.city as string
      if (!byDate.has(d)) byDate.set(d, {})
      const v = r.new_yoy
      byDate.get(d)![c] = typeof v === 'number' ? +(v - 100).toFixed(2) : null
    }
    const dates = Array.from(byDate.keys()).sort()
    const { palette } = chartTheme()
    const visible = selectedCities
    const series = visible.map((c) => {
      const cityIndex = CITIES.indexOf(c as (typeof CITIES)[number])
      const color = palette[cityIndex]
      return {
        name: c + ' (%)',
        type: 'line',
        connectNulls: false,
        symbol: 'none',
        itemStyle: { color },
        lineStyle: { width: 1.8, color, type: 'solid' },
        data: dates.map((d) => byDate.get(d)?.[c] ?? null),
      }
    })
    return applyTheme({
      xAxis: { type: 'category', data: dates, ...baseAxis({ boundaryGap: false }) },
      yAxis: { type: 'value', ...baseAxis({ name: '同比 %' }) },
      series,
    })
  }, [data, theme, selectedCities])

  const rateOpt = useMemo(
    () =>
      buildMultiLine(
        rate,
        [
          { col: 'lpr_5y', name: 'LPR 5年' },
          { col: 'real_rate', name: '实际利率' },
        ],
        '%',
      ),
    [data, theme],
  )

  const radarOpt = useMemo(() => buildRadar(assessment), [latest.data, theme])

  const activityOpt = useMemo(
    () =>
      buildMultiLine(
        activity,
        [
          { col: 'investment_yoy', name: '开发投资累计同比' },
          { col: 'sales_area_yoy', name: '销售面积累计同比' },
          { col: 'sales_value_yoy', name: '销售额累计同比' },
          { col: 'funding_yoy', name: '到位资金累计同比' },
          { col: 'new_start_area_yoy', name: '新开工面积累计同比' },
          { col: 'completed_area_yoy', name: '竣工面积累计同比' },
        ],
        '%',
        0,
        '零线',
      ),
    [data, theme],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">房地产市场</h1>
        {data ? (
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-2 tnum">
            {activityReading ? (
              <span className="px-3 py-1 rounded-lg bg-card border border-border">
                {activityReading.period} 开发：销售 {fmt(activityReading.values[0])}% · 资金{' '}
                {fmt(activityReading.values[1])}% · 新开工 {fmt(activityReading.values[2])}%{' '}
              </span>
            ) : null}
            {priceScope ? (
              <span className="px-3 py-1 rounded-lg bg-card border border-border">
                {priceScope.period} 样本新房：{priceScope.rising}/{priceScope.count} 城上涨{' '}
              </span>
            ) : null}
          </div>
        ) : null}
      </header>
      <GraphCard
        actions={
          <>
            <Choices
              label="城市分组预设"
              options={[
                { value: 'all', label: '全部 10 城' },
                { value: 'tier1', label: '一线 4 城' },
                { value: 'tier2', label: '二线 6 城' },
              ]}
              value={cityGroup}
              change={(v) => {
                if (v === 'all' || v === 'tier1' || v === 'tier2') applyCityGroup(v)
              }}
            />
          </>
        }
        title="新建商品住宅价格同比（10 重点城市样本）"
        tip="NBS 70 城发布中的 10 个重点城市样本，原始指数（上年同月=100）已换算为涨跌 %；十城样本不外推为全国市场。"
        loading={loading}
        error={error}
        onRetry={load}
      >
        <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="筛选显示城市">
          {CITIES.map((c) => (
            <Button
              size="xs"
              key={c}
              type="button"
              className={[
                'rounded-md border px-2 py-0.5 text-[11px] transition-colors',
                selectedCities.includes(c)
                  ? 'border-accent bg-accent-soft text-accent font-medium'
                  : 'border-border text-text-3 hover:text-text',
              ].join(' ')}
              aria-pressed={selectedCities.includes(c)}
              onClick={() => toggleCity(c)}
            >
              {c}
            </Button>
          ))}
        </div>
        <EChart option={priceOpt} notMerge={true} height="360px" />
      </GraphCard>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="房地产开发与销售活动"
          tip="全国口径，均为年初至今累计同比（%）；1–2 月合报记在 2 月，未单独公布的 1 月留空。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={activityOpt} group="re-m" height="320px" />
        </GraphCard>
        <GraphCard
          title="利率环境（房贷锚）"
          tip="5 年期 LPR + 实际利率（LPR 1Y − CPI 同比）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={rateOpt} group="re-m" height="320px" />
        </GraphCard>
      </div>
      <GraphCard
        title="房地产三维评估 · 最新可用期"
        tip="采用各维度最新可用期，不受上方历史区间筛选；综合分为已观测维度等权平均，不作价格预测。"
        loading={latest.loading}
        error={latest.error}
        height="auto"
        onRetry={latest.retry}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-2 mb-2 tnum">
          <span>
            综合分{' '}
            <b className="text-sm text-text">
              {assessment.composite_score == null ? '—' : fmt(assessment.composite_score)}
            </b>
            （可用 {radar.filter((d) => d.score !== null).length}/3 项）
          </span>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {radar.map((d) => (
              <li key={d.label}>
                {d.label}：{d.score == null ? '缺观测' : fmt(d.score) + ' · ' + d.period}
              </li>
            ))}
          </ul>
        </div>
        {completeRadar ? (
          <EChart option={radarOpt} height="320px" />
        ) : latest.data ? (
          <p className="py-3 text-xs text-text-3">缺项不补 0 分或 50 分，暂不绘制雷达图。</p>
        ) : null}
      </GraphCard>
      <SectionCommentary section="real_estate" />
    </div>
  )
}
