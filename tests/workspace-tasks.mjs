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
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => ({
      name: '同名', identity: window.project, async *values() {}
    })
  })
  await page.goto('http://localhost/index.html')
  const choose = async id => {
    await page.evaluate(value => {window.project = value}, id)
    await page.locator('.projectSwitcher').click()
    await page.locator('[data-workspace="open-folder"]').click()
    await page.locator('button.folder').waitFor()
  }
  const draft = page.locator('textarea[aria-label="消息"]')
  await draft.fill('临时')
  await choose('A')
  console.log('A initial:', JSON.stringify(await draft.inputValue()))
  await draft.fill('A draft')
  await choose('B')
  console.log('B initial:', JSON.stringify(await draft.inputValue()))
  await draft.fill('B draft')
  await choose('A')
  console.log('A restored:', JSON.stringify(await draft.inputValue()))
  assert.equal(await draft.inputValue(), 'A draft')
  const selector = page.getByLabel('切换工作空间', {exact:true})
  await selector.click()
  await page.locator(`#workspace-menu [data-workspace="temporary"]`).click()
  await expect(draft).toHaveValue('临时')
  await selector.click()
  await page.locator(`#workspace-menu [data-workspace="${'B'}"]`).click()
  await expect(draft).toHaveValue('B draft')
  for (let i = 0; i < 3; i++) await page.locator('button.new').click()
  assert.equal(await page.locator('.taskName').count(), 2)
  await page.locator('.taskName').first().click()
  assert.equal(await draft.inputValue(), 'B draft')
  await page.getByLabel('任务操作',{exact:true}).selectOption('pin')
  await page.getByRole('button',{name:'搜索任务',exact:true}).click()
  await page.getByRole('searchbox').fill('不存在')
  assert.equal(await page.locator('.taskName').count(), 0)
  await page.getByRole('searchbox').press('Escape')
  await page.getByLabel('任务操作',{exact:true}).selectOption('archive')
  await page.getByRole('button',{name:/已归档/}).click()
  assert.equal(await page.locator('.taskName').count(), 1)
  await page.getByLabel('任务操作',{exact:true}).selectOption('restore')
  assert.equal(await page.locator('.taskName').count(), 2)
  console.log('PASS temporary, switch, reuse, draft, pin, search, archive, restore')
} finally {
  await browser.close()
}
