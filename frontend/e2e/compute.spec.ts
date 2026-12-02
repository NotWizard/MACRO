import { expect, test, type Page } from '@playwright/test'
import type { ComputePanel, ComputeOverview } from '../src/api/compute'

const sections = [
  ['earnings', '盈利现状与预期'],
  ['demand', '客户需求与资本投入'],
  ['manufacturing', '制造与交付'],
  ['rental', '算力租赁'],
  ['power', '电力部署'],
  ['quality', '库存质量'],
]
const metrics = {
  cash_capex: {
    id: 'cash_capex',
    label: '现金 CapEx',
    unit: 'currency',
    description: '当季现金购置 PP&E。',
    derived: false,
  },
}
const entities = Object.fromEntries(
  ['A', 'B', 'C'].map((id) => [
    id,
    { id, name: '公司 ' + id, group: '云客户', currency: 'USD', note: '', tier: 'core' },
  ]),
)
const overview: ComputeOverview = {
  as_of: '2026-11-01',
  observation_count: 100,
  data_hash: 'v1',
  panels: sections.map(([id, title]) => ({ id, title })),
  metrics,
  entities,
  sources: [],
  analysis: null,
}
const data = (id: string): ComputePanel => ({
  id,
  title: sections.find(([key]) => key === id)![1],
  entities: Object.keys(entities),
  question: '订单、收入和资本开支能否相互验证？',
  as_of: '2026-11-01',
  caveat: '只比较同币种数据。',
  charts: [['资本投入', ['cash_capex']]],
  series: Object.keys(entities).map((entity) => ({
    id: 'capex-' + entity,
    entity,
    metric: 'cash_capex',
    kind: 'actual',
    unit: 'currency',
    currency: 'USD',
    basis: 'US-GAAP',
    scope: 'consolidated',
    frequency: 'quarterly',
    points: [
      { period_end: '2026-06-30', value: 12e9 },
      { period_end: '2026-09-30', value: 15e9 },
    ],
  })),
})
async function fixtures(page: Page, conflict = false) {
  const writes: string[] = [],
    panels: string[] = [],
    overviewCalls: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname.replace('/api/v1/', '')
    if (request.method() !== 'GET') {
      writes.push(path)
      return route.abort()
    }
    if (path === 'compute/overview') {
      const version = conflict && overviewCalls.length ? 'v2' : 'v1'
      overviewCalls.push(version)
      return route.fulfill({ json: { ...overview, data_hash: version } })
    }
    if (path.startsWith('compute/panels/')) {
      const [, , id, , series] = path.split('/')
      const version = url.searchParams.get('version')
      if (!series) {
        panels.push(id + ':' + version)
        if (conflict && version === 'v1') return route.fulfill({ status: 409, json: { detail: 'changed' } })
        return route.fulfill({ json: data(id) })
      }
      const record = data(id).series.find((s) => s.id === series)
      if (!record) return route.fulfill({ status: 404, json: { detail: 'unknown' } })
      return route.fulfill({
        json: {
          ...record,
          points: record.points.map((p) => ({
            ...p,
            unit: 'currency',
            currency: 'USD',
            published_at: '2026-11-01',
            frequency: 'quarterly',
            method: '财报披露',
            source_locator: '第 12 页',
            source_excerpt: '现金流量表',
            source_url: 'https://example.com/report',
          })),
        },
      })
    }
    return route.fulfill({ json: { status: 'unknown', sources: [] } })
  })
  return { writes, panels, overviewCalls }
}
test('算力板块只读：键盘选公司、比较、证据深链与返回', async ({ page }) => {
  const network = await fixtures(page)
  await page.goto('/ai-compute')
  const nav = page.getByRole('navigation', { name: '算力研究板块' })
  await expect(nav.getByRole('link')).toHaveCount(7)
  await expect(page.getByRole('heading', { name: '经营判断' })).toBeVisible()
  expect(network.panels).toEqual([])
  await nav.getByRole('link', { name: '客户与资金' }).click()
  const companies = page.getByRole('radiogroup', { name: '观察公司' })
  await companies.getByRole('radio', { name: '公司 A' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(companies.getByRole('radio', { name: '公司 B' })).toBeChecked()
  await expect(page.getByRole('heading', { name: '公司 B · 资本投入' })).toBeVisible()
  const source = page.getByRole('link', { name: '查看现金 CapEx来源' })
  await source.focus()
  await source.press('Enter')
  const dlg = page.getByRole('dialog', { name: '原始数据与口径' })
  await expect(dlg).toBeVisible()
  await expect(dlg.getByRole('heading', { name: '公司 B · 现金 CapEx' })).toBeVisible()
  await expect(page).toHaveURL(/\?series=capex-B#compute-demand$/)
  await expect(dlg.getByRole('button', { name: '关闭' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dlg).not.toBeVisible()
  await expect(source).toBeFocused()
  await page.goForward()
  await expect(dlg).toBeVisible()
  await page.goBack()
  await page.getByRole('radio', { name: '横向对比' }).click()
  await page.getByRole('checkbox', { name: '公司 A' }).uncheck()
  await page.getByRole('checkbox', { name: '公司 B' }).uncheck()
  await expect(page.getByRole('checkbox', { name: '公司 C' })).toBeDisabled()
  await nav.getByRole('link', { name: '制造交付' }).click()
  await expect(page.getByRole('heading', { name: '制造与交付' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('checkbox', { name: '公司 C' })).toBeDisabled()
  expect(network.panels.filter((s) => s.startsWith('demand:'))).toHaveLength(1)
  await page.goto('/ai-compute?series=capex-C#compute-demand')
  await expect(dlg.getByRole('heading', { name: '公司 C · 现金 CapEx' })).toBeVisible()
  await dlg.getByRole('button', { name: '关闭' }).click()
  await expect(dlg).not.toBeVisible()
  await expect(page).toHaveURL(/\/ai-compute#compute-demand$/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(network.writes).toEqual([])
})
test('算力快照切换时按新版本重取，缺失原始披露可关闭和重试', async ({ page }) => {
  const network = await fixtures(page, true)
  await page.goto('/ai-compute?series=missing#compute-demand')
  const dlg = page.getByRole('dialog', { name: '原始数据与口径' })
  await expect(dlg.getByRole('alert')).toContainText('来源暂时无法读取')
  await dlg.getByRole('button', { name: '重新读取' }).click()
  await expect(dlg.getByRole('alert')).toBeVisible()
  await dlg.getByRole('button', { name: '关闭' }).click()
  await expect(page.getByRole('heading', { name: '客户需求与资本投入' })).toBeVisible()
  expect(network.panels).toContain('demand:v2')
  expect(network.overviewCalls).toEqual(['v1', 'v2'])
  expect(network.writes).toEqual([])
})
