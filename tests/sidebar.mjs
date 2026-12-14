import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {expect} from 'playwright/test'
import {resolve} from 'node:path'

const browser = await chromium.launch({channel: 'msedge'})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(4500)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.hostname === 'localhost'
      ? route.fulfill({path: resolve('dist', '.' + url.pathname)})
      : route.abort()
  })
  await page.goto('http://localhost/index.html')
  await page.locator('.taskName').first().waitFor()
  const rail=page.locator('aside').first()
  const search=rail.locator('input[type=search]')
  const count=async locator=>locator.evaluateAll(nodes=>nodes.filter(node=>node.offsetWidth>0).length)
  console.log('visible search:',await count(search),'file headings:',await count(rail.locator('.projectFilesHeading')))
  await page.screenshot({path:'.workspace-review1212/rail/check.png',clip:{x:0,y:0,width:380,height:650}})
  assert.equal(await count(search),0)
  assert.equal(await count(rail.locator('.projectFilesHeading')),0)
  await rail.getByRole('button',{name:'搜索任务'}).click()
  await expect(search).toBeFocused()
  await search.fill('无结果')
  await expect(rail.getByText('未找到匹配的任务')).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(rail.locator('.taskName')).toHaveCount(1)
  console.log('PASS search, empty state, Escape')
} finally { await browser.close() }
