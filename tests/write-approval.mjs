import assert from 'node:assert/strict'
import {chromium} from 'playwright'

const browser = await chromium.launch({channel: 'msedge'})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(5000)
  await page.addInitScript(() => {
    localStorage.setItem('eiagent.providers.v1', JSON.stringify({
      active: 'mock', profiles: [{id: 'mock', name: 'Mock', model: 'test', base: 'https://example.test/v1'}],
    }))
    sessionStorage.setItem('eiagent.providers.v1.key.mock', 'test')
    const file = navigator.storage.getDirectory().then(root => root.getFileHandle('output.txt', {create: true}))
    window.readOutput = async () => (await (await file).getFile()).text()
    window.showSaveFilePicker = async () => ({
      name: 'output.txt',
      async createWritable() {
        const stream = await (await file).createWritable()
        return {
          async write(text) {
            await stream.write(text)
            if (window.pauseWrite) await new Promise(resolve => { window.resumeWrite = resolve })
          },
          close: () => stream.close(),
          abort: () => stream.abort(),
        }
      },
    })
  })

  const results = []
  await page.route('https://example.test/v1/chat/completions', async route => {
    const request = route.request().postDataJSON()
    const tail = request.messages.at(-1)
    const canWrite = request.tools.some(tool => tool.function.name === 'write_text')
    if (tail.role === 'tool') results.push({content: tail.content, canWrite})
    const message = tail.role === 'tool' ? {content: '处理完毕'} : {
      role: 'assistant', content: null, tool_calls: [{
        id: 'write', type: 'function', function: {name: 'write_text', arguments: JSON.stringify({text: tail.content})},
      }],
    }
    await route.fulfill({json: {choices: [{message}]}})
  })

  await page.goto('http://127.0.0.1:5173/')
  const permission = page.getByLabel('权限模式')
  const fileMenu = page.getByRole('button', {name: '文件', exact: true})
  const send = page.getByRole('button', {name: '发送', exact: true})
  async function sendWrite(text) {
    await page.getByLabel('消息', {exact: true}).fill(text)
    await send.click()
  }

  await permission.selectOption('全部同意')
  await fileMenu.click()
  await page.getByRole('button', {name: '指定 AI 写入文件'}).click()
  await fileMenu.click()
  await page.getByRole('button', {name: '取消写入授权 · output.txt'}).waitFor()
  await page.keyboard.press('Escape')

  await sendWrite('保留这段内容')
  await send.waitFor()
  assert.deepEqual(results[0], {content: '已保存 output.txt', canWrite: true})
  assert.equal(await page.evaluate(() => window.readOutput()), '保留这段内容')

  await page.evaluate(() => { window.pauseWrite = true })
  await sendWrite('撤权后不应覆盖')
  await page.waitForFunction(() => typeof window.resumeWrite === 'function', null, {timeout: 5000})
  await permission.selectOption('只读')
  await page.evaluate(() => window.resumeWrite())
  await send.waitFor()
  assert.equal(await page.evaluate(() => window.readOutput()), '保留这段内容')
  assert.deepEqual(results[1], {content: '工具权限已撤回', canWrite: false})
  console.log('Write commit and in-flight revocation passed')
} finally {
  await browser.close()
}
