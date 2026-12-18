import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
import JSZip from 'jszip'

const data = await mkdtemp(join(tmpdir(), 'eiagent-word-approval-'))
const executable = process.env.EIAGENT_TEST_EXECUTABLE
const draftPath = join(data, '论文.docx')
const documentTool = (name, args) => ({id: name, type: 'function', function: {name, arguments: JSON.stringify(args)}})
const longToolRun = Array.from({length: 20}, (_, index) => ({
  ...documentTool('calculate', {a: index, b: 2, operator: '+'}), id: `calculate-${index}`,
}))
let app, page
let requests, change, retries = 0, holdWordReply = false
const server = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  response.setHeader('Access-Control-Allow-Private-Network', 'true')
  if (request.method === 'OPTIONS') return response.writeHead(204).end()
  if (request.method !== 'POST' || request.url !== '/v1/chat/completions') return response.writeHead(404).end()
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const {messages} = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const last = messages.at(-1)
  requests.push(last)
  let message = {content: '已结束本轮操作'}
  const prompt = messages.findLast(item => item.role === 'user')?.content
  if (prompt === '连续执行工具' || prompt === '停止连续执行') {
    const completed = messages.filter(item => item.role === 'tool').length
    if (completed < longToolRun.length) {
      message = {content: null, tool_calls: [longToolRun[completed]]}
    } else if (prompt === '停止连续执行') {
      return
    } else {
      message = {content: '已完成全部计算'}
    }
  } else if (prompt === '执行失败后重试') {
    if (last.role === 'user') {
      const successful = documentTool('calculate', {a: 1, b: 2, operator: '+'})
      const invalid = documentTool('calculate', {a: '不应写入执行记录的原始参数', b: 2, operator: '+'})
      message = {content: null, tool_calls: ++retries === 1 ? [successful, invalid] : [successful]}
    } else if (retries === 1) return response.writeHead(503).end()
    return response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({choices: [{message}]}))
  } else if (last.role === 'user') {
    const tool = last.content === '打开论文' ? documentTool('open_document', {path: '论文.docx'}) : documentTool('read_document', {})
    message = {content: null, tool_calls: [tool]}
  } else if (last.tool_call_id === 'read_document') {
    message = {content: null, tool_calls: [documentTool('write_document', {replacements: [{paragraph: 1, match: '原始摘要', text: change}]})]}
  } else if (last.tool_call_id === 'write_document' && holdWordReply) {
    return
  }
  response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({choices: [{message}]}))
})

async function launch() {
  requests = []
  app = await _electron.launch({
    ...(executable ? {executablePath: resolve(executable)} : {}),
    args: [...(executable ? [] : ['desktop/main.mjs']), '--user-data-dir=' + data],
    timeout: 20_000,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
}

const sendButton = () => page.getByRole('button', {name: '发送', exact: true})
const approve = () => page.getByRole('button', {name: '允许这一次'})
const approval = () => page.getByRole('region', {name: '工具调用确认'})
const suggestions = () => page.getByRole('region', {name: '待审文件改动'})
const activity = () => page.locator('.replyActivity').last()
async function openActivity() {
  if (!(await activity().evaluate(el => el.open))) await activity().locator(':scope > summary').click()
}
function savedTask() {
  return page.evaluate(async () => {
    const store = await new Promise((resolve, reject) => {
      const open = indexedDB.open('eiagent.conversations', 1)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const database = open.result
        const request = database.transaction('history').objectStore('history').get('current')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => resolve(request.result)
        database.close()
      }
    })
    return store.tasks[store.index]
  })
}
async function send(text) {
  await page.getByRole('textbox', {name: '消息', exact: true}).fill(text)
  await sendButton().click()
}

async function pauseAndRestart(label) {
  change = label
  await send('修改论文摘要')
  await expect(approval()).toContainText('读取当前或切换前的工作稿')
  await approve().click()
  await expect(approval()).toContainText(label)
  await expect(activity().locator('.executionTools li')).toHaveText([/读取当前或切换前的工作稿.*成功/, /生成待审阅的文档建议.*等待确认/])
  await expect(suggestions()).toHaveCount(0)
  await app.close()
  await launch()
  await expect(approval()).toContainText(label)
  await expect(activity().locator('.executionTools li')).toHaveText([/读取当前或切换前的工作稿.*成功/, /生成待审阅的文档建议.*等待确认/])
  assert.deepEqual(requests, [])
}

try {
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject))
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  const originalXml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>原始摘要</w:t></w:r></w:p></w:body></w:document>'
  zip.file('word/document.xml', originalXml)
  const original = await zip.generateAsync({type: 'nodebuffer'})
  await writeFile(draftPath, original)
  await launch()
  await page.getByRole('button', {name: '配置模型'}).click()
  for (const [label, value] of [
    ['供应商名称', 'Mock'], ['API 基础地址', `http://127.0.0.1:${server.address().port}/v1`],
    ['模型 ID', 'test'], ['API 密钥', 'test'],
  ]) await page.getByLabel(label, {exact: true}).fill(value)
  await page.getByRole('button', {name: '保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText: '供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button', {name: '关闭设置'}).click()
  await app.evaluate(({dialog}, directory) => {
    dialog.showOpenDialog = async () => ({canceled: false, filePaths: [directory]})
  }, data)
  await page.getByRole('button', {name: '选择工作空间'}).click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await page.getByRole('button', {name: '新建任务'}).click()
  await send('打开论文')
  await expect(approval()).toContainText('切换当前工作稿')
  await approve().click()
  await expect(sendButton()).toBeVisible()

  await pauseAndRestart('拒绝这次修改')
  await approval().getByRole('button', {name: '拒绝', exact: true}).click()
  await expect(sendButton()).toBeVisible()
  assert.deepEqual(requests.map(({role, tool_call_id}) => [role, tool_call_id]), [['tool', 'write_document']])
  assert.match(requests[0].content, /拒绝/)
  await expect(suggestions()).toHaveCount(0)
  await openActivity()
  await expect(activity().locator('.executionTools li').last()).toContainText('已拒绝')

  await pauseAndRestart('权限已变更')
  await page.getByLabel('权限模式').selectOption('只读')
  await expect(sendButton()).toBeVisible()
  await expect(suggestions()).toHaveCount(0)
  await openActivity()
  await expect(activity().locator('.executionTools li').last()).toContainText('权限或工作区已更改')
  await page.getByLabel('权限模式').selectOption('询问我')

  await pauseAndRestart('重启后生成的摘要')
  await approve().click()
  await expect(suggestions().getByRole('button', {name: '保留', exact: true})).toHaveCount(1)
  await expect(sendButton()).toBeVisible()
  assert.deepEqual(requests.map(({role, tool_call_id}) => [role, tool_call_id]), [['tool', 'write_document']])
  assert.match(requests[0].content, /已生成待审阅建议/)
  assert.deepEqual(await readFile(draftPath), original)
  await app.close()
  await launch()
  await expect(suggestions().getByRole('button', {name: '保留', exact: true})).toHaveCount(1)
  await expect(approval()).toHaveCount(0)
  assert.deepEqual(requests, [])
  await openActivity()
  await expect(activity().locator('.executionTools li')).toHaveText([/读取当前或切换前的工作稿.*成功/, /生成待审阅的文档建议.*成功/])
  await suggestions().getByRole('button', {name: '撤销', exact: true}).click()

  await pauseAndRestart('批准已保存但页面尚未生成建议')
  await page.evaluate(async taskId => {
    const {checkpoint} = await window.eiagentDesktop.wordApproval.read(taskId)
    // Leave the decision in SQLite while the renderer remains paused.
    await window.eiagentDesktop.wordApproval.decide(taskId, checkpoint.id, true)
  }, (await savedTask()).id)
  await app.close()
  await launch()
  await expect(sendButton()).toBeVisible()
  await expect(approval()).toHaveCount(0)
  await expect(suggestions().getByRole('button', {name: '保留', exact: true})).toHaveCount(1)
  assert.deepEqual(requests.map(({role, tool_call_id}) => [role, tool_call_id]), [['tool', 'write_document']])
  await suggestions().getByRole('button', {name: '撤销', exact: true}).click()

  await pauseAndRestart('已保存待审稿但模型仍在回复')
  holdWordReply = true
  await approve().click()
  await expect.poll(async () => {
    const saved = await savedTask()
    const message = saved.messages.at(-1)
    return [Boolean(saved.document.proposal), message.wordApprovalDone === message.wordApprovalId,
      message.executions.at(-1).tools.at(-1).status, message.working]
  }).toEqual([true, true, 'succeeded', true])
  // The draft is durable, but readyForReview hides actions while the reply is running.
  await expect(suggestions()).toHaveCount(0)
  await app.close()
  holdWordReply = false
  await launch()
  await expect(approval()).toHaveCount(0)
  await expect(activity()).toContainText('应用关闭，回复已中断')
  await expect(activity().locator('.executionTools li').last()).toContainText('成功')
  await expect(suggestions().getByRole('button', {name: '保留', exact: true})).toHaveCount(1)
  assert.deepEqual(requests, [])
  await suggestions().getByRole('button', {name: '撤销', exact: true}).click()

  change = '关机期间原稿已变更'
  await send('修改论文摘要')
  await expect(approval()).toContainText('读取当前或切换前的工作稿')
  await approve().click()
  await expect(approval()).toContainText(change)
  await app.close()
  zip.file('word/document.xml', originalXml.replace('原始摘要', '磁盘新版'))
  const changed = await zip.generateAsync({type: 'nodebuffer'})
  await writeFile(draftPath, changed)
  await launch()
  await expect(approval()).toContainText(change)
  await approve().click()
  await expect(sendButton()).toBeVisible()
  await expect(suggestions()).toHaveCount(0)
  assert.match(requests[0].content, /已修改|已更改/)
  assert.deepEqual(await readFile(draftPath), changed)
  await openActivity()
  await expect(activity().locator('.executionTools li').last()).toContainText('工作稿或磁盘原稿已更改')

  await send('执行失败后重试')
  await expect(approval()).toBeVisible()
  await approve().click()
  await expect(activity().locator('.executionTools li')).toHaveCount(2)
  await expect(activity().locator('.executionTools li').last()).toContainText('等待确认')
  await approve().click()
  await expect(sendButton()).toBeVisible()
  await expect(activity().locator('.executionTools li')).toHaveText([/四则运算.*成功/, /四则运算.*失败.*需要数字参数/])
  await expect(activity()).not.toContainText('不应写入执行记录的原始参数')
  await page.getByRole('button', {name: '重试', exact: true}).last().click()
  await expect(approval()).toBeVisible()
  await approve().click()
  await expect(sendButton()).toBeVisible()
  await app.close()
  await launch()
  await openActivity()
  await activity().getByText(/第 1 次.*失败/, {exact: true}).click()
  await expect(activity()).toContainText('供应商返回 HTTP 503')
  await expect(activity().locator('.executionTools li')).toHaveText([/四则运算.*成功/, /四则运算.*失败.*需要数字参数/, /四则运算.*成功/])
  const {executions} = (await savedTask()).messages.at(-1)
  assert.deepEqual(executions.map(attempt => attempt.tools.map(tool => tool.status)), [['succeeded', 'failed'], ['succeeded']])
  assert.ok(executions.every(attempt => attempt.tools.every(tool => tool.finishedAt >= tool.startedAt)))
  assert.doesNotMatch(JSON.stringify(executions), /不应写入执行记录的原始参数/)

  const screenshotDir = process.env.EIAGENT_TEST_ACTIVITY_SCREENSHOTS
  if (screenshotDir) await activity().screenshot({path: join(screenshotDir, 'light.png')})
  const window = await app.browserWindow(page)
  await window.evaluate(browserWindow => browserWindow.setSize(860, 760))
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'warm')
  await expect.poll(() => activity().evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  if (screenshotDir) await activity().screenshot({path: join(screenshotDir, 'warm-narrow.png')})

  await send('停止这次操作')
  await expect(approval()).toBeVisible()
  await page.getByRole('button', {name: '停止生成'}).click()
  await expect(sendButton()).toBeVisible()
  await expect(activity().locator('.executionTools li')).toHaveText([/读取当前或切换前的工作稿.*已中断/])

  await page.getByLabel('权限模式').selectOption('全部同意')
  requests.length = 0
  await send('连续执行工具')
  await expect(sendButton()).toBeVisible()
  await expect(page.locator('.reply').last()).toContainText('已完成全部计算')
  assert.deepEqual(requests.slice(1).map(({role, tool_call_id, content}) => [role, tool_call_id, content]),
    longToolRun.map(({id}, index) => ['tool', id, String(index + 2)]))
  await openActivity()
  await expect(activity().locator('.executionTools li')).toHaveText(longToolRun.map(() => /四则运算.*成功/))

  requests.length = 0
  await send('停止连续执行')
  await expect.poll(() => requests.length).toBe(longToolRun.length + 1)
  await page.getByRole('button', {name: '停止生成'}).click()
  await expect(sendButton()).toBeVisible()
  await expect(activity()).toContainText('已停止生成')
  assert.equal(requests.length, longToolRun.length + 1)
  console.log('Word approval, task progress, retries, long tool runs and interruption passed.')
} finally {
  await app?.close().catch(() => {})
  await new Promise(resolve => server.close(resolve))
  await rm(data, {recursive: true, force: true, maxRetries: 5, retryDelay: 100})
}
