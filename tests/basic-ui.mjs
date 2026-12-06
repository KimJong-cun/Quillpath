import assert from 'node:assert/strict'
import {chromium, expect} from 'playwright/test'

const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'})
try {
  const page = await browser.newPage({viewport: {width: 1440, height: 900}, permissions: ['clipboard-read', 'clipboard-write']})
  const button = (name, scope = page) => scope.getByRole('button', {name, exact: true})
  const taskRow = name => page.locator('.tasklist > div').filter({has: button(name)})
  const field = name => page.getByLabel(name, {exact: true})
  const send = async text => {
    await field('消息').fill(text)
    await button('发送').click()
  }
  await page.goto('http://127.0.0.1:5173/')
  await expect(page.getByText('示例模式', {exact: true})).toBeVisible()
  await button('关闭 睡眠干预效果报告.pdf').click()
  await expect(page.getByText('从左侧文件栏选择文件，或打开对话中的附件。')).toBeVisible()

  await button('配置模型').click()
  for (const [label, value] of [
    ['供应商名称', '界面测试'], ['API 基础地址', 'https://provider.example/v1'],
    ['模型 ID', 'test-model'], ['API 密钥', 'test-only'],
  ]) await field(label).fill(value)
  await button('保存并启用').click()

  const original = '原问题'
  const markdown = '**原样复制**\n\n- 第二行'
  let attempts = 0
  await page.route('https://provider.example/v1/chat/completions', async route => {
    assert.deepEqual(route.request().postDataJSON().messages, [{role: 'user', content: original}])
    if (++attempts === 1) await route.fulfill({status: 503})
    else await route.fulfill({json: {choices: [{message: {content: markdown}}]}})
  })

  await button('新建任务').click()
  await button('重命名任务', taskRow('新任务')).click()
  await field('任务名称').fill('研究笔记')
  await button('保存名称').click()
  await send(original)
  await expect(page.getByRole('heading', {name: '研究笔记'})).toBeVisible()
  await expect(page.getByText(/供应商返回 HTTP 503/)).toBeVisible()
  await field('消息').fill('保留草稿')
  await button('重试').click()
  await expect(page.getByText('原样复制', {exact: true})).toBeVisible()
  await expect(page.getByText(original, {exact: true})).toHaveCount(1)
  await expect(field('消息')).toHaveValue('保留草稿')
  await button('复制回复').click()
  await expect(page.getByText('已复制', {exact: true})).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(copied.replaceAll('\r\n', '\n'), markdown)
  assert.equal(attempts, 2)

  await button('新建任务').click()
  const temporary = taskRow('新任务')
  await button('删除任务', temporary).click()
  await button('取消').click()
  await expect(button('新任务')).toBeVisible()
  await button('删除任务', temporary).click()
  await button('确认删除').click()
  await expect(button('新任务')).toHaveCount(0)
  await expect(page.getByRole('heading', {name: '研究笔记'})).toBeVisible()

  let markPending
  let finishReply
  const pendingRequest = new Promise(resolve => {markPending = resolve})
  const replyReady = new Promise(resolve => {finishReply = resolve})
  await page.route('https://provider.example/v1/chat/completions', async route => {
    markPending()
    await replyReady
    await route.fulfill({json: {choices: [{message: {content: '继续生成成功'}}]}})
  })
  await send('仍在生成')
  await pendingRequest
  await button('删除任务', taskRow('多中心睡眠干预研究')).click()
  await button('确认删除').click()
  finishReply()
  await expect(page.getByText('继续生成成功', {exact: true})).toBeVisible()
  await expect(page.getByRole('heading', {name: '研究笔记'})).toBeVisible()

  const separator = page.getByRole('separator').first()
  await separator.focus()
  await separator.press('ArrowRight')
  const width = await page.locator('[data-panel-id="文件"]').evaluate(panel => panel.getBoundingClientRect().width)
  assert.ok(width > 300)
  await button('关闭预览栏').click()
  await page.reload()
  await expect(button('关闭预览栏')).toHaveCount(0)
  await button('布局').click()
  await field('显示预览栏').check()
  await expect.poll(() => page.locator('[data-panel-id="文件"]').evaluate(panel => panel.getBoundingClientRect().width)).toBeCloseTo(width)
  await button('恢复默认布局').click()
  await expect.poll(() => page.locator('[data-panel-id="文件"]').evaluate(panel => panel.getBoundingClientRect().width)).toBeLessThan(280)
  await page.reload()
  await expect(button('关闭预览栏')).toBeVisible()
  await expect.poll(() => page.locator('[data-panel-id="文件"]').evaluate(panel => panel.getBoundingClientRect().width)).toBeLessThan(280)
  console.log('Basic UI passed: setup, empty preview, task actions, retry, clipboard and saved layout')
} finally {
  await browser.close()
}
