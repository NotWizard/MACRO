import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url())
    const path = url.pathname.replace('/api/v1/', '')
    const payload: Record<string, unknown> = {
      'derived/monthly':{records:[{ date:url.searchParams.get('end') ?? '2026-10-01', m2_yoy:7 }]},
      signals:{}, 'signals/history':{items:[]}, commentary:{status:'empty', sections:{}},
      'crcl/overview':{snapshots:{valuation:{market_cap:1e10}}},
      'crcl/metrics':{metrics:{usdc_circ:{points:[{date:'2026-10-01', value:1e9}]}}},
      'crcl/events':{events:[]}, 'crcl/alerts':{rules:[]}, 'crcl/logs':{logs:[]},
      'crcl/fundamentals':{quarters:[{period:'2026Q3',reserve_return_rate_pct:3.5, distribution_cost_ratio_pct:50}]},
      'sources/health':{status:'unknown',updated_at:null,sources:[]},
    }
    expect(route.request().method()).toBe('GET')
    return route.fulfill({json:payload[path] ?? {}})
  })
})

for (const [path, label] of [
  ['/crcl-monitor#crcl-transition', '其他收入（剔除一次性）说明'],
  ['/merrill-clock', 'CPI vs PPI 同比说明'],
]) {
  test(`指标说明横向可读且不超出屏幕：${label}`, async ({page, hasTouch}) => {
    await page.goto(path)
    const trigger = page.getByRole('button', {name: label, exact: true})
    if (hasTouch) await trigger.tap()
    else await trigger.hover()
    // On fast keyboard navigation the preceding tooltip can still be animating closed.
    // Verify the popup associated with this trigger, not any tooltip on the page.
    if (!hasTouch) await expect(trigger).toHaveAttribute('aria-describedby', /\S+/)
    const descriptionId = hasTouch ? null : await trigger.getAttribute('aria-describedby')
    const popup = hasTouch ? page.getByRole('dialog', {name: label})
      : page.getByRole('tooltip').and(page.locator(`[id=${JSON.stringify(descriptionId)}]`))
    await expect(popup).toBeVisible()
    await expect.poll(() => popup.evaluate(el => {
      const {left, top, right, bottom, width, height} = el.getBoundingClientRect()
      return width >= 200 && height < width && left >= 0 && top >= 0
        && right <= innerWidth && bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1
    })).toBe(true)
    await page.keyboard.press('Escape')
    await expect(popup).not.toBeVisible()
    if (!hasTouch) {
      await page.mouse.move(0, 0)
      await trigger.focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Shift+Tab')
      await expect(trigger).toBeFocused()
      await expect(popup).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(popup).not.toBeVisible()
    }
  })
}

test('history filters: focus, invalid range, real update, reset and light dismiss', async ({page}) => {
  await page.goto('/overview')
  const trigger = page.getByRole('button',{name:'自定义',exact:true})
  const popup = page.getByRole('dialog',{name:'自定义历史区间'})
  // Reproduce a long real report with the trigger near the lower viewport edge.
  await page.addStyleTag({ content:'section.card-elevated:first-of-type {min-height:120vh}' })
  await trigger.evaluate(el=>el.scrollIntoView({block:'end'}))
  await trigger.click()
  await expect(popup).toBeVisible()
  await expect.poll(async()=> (await popup.boundingBox())?.width ?? 0).toBeGreaterThan(200)
  await page.keyboard.press('Escape')
  await expect(popup).not.toBeVisible()
  await expect(trigger).toBeFocused()
  await trigger.click()
  await popup.getByLabel('开始月份').fill('2021-01')
  await popup.getByLabel('结束月份').fill('2020-12')
  await popup.getByRole('button',{name:'应用'}).click()
  await expect(popup.getByRole('alert')).toHaveText('结束月份不能早于开始月份。')
  await popup.getByLabel('开始月份').fill('2020-01')
  const request = page.waitForRequest(r=>r.url().includes('end=2020-12-31') && r.url().includes('start=2020-01-01'))
  await popup.getByRole('button',{name:'应用'}).click()
  await request
  await expect(popup).not.toBeVisible()
  const custom = page.getByRole('button',{name:'2020-01 至 2020-12'})
  await custom.click()
  await page.getByRole('heading',{name:'历史关键指标'}).click()
  await expect(popup).not.toBeVisible()
  await custom.click()
  await popup.getByRole('button',{name:'重置为全部'}).click()
  await expect(page.getByRole('radio',{name:'全部',exact:true})).toBeChecked()
  await expect(trigger).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('Circle links survive reload and history; scenario is keyboard selectable', async ({page})=>{
  await page.goto('/crcl-monitor')
  const nav = page.getByRole('navigation',{name:'CRCL 监控分区'})
  const overview = nav.getByRole('link',{name:'总览与估值拆解'})
  const section = nav.getByRole('link',{name:/第二曲线/})
  await expect(overview).toHaveAttribute('aria-current','page')
  const group = page.getByRole('radiogroup',{name:'主业估值倍数'})
  await group.getByRole('radio',{name:'15x'}).focus()
  await page.keyboard.press('ArrowRight')
  await expect(group.getByRole('radio',{name:'20x'})).toBeChecked()
  await expect(page.getByText('储备主业估算价值 (20x)')).toBeVisible()
  await section.click()
  await expect(page).toHaveURL(/#crcl-transition$/)
  await page.reload()
  await expect(section).toHaveAttribute('aria-current','page')
  await page.goBack()
  await expect(overview).toHaveAttribute('aria-current','page')
  await page.goForward()
  await expect(section).toHaveAttribute('aria-current','page')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
