import { test, expect } from '@playwright/test'
test('主题持久化、数据源健康与移动导航不触发采集', async ({ page }) => {
  const calls: string[] = [],
    writes: string[] = []
  await page.route('**/api/v1/**', (route) => {
    const p = new URL(route.request().url()).pathname.slice(8)
    calls.push(p)
    if (route.request().method() !== 'GET') {
      writes.push(p)
      return route.abort()
    }
    const json =
      p === 'sources/health'
        ? {
            status: 'yellow',
            updated_at: '2026-11-23',
            sources: [
              {
                table: 'credit',
                channel: 'PBoC',
                ok: true,
                attempted: true,
                warning: '保留上次结果',
                changes: { m2: { advanced: true, latest: '2026-10' } },
              },
            ],
          }
        : p === 'derived/monthly'
          ? { records: [{ date: '2026-10-01', m2_yoy: 7.1 }] }
          : p === 'signals/history'
            ? { items: [] }
            : p === 'commentary'
              ? { status: 'empty', sections: {} }
              : p === 'ai/profiles'
                ? { profiles: [] }
                : {}
    return route.fulfill({ json })
  })
  await page.goto('/ai-settings')
  await expect(page.getByRole('heading', { name: 'AI 设置', exact: true })).toBeVisible()
  expect(calls).not.toContain('sources/health')
  const select = page.getByLabel('切换功能板块')
  if (await select.isVisible()) await select.selectOption('/overview')
  else await page.getByRole('navigation', { name: '主导航' }).getByRole('link', { name: '综合概览' }).click()
  const health = page.getByRole('button', { name: '数据源健康：注意' })
  await health.click()
  const dialog = page.getByRole('dialog', { name: '数据源健康详情' })
  await dialog.locator('summary').click()
  await expect(dialog.getByText('m2 · 2026-10 · 新观测')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(health).toBeFocused()
  const before = await page.locator('html').getAttribute('data-theme')
  await page.getByRole('button', { name: /切换为.*主题/ }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', before === 'light' ? 'dark' : 'light')
  const tip = page.getByRole('button', { name: 'M2 同比说明' })
  await tip.scrollIntoViewIfNeeded()
  if (await page.evaluate(() => matchMedia('(any-pointer:coarse)').matches)) {
    await tip.click()
    await expect(page.getByRole('dialog', { name: 'M2 同比说明' })).toContainText('广义货币')
  } else {
    await tip.focus()
    await expect(page.getByRole('tooltip')).toContainText('广义货币')
  }
  expect(writes).toEqual([])
})
