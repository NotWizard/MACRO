import { expect, test, type Page } from '@playwright/test'

const report = {
  status: 'ok',
  overall: '**现状** 测试摘要',
  sections: { credit: '分项评论' },
  report: '# 总判断\n**信用** 与外需',
  report_status: 'ready',
  provenance: { model: 'fixture', data_as_of: { macro_score: '2026-10' } },
}
async function fixture(page: Page) {
  const paths: string[] = []
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1/', '')
    paths.push(path)
    expect(route.request().method()).toBe('GET')
    const records = [
      { date: '2025-07-01', m2_yoy: 7, new_rmb_loan: -4296, loan_yoy: -431.7, loan_yoy_change: -3488 },
    ]
    const data =
      path === 'commentary'
        ? report
        : path === 'signals'
          ? {}
          : path === 'signals/history'
            ? { items: [] }
            : path.startsWith('cycles/')
              ? { series: [], latest_phase: null }
              : path === 'real-estate'
                ? { assessment: {} }
                : path === 'sources/health'
                  ? { status: 'unknown', sources: [] }
                  : { records }
    await route.fulfill({ json: data })
  })
  return paths
}
test('report link, Escape and restored reading focus; a new historical range does not reload the score', async ({
  page,
}) => {
  const paths = await fixture(page)
  await page.goto('/overview')
  const link = page.getByRole('link', { name: '查看全文' })
  await expect(link).toBeVisible()
  const signals = paths.filter((s) => s === 'signals').length
  await page.getByRole('radio', { name: '5Y', exact: true }).click()
  await expect(link).toBeVisible()
  expect(paths.filter((s) => s === 'signals')).toHaveLength(signals)
  await link.click()
  const title = page.getByRole('heading', { name: '中国宏观分析报告' })
  await expect(title).toBeFocused()
  await expect(page.getByRole('heading', { name: '总判断' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/overview$/)
  await expect(link).toBeFocused()
  await link.click()
  await expect(title).toBeVisible()
  await page.goBack()
  await expect(link).toBeFocused()
  await page.goto('/overview/report')
  await page.getByRole('button', { name: '关闭完整报告并返回综合概览' }).click()
  await expect(page).toHaveURL(/\/overview$/)
})
test('Merrill investment uses published cumulative growth, not nominal monthly ratios', async ({ page }) => {
  await fixture(page)
  await page.route('**/api/v1/table/domestic_demand*', route => route.fulfill({ json: { records: [
    { date: '2021-11-01', retail_yoy: 3.9, fai_yoy: 196.65, fai_cum_yoy: 5.2 },
    { date: '2021-12-01', retail_yoy: 1.7, fai_yoy: 160.84, fai_cum_yoy: 4.9 },
  ] } }))
  await page.goto('/merrill-clock')
  const chart = page.getByRole('heading', { name: '消费与固定资产投资' }).locator('xpath=ancestor::section[1]')
  await chart.getByRole('button', { name: /查看数据表/ }).click()
  await chart.getByRole('combobox').selectOption({ label: '固定资产投资累计同比 (%)' })
  await expect(chart.getByRole('row', { name: /2021-11-01.*5\.2/ })).toBeVisible()
  await expect(chart.getByRole('row', { name: /2021-12-01.*4\.9/ })).toBeVisible()
})

test('credit: keyboard changes loan comparison; the chart and its data table share the same negative observation', async ({
  page,
}) => {
  await fixture(page)
  await page.goto('/credit-cycle')
  const chart = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: '新增人民币贷款与同比' }) })
    .last()
  const mode = chart.getByRole('radio', { name: '金额差额' })
  await mode.focus()
  await page.keyboard.press('ArrowRight')
  await expect(chart.getByRole('radio', { name: '同比%' })).toBeChecked()
  await chart.getByRole('button', { name: /查看数据表/ }).click()
  await expect(chart.getByRole('cell', { name: '-4,296' })).toBeVisible()
  await expect(page.getByText('分项评论', { exact: true })).toBeVisible()
})
test('all seven detail routes render the original chart inventory without runtime errors', async ({ page }) => {
  await fixture(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const [path, title, count] of [
    ['merrill-clock', '美林时钟', 5],
    ['credit-cycle', '信用周期', 6],
    ['inventory-cycle', '库存周期', 4],
    ['debt-cycle', '债务周期', 4],
    ['real-estate', '房地产市场', 4],
    ['demographics', '人口与城镇化', 4],
    ['fiscal-external', '财政与外需', 5],
  ] as const) {
    await page.goto('/' + path)
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { level: 3 })).toHaveCount(count)
    await expect(page.getByRole('status').filter({ hasText: '加载中…' })).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('explicit regeneration only: disclose the stale batch and poll until the new report is ready', async ({
  page,
}) => {
  await fixture(page)
  let writes = 0,
    reads = 0
  const old = { ...report, stale: true }
  await page.route('**/api/v1/session', (route) => route.fulfill({ json: { token: 'fixture' } }))
  await page.route('**/api/v1/commentary', (route) => {
    expect(route.request().method()).toBe('GET')
    reads++
    return route.fulfill({ json: writes ? { ...report, overall: '新一期解读' } : old })
  })
  await page.route('**/api/v1/commentary/regenerate', (route) => {
    expect(route.request().method()).toBe('POST')
    writes++
    return route.fulfill({ json: { ...old, status: 'generating', regenerating: true } })
  })
  await page.goto('/overview')
  await expect(page.getByText(/上一版分析与当前数据/)).toBeVisible()
  expect(writes).toBe(0)
  await page.getByRole('button', { name: '重新分析' }).click()
  await expect(page.getByRole('button', { name: '生成中…' })).toBeDisabled()
  await expect(page.getByText('新一期解读', { exact: true })).toBeVisible()
  expect(writes).toBe(1)
  expect(reads).toBeGreaterThanOrEqual(2)
})
