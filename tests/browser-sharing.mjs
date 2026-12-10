import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp, rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const profile = await mkdtemp(join(tmpdir(), 'eiagent-browser-'))
const executable = process.env.EIAGENT_TEST_EXECUTABLE
const launch = () => _electron.launch({
  ...(executable ? {executablePath: resolve(executable)} : {}),
  args: [...(executable ? [] : ['desktop/main.mjs']), '--user-data-dir='+profile],
  timeout: 20_000,
})
const requests = []
const nativeSearches = []
const call = (name, args = {}) => ({id: name, type: 'function', function: {name, arguments: JSON.stringify(args)}})
let fieldRef
let buttonRef
const fixture = origin => `<!doctype html><meta charset="utf-8"><title>表单测试</title>
  <h1>共享网页测试</h1><label>名称<input id="name"></label>
  <label>密码<input id="password" type="password" value="test-secret"></label>
  <button onclick="document.querySelector('output').textContent=document.querySelector('#name').value">确认名称</button>
  <a href="${origin}">另一网站</a><output></output><p style="margin-top:110vh">页面末尾</p>`
const server = createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
  response.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  if (request.method === 'OPTIONS') return response.writeHead(204).end()
  if (request.method === 'GET') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    return response.end(fixture(`http://localhost:${server.address().port}/another-origin`))
  }
  try {
    const chunks = []
    for await (const chunk of request) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (request.url === '/v1/responses') {
      nativeSearches.push(body)
      if (body.input === '不支持搜索') return response.writeHead(404).end()
      response.setHeader('Content-Type', 'application/json')
      return response.end(JSON.stringify({output:[
        {type:'web_search_call', status:'completed'},
        {type:'message', content:[{type:'output_text', text:'供应商搜索结果', annotations:[
          {type:'url_citation', title:'来源', url:'https://example.com/source'},
        ]}]},
      ]}))
    }
    const {messages, tools} = body
    const latest = messages.at(-1)
    requests.push({latest, tools:tools.map(tool => tool.function.name)})
    let next
    if (['搜索公开资料','搜索后跳转','搜索时关闭预览','搜索加载失败','不支持搜索'].includes(latest.content)) {
      const name = tools.find(tool => ['browser_search','provider_search'].includes(tool.function.name)).function.name
      next = call(name, {query:latest.content === '搜索公开资料' ? '公开资料 & 中文' : latest.content})
    }
    if (latest.tool_call_id === 'browser_search' && /已打开/.test(latest.content)) next = call(
      tools.some(tool => tool.function.name === 'browser_read')?'browser_read':'browser_share')
    if (latest.content === '申请共享') next = call('browser_share')
    if (latest.content === '浏览网页' || latest.tool_call_id === 'browser_share' && /已共享/.test(latest.content)) next = call('browser_read')
    if (latest.tool_call_id === 'browser_read' && latest.content.startsWith('{')) {
      const {elements} = JSON.parse(latest.content)
      fieldRef = elements.find(item => item.label === '名称').ref
      buttonRef = elements.find(item => item.label === '确认名称').ref
      assert.ok(elements.every(item => item.label !== '密码'))
      assert.ok(!latest.content.includes('test-secret'))
    }
    if (latest.content === '输入名称') next = call('browser_action', {action:'type', ref:fieldRef, text:'同一个网页'})
    if (latest.content === '点击确认') next = call('browser_action', {action:'click', ref:buttonRef})
    if (latest.content === '向下滚动') next = call('browser_action', {action:'scroll', pixels:500})
    const message = next ? {content:null, tool_calls:[next]} : {content:'处理完成'}
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify({choices:[{message}]}))
  } catch (error) {
    console.error(error)
    response.writeHead(500).end()
  }
})

let app
try {
  await once(server.listen(0, '127.0.0.1'), 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  app = await launch()
  const page = await app.firstWindow()
  const button = name => page.getByRole('button', {name, exact:true})
  const mode = page.getByLabel('权限模式')
  const open = async url => {
    await page.getByLabel('网页地址').fill(url)
    await page.getByLabel('网页地址').press('Enter')
    await expect(button('共享给 AI')).toBeEnabled()
  }
  const selectTab = async url => {
    await button('全部预览标签').click()
    await page.getByRole('dialog',{name:'全部预览标签'}).getByRole('button',{name:url,exact:true}).click()
  }
  const send = async text => {
    await page.getByRole('textbox', {name:'消息', exact:true}).fill(text)
    await button('发送').click()
  }
  const prepared = () => expect(button('发送')).toBeVisible()
  const guest = () => page.locator('.webReader:not([hidden]) webview')
  const preferences = async () => {
    await button('设置').click()
    await button('通用').click()
  }
  await button('配置模型').click()
  for (const [label, value] of Object.entries({'供应商名称':'Browser test','API 基础地址':origin+'/v1','模型 ID':'browser-test','API 密钥':'test'})) {
    await page.getByLabel(label, {exact:true}).fill(value)
  }
  await button('保存并启用').click()
  await button('关闭设置').click()
  await app.evaluate(async ({app,session}, {html,origin}) => {
    await session.fromPartition('persist:research-web').cookies.set({url:'https://www.bing.com/',name:'private_session',value:'only-manual-tab'})
    app.on('session-created', isolated => {
      if (isolated.isPersistent()) return
      isolated.protocol.handle('https', async request => {
        const query = new URL(request.url).searchParams.get('q')
        if (query === '搜索后跳转') return Response.redirect(origin+'/redirected')
        if (query === '搜索时关闭预览') {
          await new Promise(resolve => setTimeout(resolve, 12_000))
        }
        if (query === '搜索加载失败') return Response.error()
        return new Response(html, {headers:{'Content-Type':'text/html; charset=utf-8'}})
      })
    })
  }, {html:fixture(origin+'/form'),origin})
  await preferences()
  await expect(page.getByLabel('联网方式')).toHaveValue('browser')
  await button('关闭设置').click()
  await mode.selectOption('询问我')
  await send('搜索公开资料')
  const approval = page.getByRole('region', {name:'工具调用确认'})
  await prepared()
  await expect(approval).toHaveCount(0)
  await expect(page.locator('.webReader:not([hidden]) .webLocation')).toContainText('/search?q=')
  const searchGuest = await guest().evaluate(view => view.getWebContentsId())
  assert.deepEqual(await app.evaluate(async ({webContents}, id) => {
    const isolated=webContents.fromId(id).session
    return [isolated.isPersistent(),(await isolated.cookies.get({name:'private_session'})).length]
  }, searchGuest), [false,0])
  assert.equal(new URL(await guest().evaluate(view => view.getURL())).searchParams.get('q'), '公开资料 & 中文')
  const viewport = page.locator('.webReader:not([hidden]) .webViewport')
  await expect(viewport).toHaveAttribute('data-shared','true')
  const zoom = page.locator('.webReader:not([hidden])').getByLabel('网页缩放')
  const zoomFactor = () => guest().evaluate(view => view.getZoomFactor())
  await expect(zoom).toHaveValue('auto')
  const divider=await page.getByRole('separator').last().boundingBox()
  await page.mouse.move(divider.x+divider.width/2,divider.y+100)
  await page.mouse.down()
  await page.mouse.move(divider.x-220,divider.y+100,{steps:10})
  await page.mouse.up()
  await expect.poll(zoomFactor).toBeLessThan(1)
  await expect.poll(zoomFactor).toBeGreaterThan(0.55)
  const wideFit = await zoomFactor()
  await zoom.selectOption('125')
  await expect.poll(zoomFactor).toBeCloseTo(1.25, 2)
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(970, 690))
  await expect.poll(zoomFactor).toBeCloseTo(1.25, 2)
  await zoom.selectOption('auto')
  await expect.poll(zoomFactor).toBeLessThan(wideFit)
  await expect.poll(async () => guest().evaluate(async view => {
    const visibleWidth=await view.executeJavaScript('innerWidth')
    return Math.abs(visibleWidth*view.getZoomFactor()-view.clientWidth)
  })).toBeLessThan(2)
  if (process.env.EIAGENT_BROWSER_ZOOM_SCREENSHOT) {
    const bounds = await page.locator('.webReader:not([hidden])').boundingBox()
    await app.evaluate(async ({BrowserWindow}, {bounds,path}) => {
      const {writeFile}=process.getBuiltinModule('node:fs/promises')
      const clip=Object.fromEntries(Object.entries(bounds).map(([key,value])=>[key,Math.floor(value)]))
      const shot=await BrowserWindow.getAllWindows()[0].webContents.capturePage(clip)
      await writeFile(path,shot.toPNG())
    }, {bounds,path:process.env.EIAGENT_BROWSER_ZOOM_SCREENSHOT})
  }
  await button('停止共享').click()
  await expect(viewport).toHaveAttribute('data-shared','false')
  await send('浏览网页')
  await prepared()
  assert.match(requests.at(-1).latest.content, /未授权/)
  await send('搜索后跳转')
  await expect(approval).toContainText('发送给当前模型供应商')
  await expect(viewport).toHaveAttribute('data-shared','false')
  await button('拒绝').click()
  await prepared()
  assert.equal(nativeSearches.length, 0)
  assert.ok(requests.some(entry => entry.latest.tool_call_id === 'browser_read' && entry.latest.content.includes('共享网页测试')))
  await send('搜索时关闭预览')
  await expect(page.getByRole('tab', {selected:true})).toHaveAttribute('title', /bing\.com\/search\?q=/)
  await expect(button('共享给 AI')).toBeDisabled()
  await button('关闭预览栏').click()
  await prepared()
  assert.match(requests.at(-1).latest.content, /已离开搜索页/)
  await button('布局').click()
  await page.getByLabel('显示预览栏').check()
  await button('布局').click()
  await send('搜索加载失败')
  await expect(page.locator('.webReader:not([hidden])').getByRole('alert')).toContainText('网页加载失败')
  await prepared()
  assert.match(requests.at(-1).latest.content, /未能加载搜索页/)
  await preferences()
  await page.getByLabel('联网方式').selectOption('provider')
  await button('关闭设置').click()
  await send('搜索公开资料')
  await prepared()
  assert.equal(nativeSearches.length, 1)
  assert.equal(nativeSearches[0].model, 'browser-test')
  assert.equal(nativeSearches[0].input, '公开资料 & 中文')
  assert.deepEqual(nativeSearches[0].tools, [{type:'web_search'}])
  assert.equal(nativeSearches[0].tool_choice, 'required')
  assert.ok(requests.at(-1).latest.content.includes('https://example.com/source'))
  assert.ok(!requests.at(-1).tools.includes('browser_search'))
  await send('不支持搜索')
  await prepared()
  assert.match(requests.at(-1).latest.content, /不支持此原生搜索接口/)
  assert.equal(nativeSearches.length, 2)
  await page.reload()
  await preferences()
  await expect(page.getByLabel('联网方式')).toHaveValue('provider')
  await page.getByLabel('联网方式').selectOption('browser')
  await button('关闭设置').click()
  await mode.selectOption('询问我')
  await open(origin+'/form')
  await expect(zoom).toHaveValue('auto')
  await send('申请共享')
  await expect(approval).toContainText('发送给当前模型供应商')
  assert.deepEqual(requests.at(-1).tools.filter(name => name.startsWith('browser_')).sort(), ['browser_search','browser_share'])
  await button('拒绝').click()
  await prepared()
  await expect(button('共享给 AI')).toBeEnabled()
  await send('申请共享')
  await button('共享网页').click()
  await prepared()
  await expect(button('停止共享')).toBeEnabled()
  assert.ok(fieldRef && buttonRef)
  await send('输入名称')
  await expect(approval).toContainText('填写')
  await expect(approval).toContainText('名称')
  await button('允许这一次').click()
  await prepared()
  await send('点击确认')
  await expect(approval).toContainText('点击')
  await expect(approval).toContainText('确认名称')
  await button('拒绝').click()
  await prepared()
  assert.equal(await guest().evaluate(view => view.executeJavaScript("document.querySelector('output').textContent")), '')
  await mode.selectOption('全部同意')
  await send('点击确认')
  await expect(approval).toContainText('确认名称')
  await button('允许这一次').click()
  await prepared()
  assert.equal(await guest().evaluate(view => view.executeJavaScript("document.querySelector('output').textContent")), '同一个网页')
  await send('点击确认')
  await expect(approval).toBeVisible()
  await button('停止共享').click()
  await expect(approval).toHaveCount(0)
  await prepared()
  assert.match(requests.at(-1).latest.content, /权限.*更改/)
  await button('共享给 AI').click()
  await send('浏览网页')
  await prepared()
  await zoom.selectOption('125')
  await send('点击确认')
  await expect(approval).toBeVisible()
  await open(origin+'/alternate')
  await expect(approval).toHaveCount(0)
  await prepared()
  await expect(zoom).toHaveValue('auto')
  await selectTab(origin+'/form')
  await expect(zoom).toHaveValue('125')
  await expect.poll(zoomFactor).toBeCloseTo(1.25, 2)
  await expect(button('共享给 AI')).toBeEnabled()
  await button('共享给 AI').click()
  if (process.env.EIAGENT_BROWSER_SCREENSHOT) {
    await page.screenshot({path:process.env.EIAGENT_BROWSER_SCREENSHOT, scale:'css'})
  }
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(970, 690))
  await preferences()
  await expect(page.locator('html')).toHaveAttribute('data-theme','warm')
  if (process.env.EIAGENT_SETTINGS_SCREENSHOT) {
    await page.getByRole('dialog').screenshot({path:process.env.EIAGENT_SETTINGS_SCREENSHOT, scale:'css'})
  }
  await button('关闭设置').click()
  await expect(button('停止共享')).toBeInViewport()
  await expect(zoom).toBeInViewport()
  await send('向下滚动')
  await prepared()
  await expect(approval).toHaveCount(0)
  await expect.poll(() => guest().evaluate(view => view.executeJavaScript('scrollY'))).toBeGreaterThan(0)
  await mode.selectOption('只读')
  await send('浏览网页')
  await prepared()
  const readOnly = requests.findLast(request => request.latest.content === '浏览网页').tools
  assert.ok(readOnly.includes('browser_read') && !readOnly.includes('browser_action'))
  await button('停止共享').click()
  await send('浏览网页')
  await prepared()
  assert.match(requests.at(-1).latest.content, /未授权/)
  await button('共享给 AI').click()
  const firstGuest = await guest().evaluate(view => view.getWebContentsId())
  await open(origin+'/another')
  await selectTab(origin+'/form')
  await expect(button('共享给 AI')).toBeEnabled()
  assert.equal(await guest().evaluate(view => view.getWebContentsId()), firstGuest)
  assert.equal(await guest().evaluate(view => view.executeJavaScript("document.querySelector('output').textContent")), '同一个网页')
  await button('共享给 AI').click()
  await button('新建任务').click()
  await expect(button('共享给 AI')).toBeEnabled()
  await button('共享给 AI').click()
  await guest().evaluate(view => view.executeJavaScript("document.querySelector('a').click()"))
  await expect(page.locator('.webReader:not([hidden]) .webLocation')).toContainText('http://localhost:')
  await expect(button('共享给 AI')).toBeEnabled()
  await button('共享给 AI').click()
  await button('关闭预览栏').click()
  await send('浏览网页')
  await prepared()
  assert.deepEqual(requests.at(-1).tools.filter(name => name.startsWith('browser_')), ['browser_search'])
  await button('布局').click()
  await page.getByLabel('显示预览栏').check()
  await button('布局').click()
  await expect(button('共享给 AI')).toBeEnabled()
  await app.close()
  app = await launch()
  const restored = await app.firstWindow()
  await expect(restored.locator('html')).toHaveAttribute('data-theme','warm')
  await restored.getByRole('button', {name:'设置', exact:true}).click()
  await restored.getByRole('button', {name:'通用', exact:true}).click()
  await expect(restored.getByLabel('联网方式')).toHaveValue('browser')
  console.log('Search routing, settings, browser sharing, live page actions, revocation and tab state passed')
} finally {
  await app?.close()
  server.close()
  await rm(profile, {recursive:true, force:true, maxRetries:3})
}
