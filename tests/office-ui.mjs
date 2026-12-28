import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
import JSZip from 'jszip'

const profile = await mkdtemp(path.join(tmpdir(), 'ei-office-ui-profile-'))
const executable = process.env.EIAGENT_TEST_EXECUTABLE
const workspace = await mkdtemp(path.join(tmpdir(), 'ei-office-ui-workspace-'))
const names = ['excel_read', 'excel_edit', 'ppt_read', 'ppt_create', 'ppt_edit']
const requestLog = []
const output = '实验数据汇报.pptx'
const useExcel = process.env.EIAGENT_TEST_EXCEL === '1'
const folder = useExcel ? '实验数据分析' : undefined
const deliveryRoot = folder ? '交付文档/' + folder + '/' : '交付文档/'
const deliveryPath = deliveryRoot + output
const xlsxPath = deliveryRoot + '实验汇总.xlsx'
const call = (name, args) => ({id: name, type: 'function', function: {name, arguments: JSON.stringify(args)}})
const slide = (title, index) => `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720" lang="zh-CN"><rect width="1280" height="720" fill="#F8F6F1"/><text x="90" y="120" font-family="Arial" font-size="42" fill="#242622">${index + 1}. ${title}</text></svg>`

const server = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  response.setHeader('Access-Control-Allow-Private-Network', 'true')
  if (request.method === 'OPTIONS') return response.writeHead(204).end()
  try {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const {messages, tools} = JSON.parse(Buffer.concat(chunks).toString())
    const last = messages.at(-1)
    requestLog.push({last, tools: tools.map(entry => entry.function.name)})
    let next
    const makePpt = total => call('ppt_create', {output, delivery_folder:folder, slides: ['实验概况', '样品 A', '样品 B', `总分 ${total}`, '汇总'].map(slide)})
    if (last.role === 'user') {
      if (last.content === '只读测试') next = call('ppt_create', {output, slides: [slide('测试', 0)]})
      else if (last.content === '生成数据汇报' && useExcel) next = call('excel_edit', {output: '实验汇总.xlsx', delivery_folder:folder, operations: [
        {tool: 'write_cells', start_cell: 'Sheet1!A1', values: [['样品', '得分'], ['A', 2], ['B', 3]]},
        {tool: 'fill_formula', range: 'Sheet1!B4', formula: '=SUM(B2:B3)'},
      ]})
      else next = makePpt(5)
    } else if (last.tool_call_id === 'excel_edit') {
      next = call('excel_read', {draft: JSON.parse(last.content).proposal.id, range: 'Sheet1!B4'})
    } else if (last.tool_call_id === 'excel_read') {
      const result = JSON.parse(last.content).results[0].text
      assert.match(result, /SUM\(B2:B3\)/)
      assert.match(result, /\b5\b/)
      next = makePpt(5)
    }
    const done = last.tool_call_id === 'ppt_create' && last.content.startsWith('{')
      ? `处理结束。查看 [交付演示](./${encodeURI(deliveryPath)})。` : '处理结束'
    const message = next ? {content: null, tool_calls: [next]} : {content: done}
    response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({choices: [{message}]}))
  } catch (error) {
    console.error(error)
    response.writeHead(500).end()
  }
})

let app
try {
  await once(server.listen(0, '127.0.0.1'), 'listening')
  app = await _electron.launch({
    ...(executable ? {executablePath: path.resolve(executable)} : {}),
    args: [...(executable ? [] : ['desktop/main.mjs']), '--user-data-dir=' + profile],
    timeout: 20_000,
  })
  const page = await app.firstWindow()
  const button = name => page.getByRole('button', {name, exact: true})
  const send = async message => {
    await page.getByRole('textbox', {name: '消息', exact: true}).fill(message)
    await button('发送').click()
  }
  const review = page.getByRole('region', {name: '待审文件改动'})
  const approval = page.getByRole('region', {name: '工具调用确认'})
  await button('配置模型').click()
  for (const [label, value] of Object.entries({'供应商名称':'Office test','API 基础地址':`http://127.0.0.1:${server.address().port}/v1`,'模型 ID':'office-test','API 密钥':'test'})) {
    await page.getByLabel(label, {exact: true}).fill(value)
  }
  await button('保存并启用').click()
  await expect(page.getByRole('status').filter({hasText: '供应商已保存并启用'})).toBeVisible()
  await button('关闭设置').click()
  await app.evaluate(({dialog}, directory) => {dialog.showOpenDialog = async () => ({canceled: false, filePaths: [directory]})}, workspace)
  await button('选择工作空间').click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await expect(page.locator('.projectSwitcher')).toHaveAttribute('title',workspace)
  await button('新建任务').click()

  const mode = page.getByLabel('权限模式')
  await mode.selectOption('只读')
  await send('只读测试')
  await expect(page.getByText('处理结束', {exact: true})).toBeVisible()
  assert.deepEqual(requestLog[0].tools.filter(name => names.includes(name)), ['excel_read', 'ppt_read'])
  assert.match(requestLog[1].last.content, /未授权/)
  await expect(review).toHaveCount(0)

  await mode.selectOption('询问我')
  await send('拒绝生成')
  await expect(approval).toContainText(output)
  await assert.rejects(readFile(path.join(workspace, deliveryPath)), {code: 'ENOENT'})
  await button('拒绝').click()
  await expect(button('发送')).toBeVisible()
  assert.match(requestLog.at(-1).last.content, /拒绝/)
  await expect(review).toHaveCount(0)

  await send('生成数据汇报')
  if (useExcel) {
    await expect(approval).toContainText('实验汇总.xlsx')
    await button('允许这一次').click()
    await expect(approval).toContainText('读取 Excel 工作簿', {timeout: 95_000})
    await button('允许这一次').click()
  }
  await expect(approval).toContainText(output, {timeout: 95_000})
  await button('允许这一次').click()
  await page.locator('.composerChanges > summary').click({timeout:30000})
  await expect(review.getByRole('button', {name: deliveryPath})).toBeVisible({timeout: 30_000})
  const deliveryLink = page.getByRole('link', {name: '交付演示', exact: true})
  await expect(deliveryLink).toHaveCount(0)
  await assert.rejects(readFile(path.join(workspace, deliveryPath)), {code: 'ENOENT'})
  if (useExcel) {
    await review.getByText(`查看 ${xlsxPath} 的变更摘要`).click()
    await expect(review.getByText(/B4.*SUM\(B2:B3\)/)).toBeVisible()
    await review.getByRole('button', {name: '保留', exact: true}).first().click()
    await expect(review.getByRole('button', {name: xlsxPath})).toHaveCount(0)
    const xlsx = await JSZip.loadAsync(await readFile(path.join(workspace, xlsxPath)))
    assert.match(await xlsx.file('xl/worksheets/sheet1.xml').async('string'), /<f>SUM\(B2:B3\)<\/f><v>5<\/v>/)
  }
  await review.getByText(`查看 ${deliveryPath} 的变更摘要`).click()
  await expect(review.getByText('新建 5 页可编辑幻灯片')).toBeVisible()
  const preview = page.getByRole('region', {name: 'PowerPoint 页面预览'})
  const pageNumber = page.getByLabel('PowerPoint 当前页')
  const tab = page.getByRole('tab', {name: output, exact: true})
  await review.getByRole('button', {name: deliveryPath, exact: true}).click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(pageNumber).toHaveText('1 / 5', {timeout: 45_000})
  await expect(preview.getByLabel('PowerPoint 第 1 页')).toHaveAttribute('data-ready', 'true')
  await assert.rejects(readFile(path.join(workspace, deliveryPath)), {code: 'ENOENT'})
  await button('下一页').click()
  await expect(pageNumber).toHaveText('2 / 5')
  await expect(preview.getByLabel('PowerPoint 第 2 页')).toHaveAttribute('data-ready', 'true')
  await button('放大').click()
  await expect(button('重置缩放')).toHaveText('110%')
  await button('上一页').click()
  await expect(pageNumber).toHaveText('1 / 5')
  await expect(page.getByRole('link', {name: '下载原文件'})).toHaveAttribute('download', output)
  await expect(button('转为 Word')).toHaveCount(0)
  await button('自动').click()
  if (process.env.EIAGENT_OFFICE_SCREENSHOT) await page.screenshot({path: process.env.EIAGENT_OFFICE_SCREENSHOT, scale: 'css'})
  const divider = await page.getByRole('separator').last().boundingBox()
  await page.mouse.move(divider.x + divider.width / 2, divider.y + 100)
  await page.mouse.down()
  await page.mouse.move(divider.x + 200, divider.y + 100, {steps: 6})
  await page.mouse.up()
  await expect.poll(() => preview.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await expect(preview.getByLabel('PowerPoint 第 1 页')).toHaveCSS('mix-blend-mode', 'normal')
  await expect(button('下一页')).toBeInViewport()
  await expect(page.getByRole('link', {name: '下载原文件'})).toBeInViewport()
  if (process.env.EIAGENT_PPT_WARM_SCREENSHOT) await page.screenshot({path: process.env.EIAGENT_PPT_WARM_SCREENSHOT, scale: 'css'})
  await review.getByRole('button', {name: '保留', exact: true}).click()
  await expect(review).toHaveCount(0)
  await expect(tab).toHaveCount(0)
  const saved = await readFile(path.join(workspace, deliveryPath))
  await deliveryLink.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.tree').getByRole('button', {name: output, exact: true})).toBeVisible()
  await page.locator('.tree').getByRole('button', {name: output, exact: true}).click()
  await expect(pageNumber).toHaveText('1 / 5', {timeout: 45_000})
  await expect(preview.getByLabel('PowerPoint 第 1 页')).toHaveAttribute('data-ready', 'true')
  assert.deepEqual(await readFile(path.join(workspace, deliveryPath)), saved)
  const deck = await JSZip.loadAsync(saved)
  assert.equal(deck.file(/^ppt\/slides\/slide\d+\.xml$/).length, 5)
  assert.match(await deck.file('ppt/slides/slide4.xml').async('string'), /<a:t>4\. 总分 5<\/a:t>/)
  await page.locator('.replyActivity').last().locator('summary').click()
  await expect(page.locator('.replyActivity').last().locator('.executionTools li').last()).toContainText(/PPT Master.*成功/)
  console.log('Office desktop approvals, read-only, draft review and execution records passed')
} finally {
  await app?.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
  await rm(profile, {recursive: true, force: true, maxRetries: 5})
  await rm(workspace, {recursive: true, force: true, maxRetries: 5})
}
