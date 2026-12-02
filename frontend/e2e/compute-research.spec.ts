import {expect,test} from '@playwright/test'

test('从总览精确进入 NAND，来源返回后保留品种；手机布局不溢出',async({page})=>{
  const scope='512Gb TLC NAND'; const metric='nand_wafer_spot_price'
  const s={id:'nand',entity:'MEM_NAND',metric,unit:'USD/die',frequency:'weekly',kind:'actual',basis:'reported',scope,currency:'USD',
    points:[{period_end:'2026-11-16',value:14.238},{period_end:'2026-11-23',value:13.786}],horizons:{'4w':-18.34,'13w':null}}
  const entities={MEM_NAND:{name:'512Gb TLC NAND'},MEM_DDR5:{name:'DDR5'}}
  const summary={as_of:'2026-11-26',observation_count:2,data_hash:'v',analysis:null,entities,metrics:{[metric]:{id:metric,label:'裸晶报价'}},
    sources:[],panels:[{id:'rental',title:'市场价格'}],pulse:{hyperscaler_capex:[],earnings_leaders:[],odm_momentum:[],rental_snapshot:[],key_changes:[
      {entity:'MEM_NAND',panel:'rental',lens:'memory',series_id:'nand',metric,unit:'USD/die',previous:14.238,value:13.786,previous_date:'2026-11-16',date:'2026-11-23'}]}}
  const panel={id:'rental',title:'市场价格',question:'价格有什么变化？',entities:Object.keys(entities),charts:[],series:[s],
    lenses:{memory:{title:'存储现货',note:'不是 HBM 价格。',entities:['MEM_DDR5','MEM_NAND'],charts:[['固定规格',[metric]]]}}}
  await page.route('**/api/v1/**',r=>{
    const path=new URL(r.request().url()).pathname
    expect(r.request().method()).toBe('GET')
    return r.fulfill({json:path.endsWith('/compute/overview')?summary:path.endsWith('/panels/rental')?panel:path.endsWith('/series/nand')?
      {...s,points:s.points.map(p=>({...p,unit:s.unit,source_url:'https://example.org/price',published_at:p.period_end,method:'agent'}))}:{}})
  })
  await page.goto('/ai-compute')
  await page.getByRole('link',{name:/512Gb TLC NAND.*看证据/}).click()
  await expect(page).toHaveURL(/lens=memory&entity=MEM_NAND#compute-rental/)
  await expect(page.getByRole('radio',{name:'512Gb TLC NAND'})).toBeChecked()
  await expect(page.getByText(/四周 -18.34%/)).toBeVisible()
  await expect(page.getByText(/十三周 无可比基期/)).toBeVisible()
  await page.getByRole('link',{name:'查看裸晶报价来源'}).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('radio',{name:'512Gb TLC NAND'})).toBeChecked()
  await page.getByRole('radio',{name:'DDR5',exact:true}).click()
  await expect(page.getByText(/暂无同口径的已核实观测/)).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('radio',{name:'512Gb TLC NAND'})).toBeChecked()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
