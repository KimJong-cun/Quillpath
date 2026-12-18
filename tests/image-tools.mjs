import assert from 'node:assert/strict'
import {mkdtemp, mkdir, readFile, realpath, rm, writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {tmpdir} from 'node:os'
import {join, relative} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ZkAAAAASUVORK5CYII='
const calls = []
const server = createServer(async (request, response) => {
  if (request.method !== 'POST') {
    response.writeHead(405).end()
    return
  }
  let body = ''
  for await (const chunk of request) body += chunk
  const message = JSON.parse(body)
  if (message.id === undefined) {
    response.writeHead(202).end()
    return
  }
  let result
  if (message.method === 'initialize') {
    result = {protocolVersion: message.params.protocolVersion, capabilities: {tools: {}}, serverInfo: {name:'test-image', version:'1'}}
  } else if (message.method === 'tools/list') {
    result = {tools:[{name:'image_generate', inputSchema:{type:'object', properties:{prompt:{type:'string'}}, required:['prompt']}}]}
  } else if (message.method === 'tools/call') {
    calls.push(message.params)
    result = {content:[{type:'image', mimeType:'image/png', data:png}]}
  }
  response.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0', id:message.id, result}))
})

const temp = await realpath(tmpdir())
const root = await mkdtemp(join(temp, 'eiagent-image-test-'))
const workspace = join(root, '测试项目')
const skill = join(root, 'SKILL.md')
const stdio = join(root, 'image-server.mjs')
const codexHome = join(root, 'codex')
const claudeHome = join(root, 'claude')
const launch = () => _electron.launch({args:['desktop/main.mjs', '--user-data-dir='+join(root, 'app')], timeout:20_000,
  env:{...process.env,CODEX_HOME:codexHome,CLAUDE_CONFIG_DIR:claudeHome}})
let app
try {
  await mkdir(workspace)
  await mkdir(join(codexHome,'skills','test-drawing'),{recursive:true})
  await mkdir(join(claudeHome,'skills','claude-drawing'),{recursive:true})
  await writeFile(join(codexHome,'skills','test-drawing','SKILL.md'),'# Codex 图片说明\nAPI_KEY: sk-fake-secret')
  await writeFile(join(claudeHome,'skills','claude-drawing','SKILL.md'),'# Claude 图片说明')
  await writeFile(join(codexHome,'config.toml'),'[mcp_servers.local_image]\ncommand = '+JSON.stringify(process.execPath)+'\nargs = '+JSON.stringify([stdio])+
    '\n[mcp_servers.local_image.env]\nEIAGENT_IMAGE_TEST_STYLE = "diagram"')
  await writeFile(skill, '# 图片说明\n图中使用清晰的中文标签。', 'utf8')
  await writeFile(stdio, `
    import {createInterface} from 'node:readline'
    import {writeFile} from 'node:fs/promises'
    import {join} from 'node:path'
    for await (const line of createInterface({input:process.stdin})) {
      const {id, method, params}=JSON.parse(line)
      if(id===undefined)continue
      let result
      if(method==='initialize') result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'stdio image',version:'1'}}
      if(method==='tools/list') result={tools:[{name:'local_image',inputSchema:{type:'object'}}]}
      if(method==='tools/call'){
        const {description, output, style}=params.arguments
        if(description!=='画一张流程示意图'||style!==process.env.EIAGENT_IMAGE_TEST_STYLE)throw Error('unmapped image parameters')
        const path=join(output,'output.png')
        await writeFile(path,Buffer.from('${png}','base64'))
        result={content:[{type:'text',text:path}]}
      }
      process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\\n')
    }
  `, 'utf8')
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject))
  const mcpUrl='http://127.0.0.1:'+server.address().port+'/mcp'
  await writeFile(join(workspace,'.mcp.json'),JSON.stringify({mcpServers:{project_image:{type:'http',url:mcpUrl}}}))
  app = await launch()
  let page = await app.firstWindow()
  page.setDefaultTimeout(15_000)
  async function select(path) {
    await app.evaluate(({dialog}, file) => {
      dialog.showOpenDialog = async () => ({canceled:false, filePaths:[file]})
    }, path)
  }
  await select(workspace)
  await page.getByRole('button', {name:'选择工作空间'}).click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await expect(page.locator('.workspaceIdentity strong').filter({hasText:'测试项目'})).toBeVisible()
  async function openImages() {
    await page.getByRole('button', {name:'设置', exact:true}).click()
    await page.getByRole('button', {name:'图片扩展', exact:true}).click()
  }
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'Skills',exact:true}).click()
  await page.getByRole('button',{name:/^test-drawing/}).click()
  await page.getByRole('button',{name:'用于图片扩展'}).click()
  const panel = page.getByRole('region', {name:'图片扩展'})
  await expect(panel.getByLabel('Skill 内容')).toBeVisible()
  await expect(panel.getByLabel('Skill 内容')).toHaveValue(/Codex 图片说明/)
  assert.ok(!(await panel.getByLabel('Skill 内容').inputValue()).includes('sk-fake-secret'))
  await panel.getByRole('button',{name:'读取本机配置'}).click()
  await panel.getByLabel('本机 Skill').selectOption({label:'Codex · test-drawing'})
  await expect(panel.getByLabel('Skill 内容')).toHaveValue(/Codex 图片说明/)
  assert.ok(!(await panel.getByLabel('Skill 内容').inputValue()).includes('sk-fake-secret'))
  await panel.getByLabel('本机 Skill').selectOption({label:'Claude Code · claude-drawing'})
  await expect(panel.getByLabel('Skill 内容')).toHaveValue(/Claude 图片说明/)
  await panel.getByLabel('本机 MCP').selectOption({label:'Claude Code（工作区） · project_image'})
  await expect(panel.getByLabel('MCP 地址')).toHaveValue(mcpUrl)
  await select(skill)
  await panel.getByRole('button', {name:'导入 SKILL.md'}).click()
  await expect(panel.getByLabel('Skill 内容')).toHaveValue(/清晰的中文标签/)
  await panel.getByRole('button', {name:'读取 MCP 工具'}).click()
  const imageTool = panel.getByRole('combobox', {name:/^图片工具/})
  await imageTool.selectOption('image_generate')
  await panel.getByLabel('启用图片工具').check()
  await panel.getByRole('button', {name:'保存图片扩展'}).click()
  await expect(panel).toBeHidden()

  await page.getByRole('button', {name:'配置模型'}).click()
  for (const [label, value] of [['供应商名称','Mock'], ['API 基础地址','https://example.test/v1'], ['模型 ID','test'], ['API 密钥','test']]) {
    await page.getByLabel(label, {exact:true}).fill(value)
  }
  await page.getByRole('button', {name:'保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText:'供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button', {name:'关闭设置'}).click()
  let advertised = []
  await page.route('https://example.test/v1/chat/completions', async route => {
    const request = route.request().postDataJSON()
    advertised = request.tools
    const last = request.messages.at(-1)
    const image = advertised.find(tool => tool.function.name === 'generate_image')
    const content = last.role === 'tool' && last.content.startsWith('{')
      ? '处理完成\n\n请看 `'+JSON.parse(last.content).savedImages[0]+'`。' : '处理完成'
    const message = last.role === 'tool' || !image ? {content} : {tool_calls:[{
      id:'image', type:'function', function:{name:'generate_image', arguments:JSON.stringify({prompt:'画一张流程示意图', name:'实验配图'})},
    }]}
    await route.fulfill({json:{choices:[{message}]}})
  })
  const send = page.getByRole('button', {name:'发送', exact:true})
  const message = page.getByLabel('消息', {exact:true})
  await page.getByLabel('权限模式').selectOption('只读')
  await message.fill('准备配图')
  await send.click()
  await expect(page.getByText('处理完成', {exact:true})).toBeVisible()
  assert.ok(!advertised.some(tool => tool.function.name === 'generate_image'))
  await page.getByLabel('权限模式').selectOption('询问我')
  await message.fill('生成流程图')
  await send.click()
  const approval = page.getByRole('region', {name:'工具调用确认'})
  await expect(approval).toContainText('画一张流程示意图')
  assert.equal(calls.length, 0)
  await approval.getByRole('button', {name:'允许这一次'}).click()
  const attachment = page.getByRole('button', {name:'查看图片 实验配图.png'})
  await expect(attachment).toBeVisible()
  assert.match(advertised.find(tool => tool.function.name === 'generate_image').function.description, /清晰的中文标签/)
  assert.deepEqual(calls, [{name:'image_generate', arguments:{prompt:'画一张流程示意图'}}])
  assert.deepEqual(await readFile(join(workspace, '交付文档', '图片', '实验配图.png')), Buffer.from(png,'base64'))
  await page.getByRole('link', {name:'交付文档/图片/实验配图.png',exact:true}).click()
  await expect(page.getByRole('img', {name:'实验配图.png'})).toBeVisible()
  await expect(page.getByRole('img', {name:'实验配图.png'})).toHaveJSProperty('naturalWidth',1)

  await openImages()
  await panel.getByRole('button',{name:'读取本机配置'}).click()
  await panel.getByLabel('本机 MCP').selectOption({label:'Codex · local_image'})
  await expect(panel.getByLabel('MCP 程序绝对路径')).toHaveValue(process.execPath)
  await panel.getByRole('button', {name:'读取 MCP 工具'}).click()
  await imageTool.selectOption('local_image')
  await panel.locator('summary').filter({hasText:'Skill 与参数'}).click()
  await panel.getByLabel('提示词参数名').fill('description')
  await panel.getByLabel('本地输出目录参数名').fill('output')
  await panel.getByLabel('固定参数（JSON 对象）').fill('{"style":"diagram"}')
  await panel.getByLabel('启用图片工具').check()
  await panel.getByRole('button', {name:'保存图片扩展'}).click()
  await expect(panel).toBeHidden()
  await page.getByLabel('权限模式').selectOption('全部同意')
  assert.ok(!(await readFile(join(root,'app','image-extension.json'),'utf8')).includes('EIAGENT_IMAGE_TEST_STYLE'))
  await message.fill('再生成一张同名图')
  await send.click()
  const second = page.getByRole('button', {name:/^查看图片 实验配图-[0-9a-f]{8}\.png$/})
  await expect(second).toBeVisible()
  const secondName=(await second.getAttribute('aria-label')).slice('查看图片 '.length)
  assert.deepEqual(await readFile(join(workspace,'交付文档','图片',secondName)),Buffer.from(png,'base64'))
  await expect(page.getByText('处理完成',{exact:true})).toHaveCount(3)
  await app.close()
  app=await launch()
  page=await app.firstWindow()
  page.setDefaultTimeout(15_000)
  await page.getByRole('button', {name:'查看图片 '+secondName, exact:true}).click()
  await expect(page.getByRole('img',{name:secondName})).toHaveJSProperty('naturalWidth',1)
  await openImages()
  const reopened=page.getByRole('region', {name:'图片扩展'})
  await expect(reopened.getByRole('combobox', {name:/^图片工具/})).toHaveValue('local_image')
  await expect(reopened.getByLabel('启用图片工具')).toBeChecked()
  console.log('Image extension Skill, HTTP and stdio MCP, permissions, storage and preview passed')
} finally {
  await app?.close()
  if (server.listening) await new Promise(resolve => server.close(resolve))
  const target = await realpath(root)
  assert.match(relative(temp, target), /^eiagent-image-test-[^/\\]+$/)
  await rm(target, {recursive:true, force:true})
}
