import type { ComputeEntity, ComputePanel, ComputeSeries } from '@/api/compute'
import { preferredSeries } from '@/components/charts/computeOptions'

const capexMetrics = new Set([
  'cash_capex',
  'reported_capex',
  'finance_lease_additions',
  'finance_lease_principal',
])
const featuredIds = ['DELL', 'HPE', 'TW6669', 'TW2382', 'TW2317', 'TW3231', 'TSM', 'SKHYNIX', 'AVGO', 'MU']
const leadMetric: Record<string, string> = {
  earnings: 'revenue_yoy',
  demand: 'cash_capex',
  manufacturing: 'monthly_revenue_3m_yoy',
  power: 'orders_yoy',
  quality: 'dio',
}

export function panelTrends(panel: ComputePanel) {
  const watched = new Set(panel.charts.flatMap(([, metrics]) => metrics))
  return preferredSeries(
    panel.series.filter(
      (s) =>
        s.kind === 'actual' &&
        watched.has(s.metric) &&
        (panel.id !== 'demand' || !capexMetrics.has(s.metric) || s.frequency === 'quarterly'),
    ),
  ).filter((s) => s.points.length >= 2)
}

export function companyList(
  panel: ComputePanel,
  entities: Record<string, ComputeEntity>,
  trends: ComputeSeries[],
  preference?: string,
) {
  const available = new Set(trends.map((s) => s.entity))
  const selected =
    preference && available.has(preference)
      ? preference
      : (panel.entities.find((id) => available.has(id)) ?? '')
  const featured = (
    panel.id === 'manufacturing' ? featuredIds.filter((id) => panel.entities.includes(id)) : panel.entities
  ).filter((id) => available.has(id))
  const quick = selected && !featured.includes(selected) ? [...featured, selected] : featured
  const more = new Map<string, string[]>()
  for (const id of panel.entities) {
    if (!available.has(id) || featured.includes(id)) continue
    const group = entities[id]?.group ?? '其他'
    more.set(group, [...(more.get(group) ?? []), id])
  }
  const pending = panel.entities
    .filter((id) => !available.has(id))
    .map((id) => ({
      id,
      group: entities[id]?.group ?? '其他',
      name: entities[id]?.name ?? id,
      status: panel.valuation?.[id]
        ? '已有日频估值，连续财报待补'
        : panel.series.some((s) => s.entity === id && s.points.length)
          ? '仅单期快照（不足两期趋势）'
          : '暂无连续披露，待 Agent 补充',
    }))
  return { selected, quick, more: [...more], pending }
}

export function singleCharts(panel: ComputePanel, trends: ComputeSeries[], company: string, group?: string) {
  const rental = panel.id === 'rental'
  const primary = ['manufacturing', 'demand'].includes(panel.id) ? panel.charts[0]?.[0] : undefined
  return panel.charts.flatMap(([rawTitle, metrics]) => {
    const rows = trends
      .filter(
        (s) =>
          (rental ? /^(GETDEPLOYING|SEMIANALYSIS)_/.test(s.entity) : s.entity === company) &&
          metrics.includes(s.metric),
      )
      .sort((a, b) =>
        rental
          ? panel.entities.indexOf(a.entity) - panel.entities.indexOf(b.entity)
          : metrics.indexOf(a.metric) - metrics.indexOf(b.metric),
      )
    if (!rows.length && rawTitle !== primary) return []
    const key = (s: ComputeSeries) => s.unit + ':' + s.currency
    const units = [...new Set(rows.map(key))].slice(0, 2)
    const series = rows.filter((s) => units.includes(key(s)))
    const readings = series
      .filter(
        (s, i, list) =>
          s.frequency !== 'annual' &&
          list.findIndex((x) => (rental ? x.entity === s.entity : x.metric === s.metric)) === i,
      )
      .slice(0, 4)
    const title = panel.id === 'power' && group === '部署' && rawTitle === '设备交付' ? '公司收入' : rawTitle
    return [{ title, primary: rawTitle === primary, series, readings }]
  })
}

const compareGroup = (s: ComputeSeries) => (s.unit === 'currency' ? (s.currency ?? 'USD') : s.unit)
function currencyGroups(trends: ComputeSeries[], metric: string) {
  const groups = new Map<string, Set<string>>()
  for (const s of trends) {
    if (s.metric !== metric) continue
    const key = compareGroup(s)
    if (!groups.has(key)) groups.set(key, new Set())
    groups.get(key)!.add(s.entity)
  }
  return [...groups]
    .filter(([, ids]) => ids.size > 1)
    .sort((a, b) => b[1].size - a[1].size)
    .map(([key]) => key)
}

export function comparison(
  panel: ComputePanel,
  trends: ComputeSeries[],
  deployment: boolean,
  requestedMetric?: string,
  requestedCurrency?: string,
) {
  const options =
    panel.id === 'rental'
      ? []
      : [...new Set(panel.charts.flatMap(([, metrics]) => metrics))].filter(
          (m) => currencyGroups(trends, m).length,
        )
  const lead = deployment ? 'it_capacity_mw' : leadMetric[panel.id]
  const metric =
    requestedMetric && options.includes(requestedMetric)
      ? requestedMetric
      : lead && options.includes(lead)
        ? lead
        : (options[0] ?? '')
  const currencies = trends.some((s) => s.metric === metric && s.unit === 'currency')
    ? currencyGroups(trends, metric)
    : []
  const currency =
    requestedCurrency && currencies.includes(requestedCurrency) ? requestedCurrency : currencies[0]
  const candidates = panel.entities.flatMap((id) => {
    const matches = trends
      .filter((s) => s.entity === id && s.metric === metric && (!currency || compareGroup(s) === currency))
      .sort(
        (a, b) =>
          Number(a.scope !== 'consolidated') - Number(b.scope !== 'consolidated') ||
          Number(a.basis === 'non-GAAP') - Number(b.basis === 'non-GAAP') ||
          b.points.length - a.points.length,
      )
    return matches.slice(0, 1)
  })
  return { options, metric, currencies, currency, candidates }
}
