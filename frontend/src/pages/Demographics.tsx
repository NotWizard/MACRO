import { api } from '@/api/client'
import { buildMultiLine } from '@/components/charts/options'
import { useLoad, useRefresh, useFilters, useTheme } from '@/react/state'
import { EChart, GraphCard } from '@/react/charts'

import { useMemo } from 'react'

type Rec = Record<string, string | number | null>

const indicators = [
  ['urbanization_rate', '城镇化率', '%', 1],
  ['population', '年末总人口', '万人', 0],
  ['birth_rate', '出生率', '‰', 2],
  ['natural_growth_rate', '自然增长率', '‰', 2],
  ['age_65plus_pct', '65 岁及以上占比', '%', 1],
  ['dependency_ratio', '抚养比', '%', 1],
] as const

export default function Demographics() {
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
      const d = await api.getTable('demographics', undefined, undefined, { signal })
      return d.records as Rec[]
    },
    [refresh.lastRefreshedAt],
  )

  const dm = (data ?? []).filter(
    (r) => (!filters.start || String(r.date) >= filters.start) && (!filters.end || String(r.date) <= filters.end),
  )

  const yearRows = dm.map((row) => ({ ...row, date: String(row.date).slice(0, 4) }))

  const lastYear = yearRows.at(-1)?.date

  const readings = indicators.map(([key, name, unit, dp]) => {
    const current = [...dm].reverse().find((row) => typeof row[key] === 'number')
    const year = current && Number(String(current.date).slice(0, 4))
    const prior = year && data?.find((row) => Number(String(row.date).slice(0, 4)) === year - 5)
    const value = current?.[key]
    const diff = typeof value === 'number' && prior && typeof prior[key] === 'number' ? value - prior[key] : null
    return {
      key,
      name,
      unit,
      year,
      value: typeof value === 'number' ? value.toFixed(dp) : '—',
      change: diff == null ? null : (diff > 0 ? '+' : '') + diff.toFixed(dp) + (unit === '%' ? 'pp' : unit),
    }
  })

  const urbanOpt = useMemo(
    () => buildMultiLine(yearRows, [{ col: 'urbanization_rate', name: '城镇化率' }], '%'),
    [data, theme, filters.start, filters.end],
  )

  const popOpt = useMemo(
    () => buildMultiLine(yearRows, [{ col: 'population', name: '年末总人口' }], '万人'),
    [data, theme, filters.start, filters.end],
  )

  const birthOpt = useMemo(
    () =>
      buildMultiLine(
        yearRows,
        [
          { col: 'birth_rate', name: '出生率' },
          { col: 'natural_growth_rate', name: '自然增长率' },
        ],
        '‰',
        0,
        '零线',
      ),
    [data, theme, filters.start, filters.end],
  )

  const ageOpt = useMemo(
    () =>
      buildMultiLine(
        yearRows,
        [
          { col: 'age_65plus_pct', name: '65 岁以上人口占比' },
          { col: 'dependency_ratio', name: '抚养比' },
        ],
        '%',
      ),
    [data, theme, filters.start, filters.end],
  )
  return (
    <div className="p-4 sm:p-6 max-w-[1640px] mx-auto space-y-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-border-subtle">
        <h1 className="font-editorial text-2xl font-bold text-text">人口与城镇化</h1>
        {lastYear ? <span className="text-xs text-text-3 tnum">统计所属年最新 {lastYear}</span> : null}
      </header>
      {dm.length ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {readings.map((r) => (
            <div key={r.key} className="card-elevated bg-card border border-border rounded-xl p-4">
              <div className="text-[11px] font-medium text-text-3">{r.name}</div>
              <div className="text-2xl font-extrabold text-text tnum mt-1">
                {r.value}
                {r.year ? <span className="text-xs font-medium text-text-3 ml-0.5">{r.unit}</span> : null}
              </div>
              <p className="text-[11px] text-text-3 tnum mt-1">
                {r.year ? `${r.year} 年` : '未披露'} {r.change != null ? <span> · 5年 {r.change}</span> : null}
              </p>
            </div>
          ))}
        </div>
      ) : null}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GraphCard
          title="常住人口城镇化率"
          tip="城镇常住人口占总人口比重（NBS 年度）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={urbanOpt} group="demo-y" height="290px" />
        </GraphCard>
        <GraphCard
          title="年末总人口"
          tip="年末常住人口（万人，NBS 年度）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={popOpt} group="demo-y" height="290px" />
        </GraphCard>
        <GraphCard
          title="出生率与自然增长率"
          tip="出生率与自然增长率（‰），0 线为人口零增长。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={birthOpt} group="demo-y" height="290px" />
        </GraphCard>
        <GraphCard
          title="人口老龄化与抚养比"
          tip="65 岁以上人口占比与年龄抚养比（World Bank WDI 年度口径）。"
          loading={loading}
          error={error}
          onRetry={load}
        >
          <EChart option={ageOpt} group="demo-y" height="290px" />
        </GraphCard>
      </div>
    </div>
  )
}
