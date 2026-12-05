import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'})
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}})
  await page.goto('http://127.0.0.1:5173')
  const ready = () => page.locator('canvas[data-ready="true"]').waitFor()
  await ready()
  for (const handle of await page.getByRole('separator').all()) {
    const box = await handle.boundingBox()
    await page.mouse.move(box.x+box.width/2, box.y+40)
    await page.mouse.down()
    await page.mouse.move(box.x+35,box.y+40)
    await page.mouse.up()
    assert.ok(Math.abs((await handle.boundingBox()).x-box.x)>10)
  }
  for(const name of ['文件','对话','预览']){
    await page.getByRole('button',{name:'关闭'+name+'栏',exact:true}).click()
    await page.getByRole('button',{name:'布局',exact:true}).click()
    await page.getByLabel('显示'+name+'栏').check()
    await page.getByRole('button',{name:'布局',exact:true}).click()
  }
  await page.getByRole('button',{name:'关闭预览栏'}).click()
  await page.locator('.attachment').first().click()
  await ready()
  await page.locator('.attachment').nth(1).click()
  await ready()
  assert.equal(await page.locator('.tab').count(),2)
  await page.locator('.tab.active button').last().click()
  await ready()
  assert.equal(await page.locator('.tab').count(),1)
  await page.getByRole('button',{name:'下一页'}).click()
  await page.locator('canvas[data-page="2"][data-ready="true"]').waitFor()
  await page.locator('input[webkitdirectory]').setInputFiles('public/reports')
  await page.locator('.tree').getByRole('button',{name:'methods.pdf',exact:true}).click()
  await ready()
  await page.locator('input[webkitdirectory]').setInputFiles('docs')
  await page.locator('.tree').getByRole('button',{name:'handoff.md'}).waitFor()
  assert.equal(await page.locator('.tree').getByText('methods.pdf').count(),0)
  console.log('Workspace switch and PDF preview passed')
} finally { await browser.close() }

