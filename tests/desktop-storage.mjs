import assert from 'node:assert/strict'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const userData = await mkdtemp(join(tmpdir(), 'eiagent-storage-'))
const launch = () => _electron.launch({
  args: ['desktop/main.mjs', '--user-data-dir=' + userData],
  timeout: 20000,
})
const button = (page, name) => page.getByRole('button', {name, exact:true})
const field = (page, name) => page.getByLabel(name, {exact:true})
const api = 'https://provider.example/v1'
const key = 'desktop-test-secret'
let app

async function mockReply(page, text, history) {
  await page.route(api + '/chat/completions', async route => {
    assert.equal(route.request().headers().authorization, 'Bearer ' + key)
    if(history) assert.deepEqual(route.request().postDataJSON().messages.filter(message=>message.role!=='system').map(message => message.content), history)
    await route.fulfill({json:{choices:[{message:{content:text}}]}})
  })
}

try {
  app = await launch()
  let page = await app.firstWindow()
  await button(page, '配置模型').waitFor()
  await expect(page.getByRole('heading', {name:'新任务', exact:true})).toBeVisible()
  await expect(page.locator('.messages .user, .messages .reply, aside .tree button')).toHaveCount(0)
  await expect(button(page, '选择工作空间')).toBeVisible()
  await field(page, '消息').fill('保留这段草稿')
  await button(page, '发送').click()
  await expect(page.getByRole('dialog', {name:'设置', exact:true})).toBeVisible()
  await button(page, '关闭设置').click()
  await expect(field(page, '消息')).toHaveValue('保留这段草稿')
  await expect(page.locator('.messages .user, .messages .reply')).toHaveCount(0)
  await field(page, '消息').fill('')
  await page.evaluate(async () => {
    const encryptedKey = await window.eiagentDesktop.protectProviderKey('legacy-test-key')
    localStorage.setItem('eiagent.providers.v1', JSON.stringify({
      active:'legacy', profiles:[{id:'legacy', name:'旧供应商', model:'legacy-model', base:'https://legacy.example/v1', encryptedKey}],
    }))
  })
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await expect(field(page, '聊天模型')).toHaveValue('legacy-model')
  await button(page, '设置').click()
  await expect(field(page, 'API 密钥')).toHaveValue('legacy-test-key')
  await button(page, '停用当前供应商').click()
  await button(page, '配置模型').waitFor()
  await field(page, '消息').fill('示例任务草稿')
  assert.equal(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].isVisible()), true)
  await button(page, '设置').click()
  for(const [label, value] of [
    ['供应商名称', '本机持久化测试'], ['API 基础地址', api],
    ['模型 ID', 'saved-model'], ['API 密钥', key], ['配置备注', '保存备注'],
  ]) await field(page, label).fill(value)
  await button(page, '保存并启用').click()
  await page.route(api + '/chat/completions', async route => {
    const body = route.request().postDataJSON()
    assert.equal(route.request().headers().authorization, 'Bearer ' + key)
    assert.equal(body.model, 'saved-model')
    assert.equal(body.messages.length, 1)
    assert.equal(body.tools, undefined)
    await route.fulfill({status:401})
  })
  await button(page, '测试对话').click()
  await expect(page.getByRole('alert')).toContainText('401')
  await page.route(api + '/chat/completions', route => route.fulfill({json:{choices:[{message:{content:'OK'}}]}}))
  await button(page, '测试对话').click()
  await expect(page.getByText('测试成功，模型已返回回复。',{exact:true})).toBeVisible()
  await page.unroute(api + '/chat/completions')
  await expect(page.getByRole('status').filter({hasText:'供应商已保存并启用'})).toBeVisible()
  const savedProviders = page.getByRole('navigation', {name:'已保存的供应商'})
  await expect(savedProviders.getByRole('button', {name:/本机持久化测试/})).toBeVisible()
  await expect(savedProviders.getByRole('button', {name:/旧供应商/})).toBeVisible()
  const backupPath = join(userData, 'eiagent-providers.json')
  await app.evaluate(({BrowserWindow}, path) => {
    BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_, item) => {
      item.setSavePath(path)
    })
  }, backupPath)
  await button(page, '导出配置').click()
  const readBackup = async () => JSON.parse(await readFile(backupPath, 'utf8'))
  await expect.poll(async () => (await readBackup().catch(()=>null))?.version).toBe(1)
  const backup = await readBackup()
  assert.equal(backup.profiles.length, 2)
  assert.ok(!JSON.stringify(backup).includes(key))
  assert.ok(!JSON.stringify(backup).includes('encryptedKey'))
  const imported = {...backup.profiles.find(profile => profile.name==='本机持久化测试'), name:'导入的供应商', encryptedKey:'discard'}
  const importFile = contents => page.locator('input[accept*="application/json"]').setInputFiles({
    name:'providers.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(contents)),
  })
  await importFile({version:1,profiles:[{...imported,base:'file:///bad'}]})
  await expect(page.getByRole('alert')).toBeVisible()
  await importFile({...backup,profiles:[...backup.profiles,imported]})
  await expect(page.getByText('已导入 1 项，跳过 2 项重复配置。',{exact:true})).toBeVisible()
  await savedProviders.getByRole('button',{name:/导入的供应商/}).click()
  await expect(field(page, 'API 密钥')).toHaveValue('')
  await button(page, '关闭设置').click()
  await page.getByRole('dialog', {name:'设置',exact:true}).waitFor({state:'hidden',timeout:5000})
  await button(page, '设置').click()
  await expect(savedProviders.getByRole('button', {name:/本机持久化测试/})).toHaveAttribute('aria-pressed','true')
  await expect(field(page, 'API 密钥')).toHaveValue(key)
  await page.getByRole('button', {name:/添加供应商/}).click()
  for (const [label, value] of [
    ['供应商名称', '第二个供应商'], ['API 基础地址', 'https://second.example/v1'],
    ['模型 ID', 'second-model'], ['API 密钥', 'second-test-key'],
  ]) await field(page, label).fill(value)
  await button(page, '保存并启用').click()
  await expect(savedProviders.getByRole('button', {name:/第二个供应商/})).toHaveAttribute('aria-pressed','true')
  await button(page, '关闭设置').click()
  await button(page, '设置').click()
  await expect(field(page, 'API 密钥')).toHaveValue('second-test-key')
  await savedProviders.getByRole('button', {name:/本机持久化测试/}).click()
  await expect(field(page, 'API 密钥')).toHaveValue(key)
  await button(page, '保存并启用').click()
  await page.getByRole('dialog', {name:'设置',exact:true}).waitFor({state:'hidden',timeout:5000})
  const savedProvider = await page.evaluate(async () => {
    const request = indexedDB.open('eiagent.conversations', 1)
    const db = await new Promise(resolve => {request.onsuccess = () => resolve(request.result)})
    try {
      const read = db.transaction('history').objectStore('history').get('providers')
      return await new Promise(resolve => {read.onsuccess = () => resolve(read.result)})
    } finally {db.close()}
  })
  const activeProvider = savedProvider.profiles.find(profile => profile.id === savedProvider.active)
  assert.equal(activeProvider.name, '本机持久化测试')
  assert.ok(activeProvider.encryptedKey)
  assert.ok(savedProvider.profiles.some(profile => profile.name === '旧供应商'))
  assert.ok(savedProvider.profiles.some(profile => profile.name === '第二个供应商'))
  assert.ok(!JSON.stringify(savedProvider).includes(key))
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await expect(field(page, '聊天模型')).toHaveValue('saved-model', {timeout:5000})
  await button(page, '设置').click()
  await expect(page.getByRole('button', {name:/第二个供应商/})).toBeVisible()
  await button(page, '关闭设置').click()
  await field(page, '思考等级').selectOption('high')
  await mockReply(page, '第一条已保存回复')
  await button(page, '新建任务').click()
  await field(page, '消息').fill('第一条已保存提问')
  await button(page, '发送').click()
  await page.getByText('第一条已保存回复', {exact:true}).waitFor()
  const reply = page.locator('.reply').filter({hasText:'第一条已保存回复'})
  await reply.getByRole('button', {name:'复制回复'}).click()
  await expect(reply.getByText('已复制', {exact:true})).toBeVisible()
  assert.equal(await app.evaluate(({clipboard}) => clipboard.readText()), '第一条已保存回复')
  await page.locator('input[accept*="application/pdf"]').setInputFiles('tests/fixtures/methods.pdf')
  await page.getByRole('button', {name:/methods\.pdf PDF 文档/}).waitFor()
  await field(page, '消息').fill('尚未发送的草稿')
  await expect(field(page, '权限模式')).toHaveCount(0)
  const fileWidth = () => page.locator('[data-panel-id="文件"]').evaluate(panel => panel.getBoundingClientRect().width)
  const separator = page.getByRole('separator').first()
  await separator.focus()
  await separator.press('ArrowRight')
  const savedWidth = await fileWidth()
  await button(page, '关闭预览栏').click()
  assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).includes(key))
  await expect.poll(() => page.evaluate(async () => {
    const open = indexedDB.open('eiagent.conversations', 1)
    const db = await new Promise(resolve => {open.onsuccess = () => resolve(open.result)})
    try {
      const read = db.transaction('history').objectStore('history').get('current')
      const state = await new Promise(resolve => {read.onsuccess = () => resolve(read.result)})
      const draft=db.transaction('history').objectStore('history').get('active-draft')
      const active=await new Promise(resolve=>{draft.onsuccess=()=>resolve(draft.result)})
      const task=state.tasks[state.index]
      return active?.id===task.id?active.text:task.draft
    } finally {db.close()}
  })).toBe('尚未发送的草稿')
  await page.evaluate(async () => {
    const open = indexedDB.open('eiagent.conversations', 1)
    const db = await new Promise(resolve => {open.onsuccess = () => resolve(open.result)})
    try {
      const transaction = db.transaction('history', 'readwrite')
      const history = transaction.objectStore('history')
      const read = history.get('current')
      read.onsuccess = () => {
        const state = read.result
        delete state.version
        state.tasks[0].name = '多中心睡眠干预研究'
        state.tasks[0].messages = [
          {user:true, text:'请整理三个研究中心的睡眠干预结果，并生成一份可以预览的分析报告。'},
          {user:false, text:'已整理三个研究中心的示例数据。报告对比了基线、第 4 周和第 8 周的睡眠效率变化，并附上研究设计与测量方法。', attachments:[0,1]},
        ]
        const task = state.tasks[state.index]
        for (const message of task.messages) {
          if (message.attachments) message.attachments = message.attachments.map(id => id + 2)
        }
        task.messages.splice(1, 0, {user:false, text:'这里是工作台的示例回复。你可以打开下面的报告，在右侧查看页面并继续提问。', attachments:[0,1]})
        history.put(state, 'current')
      }
      await new Promise((resolve, reject) => {
        transaction.oncomplete = resolve
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {db.close()}
  })
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await page.getByRole('heading', {name:'第一条已保存提问'}).waitFor()
  await expect(button(page, '多中心睡眠干预研究')).toHaveCount(0)
  await expect(page.getByText(/这里是工作台的示例回复/)).toHaveCount(0)
  await expect(button(page, '关闭预览栏')).toHaveCount(0)
  await button(page, '布局').click()
  await field(page, '显示预览栏').check()
  await expect.poll(fileWidth).toBeCloseTo(savedWidth)
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open
    const {set} = Object.getOwnPropertyDescriptor(IDBRequest.prototype, 'onsuccess')
    IDBFactory.prototype.open = function (name, version) {
      const request = open.call(this, name, version)
      if (name === 'eiagent.conversations') {
        Object.defineProperty(request, 'onsuccess', {
          set(callback) {
            set.call(request, event => {
              window.resumeConversationRestore = () => callback.call(request, event)
            })
          },
        })
      }
      return request
    }
  })
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.reload())
  await page.waitForFunction(() => typeof window.resumeConversationRestore === 'function', null, {timeout:5000})
  const startup = page.getByText('正在启动研究工作台…', {exact:true})
  await startup.waitFor({state:'visible', timeout:5000})
  await page.evaluate(() => window.resumeConversationRestore())
  await page.getByRole('heading', {name:'第一条已保存提问'}).waitFor()
  await startup.waitFor({state:'detached', timeout:5000})
  await page.getByText('第一条已保存回复', {exact:true}).waitFor()
  assert.equal(await field(page, '消息').inputValue(), '尚未发送的草稿')
  await expect(field(page, '权限模式')).toHaveCount(0)
  assert.equal(await field(page, '聊天模型').inputValue(), 'saved-model')
  assert.equal(await field(page, '思考等级').inputValue(), 'high')
  await page.getByRole('button', {name:/methods\.pdf PDF 文档/}).click()
  await page.locator('.pdfPage canvas[data-ready="true"]').first().waitFor()
  await button(page, '设置').click()
  assert.equal(await field(page, '配置备注').inputValue(), '保存备注')
  await page.waitForFunction(expected => document.querySelector('input[type=password]').value === expected, key)
  await button(page, '关闭设置').click()
  await mockReply(page, '重启后继续回复', ['第一条已保存提问', '第一条已保存回复', '已添加附件', '尚未发送的草稿'])
  await button(page, '发送').click()
  await page.getByText('重启后继续回复', {exact:true}).waitFor()

  await button(page, '新任务').click()
  assert.equal(await field(page, '消息').inputValue(), '示例任务草稿')
  await expect(page.locator('.messages .user, .messages .reply')).toHaveCount(0)
  await button(page, '第一条已保存提问').click()
  let markPending
  const pendingRequest = new Promise(resolve => {markPending = resolve})
  await page.route(api + '/chat/completions', () => {markPending()})
  await field(page, '消息').fill('关闭应用时的提问')
  await button(page, '发送').click()
  await pendingRequest
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await page.getByText('应用关闭，回复已中断', {exact:true}).waitFor()
  await page.getByText('关闭应用时的提问', {exact:true}).waitFor()
  await button(page, '发送').waitFor()
  await expect(button(page, '重试')).toBeVisible()

  const taskRow = name => page.locator('.tasklist > div').filter({has: button(page, name)})
  await taskRow('新任务').hover()
  await taskRow('新任务').getByRole('button', {name:'重命名任务'}).click()
  await field(page, '任务名称').fill('保留的研究')
  await button(page, '保存名称').click()
  await taskRow('第一条已保存提问').hover()
  await taskRow('第一条已保存提问').getByRole('button', {name:'删除任务'}).click()
  await button(page, '确认删除').click()
  await expect(page.getByRole('heading', {name:'保留的研究'})).toBeVisible()
  await expect(button(page, 'methods.pdf')).toHaveCount(0)
  await page.waitForFunction(async () => {
    const request = indexedDB.open('eiagent.conversations', 1)
    const db = await new Promise(resolve => {request.onsuccess = () => resolve(request.result)})
    try {
      const count = db.transaction('pdfs').objectStore('pdfs').count()
      return await new Promise(resolve => {count.onsuccess = () => resolve(count.result === 0)})
    } finally {db.close()}
  })
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await expect(page.getByRole('heading', {name:'保留的研究'})).toBeVisible()
  await expect(button(page, '第一条已保存提问')).toHaveCount(0)
  await page.addInitScript(() => {
    let first = true
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...args) {
      const request = open.apply(this, args)
      if (first) {
        first = false
        request.addEventListener('success', () => request.result.close())
        Object.defineProperty(request, 'onsuccess', {set() {}})
      }
      return request
    }
  })
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].webContents.reload())
  await expect(button(page, '重试')).toBeVisible({timeout:12000})
  await expect(page.getByRole('alert')).toContainText('关闭其他 Quillpath 窗口')
  await button(page, '重试').click()
  await expect(page.getByRole('heading', {name:'保留的研究'})).toBeVisible()
  console.log('Desktop restart, saved layout, clipboard, interrupted reply and task deletion passed')
} finally {
  if(app) await app.close().catch(() => {})
  await rm(userData, {recursive:true, force:true, maxRetries:5, retryDelay:100})
}
