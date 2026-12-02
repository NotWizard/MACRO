import { test, expect } from '@playwright/test'

// Writes are strictly local fixtures: never send a prompt, key or collection job to the live API.
test('AI 配置：焦点边界、取消、服务端失败保留输入、留空密钥不覆盖', async ({ page }) => {
  const writes: { method: string; path: string; body: Record<string, unknown> }[] = []
  let editCount = 0
  const profile = {
    name: 'local',
    preset: 'custom',
    endpoint: 'responses',
    base_url: 'https://example.test/v1',
    model: 'model-a',
    temperature: null,
    source: 'user',
    has_key: true,
  }
  await page.route('**/api/v1/**', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (req.method() !== 'GET') {
      writes.push({ method: req.method(), path, body: req.postDataJSON() })
      if (!path.endsWith('/ai/profiles/local') || req.method() !== 'PUT') return route.abort()
      if (++editCount === 1) return route.fulfill({ status: 422, json: { detail: '请检查模型名称' } })
      return route.fulfill({ json: profile })
    }
    return route.fulfill({
      json: path.endsWith('/session')
        ? { token: 'test-only' }
        : path.endsWith('/ai/profiles')
          ? { profiles: [profile], active_profile: 'local' }
          : {},
    })
  })
  await page.goto('/ai-settings')
  const add = page.getByRole('button', { name: '＋ 新增' })
  await add.click()
  const pop = page.getByRole('dialog')
  await expect(pop).toHaveAccessibleName('新增 AI 配置')
  await expect(pop.getByLabel('名称', { exact: true })).toBeFocused()
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab')
    await expect.poll(() => pop.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(pop).not.toBeVisible()
  await expect(add).toBeFocused()
  const edit = page.getByRole('button', { name: '编辑', exact: true })
  await edit.click()
  await expect(pop.getByLabel('API Key')).toHaveValue('')
  await pop.getByLabel('模型', { exact: true }).fill('model-b')
  await pop.getByRole('button', { name: '保存', exact: true }).click()
  await expect(pop.getByRole('alert')).toContainText('请求参数不合法')
  await expect(pop.getByLabel('模型', { exact: true })).toHaveValue('model-b')
  await pop.getByRole('button', { name: '保存', exact: true }).click()
  await expect(pop).not.toBeVisible()
  await expect(edit).toBeFocused()
  expect(writes).toHaveLength(2)
  for (const w of writes) {
    expect(w.body).not.toHaveProperty('api_key')
    expect(w.body.temperature).toBe(null)
  }
})

test('设置分区只读：提示词草稿跨分区保留、历史只有展开才读取', async ({ page }) => {
  const calls: string[] = [],
    writes: string[] = []
  await page.route('**/api/v1/**', (route) => {
    const req = route.request(),
      p = req.url().split('/api/v1/')[1]
    if (req.method() !== 'GET') {
      writes.push(p)
      return route.abort()
    }
    calls.push(p)
    return route.fulfill({
      json:
        p === 'ai/profiles'
          ? { profiles: [], active_profile: null }
          : p === 'ai/templates'
            ? { defaults: { system: '系统示例' }, overrides: {}, template_hash: '123456789' }
            : p === 'commentary/history'
              ? { items: [{ generated_at: 'ts', status: 'ok' }] }
              : p.startsWith('commentary/history?ts=')
                ? { overall: '历史总评', sections: {} }
                : {},
    })
  })
  await page.goto('/ai-settings')
  const tabs = page.getByRole('radiogroup', { name: 'AI 设置分区' })
  await tabs.getByText('提示词模板').click()
  await page.getByLabel('系统提示', { exact: true }).fill('未保存草稿')
  await tabs.getByText('生成历史').click()
  expect(calls.filter((p) => p.startsWith('commentary/history?ts='))).toHaveLength(0)
  await page.locator('summary').filter({ hasText: 'ts' }).click()
  await expect(page.getByText('历史总评', { exact: true })).toBeVisible()
  await tabs.getByText('提示词模板').click()
  await expect(page.getByLabel('系统提示', { exact: true })).toHaveValue('未保存草稿')
  expect(writes).toEqual([])
})
