type Row = Record<string, unknown>
const observed = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
export const fmt = (v: number) => v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
export const signed = (v: number) => (v > 0 ? '+' : '') + fmt(v)

/** Preserve a common period and its denominator; never combine asynchronous releases. */
export function latestJoint(rows: Row[], cols: string[]) {
  let latest: Row | undefined
  for (const row of rows)
    if (typeof row.date === 'string' && cols.every(c => observed(row[c])) &&
      (!latest || row.date > String(latest.date))) latest = row
  if (!latest) return null
  return { period: String(latest.date).slice(0, 7), values: cols.map(c => latest[c] as number) }
}

export function radarReadings(a: Row) {
  return [
    ['leverage_space', '杠杆空间', 'as_of_leverage'],
    ['price_momentum', '价格动能', 'as_of_price'],
    ['rate_env', '利率环境', 'as_of_lpr'],
  ].map(([key, label, period]) => {
    const score = a[key + '_score']
    return { label, score: a[key + '_available'] === true && observed(score) ? score : null,
      period: typeof a[period] === 'string' ? String(a[period]).slice(0, 7) : '' }
  })
}

export function cityCoverage(rows: Row[], cities: readonly string[]) {
  const latest = rows.reduce((date, r) => typeof r.date === 'string' && cities.includes(String(r.city)) && r.date > date ? r.date : date, '')
  if (!latest) return null
  const values = new Map<string, number>()
  for (const row of rows)
    if (row.date === latest && cities.includes(String(row.city)) && observed(row.new_yoy)) values.set(String(row.city), row.new_yoy)
  return { period: latest.slice(0, 7), count: values.size, rising: [...values.values()].filter(v => v > 100).length }
}

export function loanComparison(row: Row) {
  const now = row.new_rmb_loan, change = row.loan_yoy_change
  if (!observed(now) || !observed(change)) return ''
  const base = now - change
  const diff = change === 0 ? '与上年同月持平'
    : now < 0 && base < 0 ? `净减少额比上年同月${change < 0 ? '扩大' : '缩小'} ${fmt(Math.abs(change))} 亿元`
    : `比上年同月${change > 0 ? '多增' : '少增'} ${fmt(Math.abs(change))} 亿元`
  const method = base === 0 ? '；基数为零，不算百分比' : base < 0 ? '；负基数，百分比按上年绝对值计算' : ''
  return `本期 ${fmt(now)} 亿元，上年同月 ${fmt(base)} 亿元；${diff}${method}`
}
