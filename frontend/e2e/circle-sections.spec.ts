import { expect, test } from '@playwright/test'

// One session must read each business source only when its section actually needs it.
test('Circle 按区取数、失败局部重试、日志按需与估值上下文', async ({ page }) => {
  const reads: string[] = [],
    writes: string[] = []
  let failArc = true
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request(),
      u = new URL(req.url()),
      path = u.pathname.split('/').at(-1)!
    if (req.method() !== 'GET') {
      writes.push(path)
      return route.abort()
    }
    if (!u.pathname.includes('/crcl/')) return route.fulfill({ json: { status: 'unknown', sources: [] } })
    const keys = u.searchParams.get('keys') ?? ''
    if (keys.includes('stablecoin_total') || keys.includes('arc_tvl')) expect(u.searchParams.get('max_points')).toBe('5000')
    reads.push(path === 'metrics' ? keys : path)
    const points = [
      { date: '2026-10-01', value: 23456 },
      { date: '2026-10-02', value: 23512 },
    ]
    if (keys.includes('arc_tvl') && failArc) {
      failArc = false
      return route.fulfill({ status: 422, json: { detail: 'fixture' } })
    }
    const table: Record<string, unknown> = {
      overview: {
        snapshots: { valuation: { market_cap: 3e9 } },
        alert_summary: { triggered: [], levels: {}, rule_count: 2 },
      },
      fundamentals: {
        quarters: [
          {
            period: '2026Q3',
            reserve_return_rate_pct: 3.5,
            distribution_cost_ratio_pct: 50,
            subscription_services_revenue_m: 10,
            transaction_revenue_m: 7,
          },
        ],
        second_curve: {
          arc_rwa: {
            as_of: '2026-11-19',
            balance_m: 5.29,
            scope: 'provider_sample',
            coverage: '样本覆盖不全',
            source: 'https://example.org/rwa',
          },
        },
      },
      metrics: { metrics: Object.fromEntries(keys.split(',').map((k) => [k, { points }])) },
      alerts: { rules: [] },
      events: { events: [] },
      logs: {
        logs: [
          {
            run_id: 'fixture',
            ts: '2026-10-01',
            source: 'fixture-source',
            status: 'ok',
            message: 'verified log',
            duration_ms: 30,
          },
        ],
      },
    }
    return route.fulfill({ json: table[path] ?? {} })
  })
  await page.goto('/crcl-monitor?view=stable')
  const nav = page.getByRole('navigation', { name: 'CRCL 监控分区' })
  await page.getByRole('radio', { name: '20x', exact: true }).click()
  await expect(page.getByText('储备主业估算价值 (20x)')).toBeVisible()
  expect(reads.sort()).toEqual(['crcl_close,usdc_circ,treasury_3m', 'fundamentals', 'overview'])
  await nav.getByRole('link', { name: /第二曲线/ }).click()
  await expect(page).toHaveURL(/\?view=stable#crcl-transition$/)
  await expect(page.getByRole('button', { name: '订阅与服务收入说明' })).toBeVisible()
  await expect(page.getByRole('button', { name: '重试Arc 日频指标' })).toBeVisible()
  await page.getByRole('button', { name: '重试Arc 日频指标' }).click()
  await expect(page.getByRole('button', { name: '重试Arc 日频指标' })).toHaveCount(0)
  await expect(page.getByText(/样本覆盖不全/)).toBeVisible()
  expect(reads.filter((v) => v === 'fundamentals')).toHaveLength(1)
  await nav.getByRole('link', { name: /里程碑/ }).click()
  await expect(page.getByText('当前分类暂无已记录的里程碑。')).toBeVisible()
  expect(reads).not.toContain('logs')
  await page.getByRole('button', { name: /采集与告警日志/ }).click()
  await expect(page.getByRole('table', { name: 'Circle 最近采集与告警日志' })).toContainText('verified log')
  await nav.getByRole('link', { name: /第一曲线/ }).click()
  await expect(page.getByRole('table', { name: 'Circle 多季财务与经营指标' })).toContainText('2026Q3')
  await nav.getByRole('link', { name: '总览与估值拆解' }).click()
  await expect(page.getByRole('radio', { name: '20x' })).toBeChecked()
  expect(reads.filter((v) => v === 'crcl_close,usdc_circ,treasury_3m')).toHaveLength(1)
  expect(reads.filter((v) => v.includes('stablecoin_total') && v.includes('usdc_circ'))).toHaveLength(1)
  expect(reads.filter((v) => v === 'logs')).toHaveLength(1)
  expect(writes).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
