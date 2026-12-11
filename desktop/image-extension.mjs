import {randomUUID} from 'node:crypto'
import {lstat, mkdtemp, open, readFile, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {basename, isAbsolute, join, relative, sep} from 'node:path'
import {app, dialog, ipcMain, safeStorage} from 'electron'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {ensureWorkspaceDirectory, validWorkspaceName} from './workspace-paths.mjs'
import {localText} from './codex-import.mjs'
import {localImageConfig, redactImageSkill} from './local-image-config.mjs'

const imageLimit = 20 * 1024 * 1024
const skillLimit = 16 * 1024
const fieldName = /^[a-z0-9_-]{1,128}$/i
const localHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

function bounded(value, size, label) {
  if (typeof value !== 'string' || value.length > size) throw Error(label + '无效')
  return value.trim()
}

function connection(config) {
  if (config.transport === 'stdio') {
    const command = bounded(config.command, 2048, 'MCP 程序')
    if (!isAbsolute(command) || !Array.isArray(config.args) || config.args.length > 50 ||
      config.args.some(arg => typeof arg !== 'string' || arg.length > 2048 || arg.includes('\0'))) {
      throw Error('请填写本地 MCP 程序的绝对路径及参数')
    }
    return {transport:'stdio', command, args:config.args}
  }
  if (config.transport !== 'http') throw Error('MCP 传输方式无效')
  let url
  try { url = new URL(bounded(config.url, 2048, 'MCP 地址')) } catch { throw Error('请填写有效的 MCP 地址') }
  if (url.username || url.password || url.hash ||
    (url.protocol !== 'https:' && !(url.protocol === 'http:' && localHosts.has(url.hostname)))) {
    throw Error('远程 MCP 使用 HTTPS，本机 MCP 可使用 HTTP')
  }
  return {transport:'http', url:url.href}
}

function readToken(record) {
  return record?.token ? safeStorage.decryptString(Buffer.from(record.token, 'base64')) : ''
}

async function withClient(config, token, signal, run) {
  const endpoint = connection(config.server)
  const client = new Client({name:'EIagent image tools', version:'1.0.0'})
  const transport = endpoint.transport === 'stdio'
    ? new StdioClientTransport({...endpoint, env:config.localEnv
      ? JSON.parse(safeStorage.decryptString(Buffer.from(config.localEnv,'base64')))
      : undefined, stderr:'ignore'})
    : new StreamableHTTPClientTransport(new URL(endpoint.url), {
      requestInit:{redirect:'error', headers:token ? {Authorization:'Bearer ' + token} : undefined},
    })
  try {
    await client.connect(transport, {signal, timeout:15_000})
    return await run(client)
  } finally {
    if (transport instanceof StreamableHTTPClientTransport && transport.sessionId) {
      // Session termination sends an HTTP DELETE and should not block closing the client.
      await Promise.race([transport.terminateSession().catch(()=>{}), new Promise(resolve=>setTimeout(resolve, 1000).unref())])
    }
    await client.close().catch(()=>{})
  }
}

async function listTools(client, signal) {
  const names = []
  let cursor
  let pages = 0
  do {
    const response = await client.listTools(cursor ? {cursor} : undefined, {signal, timeout:15_000})
    names.push(...response.tools.map(tool=>tool.name).filter(name=>fieldName.test(name)))
    cursor = response.nextCursor
  } while(cursor && names.length < 200 && ++pages < 20)
  return [...new Set(names)].slice(0, 200)
}

function extensionFor(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return '.png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return '.jpg'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return '.webp'
}

async function saveImages(root, stem, result, staging, signal, folder) {
  if (result.isError) throw Error('MCP 图片工具执行失败')
  const blocks = (result.content ?? []).filter(block=>block.type === 'image')
  const images = blocks.slice(0, 4).map(block=>{
    if (block.data.length > Math.ceil(imageLimit / 3) * 4) throw Error('生成的图片超过 20 MiB')
    return Buffer.from(block.data, 'base64')
  })
  if (!images.length && staging) {
    for (const name of (await readdir(staging)).filter(name=>/\.(png|jpe?g|webp)$/i.test(name)).slice(0, 4)) {
      const file = join(staging, name)
      const info = await lstat(file)
      if (info.isFile() && info.size <= imageLimit) images.push(await readFile(file))
    }
  }
  if (!images.length) throw Error('MCP 没有返回图片。请检查工具是否返回图片数据，或配置本地输出目录参数')
  const extensions = images.map(extensionFor)
  if (extensions.some(ext=>!ext)) throw Error('图片工具须返回 PNG、JPEG 或 WebP')
  signal.throwIfAborted()
  const directory = await ensureWorkspaceDirectory(root, ['交付文档', folder])
  const names = []
  try {
    for (const [index, bytes] of images.entries()) {
      signal.throwIfAborted()
      const prefix = images.length > 1 ? stem + '-' + (index + 1) : stem
      const ext = extensions[index]
      let name = prefix + ext
      let handle
      try {
        handle = await open(join(directory,name), 'wx')
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
        name = prefix + '-' + randomUUID().slice(0, 8) + ext
        handle = await open(join(directory,name), 'wx')
      }
      names.push(name)
      try {
        await handle.writeFile(bytes, {signal})
      } finally {
        await handle.close()
      }
    }
    signal.throwIfAborted()
    return names.map(name=>'交付文档/' + folder + '/' + name)
  } catch (error) {
    await Promise.allSettled(names.map(name=>rm(join(directory,name),{force:true})))
    throw error
  }
}

export function registerImageExtension(window, checkSender, workspaceRoot) {
  const file = join(app.getPath('userData'), 'image-extension.json')
  const active = new Map()
  const loaded = readFile(file, 'utf8').then(JSON.parse).catch(error=>{
    if (error.code !== 'ENOENT') return {enabled:false, skill:'', loadError:true}
    return {enabled:false, skill:''}
  }).then(config=>({...config, revision:randomUUID()}))
  let record
  let saving = false
  let catalog = {skills:[],servers:[]}
  const current = async () => record ?? (record = await loaded)
  const publicRecord = config => {
    const {token, localEnv, ...publicConfig} = config
    return {...publicConfig, hasToken:Boolean(token)}
  }
  function tokenFor(input, config, server) {
    const sameEndpoint = server?.transport === 'http' && server.url === config.server?.url
    return bounded(input ?? '', 4096, 'MCP 令牌') || (sameEndpoint ? readToken(config) : '')
  }
  async function localEnvFor(server, id) {
    if (server.transport !== 'stdio') return
    const existing = await current()
    const matches = candidate=>JSON.stringify(candidate)===JSON.stringify(server)
    if (id === undefined) return matches(existing.server)?existing.localEnv:undefined
    const selected = catalog.servers[id]
    if (!selected || !matches(selected.server)) throw Error('本机 MCP 配置已变更，请重新选择。')
    const env = Object.fromEntries(Object.entries(selected.env ?? {}).filter(
      ([key,value])=>/^[A-Za-z_]\w*$/.test(key)&&typeof value==='string'&&!value.includes('\0')))
    if (!Object.keys(env).length) return
    if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
      throw Error('系统加密不可用，无法导入 MCP 环境变量')
    }
    return safeStorage.encryptString(JSON.stringify(env)).toString('base64')
  }
  ipcMain.handle('image-extension:local-config', async (event, workspace)=>{
    checkSender(event)
    catalog = await localImageConfig(workspace ? await workspaceRoot(workspace) : undefined, skillLimit)
    return {
      skills:catalog.skills.map(({name,source},id)=>({name,source,id})),
      servers:catalog.servers.map(({name,source,server},id)=>({name,source,server,id})),
      warnings:catalog.warnings,
    }
  })
  ipcMain.handle('image-extension:local-skill', async (event,id)=>{
    checkSender(event)
    if (!Number.isSafeInteger(id)||!catalog.skills[id]) throw Error('请重新读取本机 Skill。')
    return redactImageSkill(await localText(catalog.skills[id].file,skillLimit))
  })
  ipcMain.handle('image-extension:prepare-skill', (event,text)=>{
    checkSender(event)
    return bounded(redactImageSkill(bounded(text,64*1024,'Skill')),skillLimit,'图片 Skill')
  })
  ipcMain.handle('image-extension:load', async event=>{
    checkSender(event)
    return publicRecord(await current())
  })
  ipcMain.handle('image-extension:import-skill', async event=>{
    checkSender(event)
    const picked = await dialog.showOpenDialog(window, {properties:['openFile'], filters:[{name:'图片 Skill', extensions:['md']}]})
    if (picked.canceled) return null
    const selected = picked.filePaths[0]
    if (basename(selected).toLowerCase() !== 'skill.md') throw Error('请选择 SKILL.md')
    const handle = await open(selected, 'r')
    try {
      const stat = await handle.stat()
      if (!stat.isFile()) throw Error('请选择普通 SKILL.md 文件')
      const bytes = Buffer.alloc(skillLimit + 1)
      const {bytesRead} = await handle.read(bytes, 0, bytes.length, 0)
      if (bytesRead > skillLimit || stat.size > skillLimit) throw Error('SKILL.md 不能超过 16 KiB')
      return redactImageSkill(new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0,bytesRead)))
    } finally {
      await handle.close()
    }
  })
  ipcMain.handle('image-extension:list-tools', async (event, input, token, localId)=>{
    checkSender(event)
    const server = connection(input)
    const auth = tokenFor(token, await current(), server)
    const signal = AbortSignal.timeout(30_000)
    return withClient({server,localEnv:await localEnvFor(server,localId)}, auth, signal, client=>listTools(client, signal))
  })
  ipcMain.handle('image-extension:save', async (event, input, token)=>{
    checkSender(event)
    if (saving) throw Error('图片扩展正在保存')
    saving = true
    try {
      const skill = redactImageSkill(bounded(input.skill, skillLimit, 'Skill'))
      const enabled = input.enabled === true
      const next = {enabled, skill, revision:randomUUID()}
      if (input.server) {
        const server = connection(input.server)
        const tool = bounded(input.tool ?? '', 128, '图片工具')
        const promptField = bounded(input.promptField || 'prompt', 128, '提示词参数')
        const outputField = server.transport === 'stdio' ? bounded(input.outputField ?? '', 128, '输出目录参数') : ''
        if ((tool && !fieldName.test(tool)) || !fieldName.test(promptField) ||
          (outputField && (!fieldName.test(outputField) || outputField === promptField)) || (enabled && !tool)) {
          throw Error('请选择图片工具并检查参数名称')
        }
        let extra
        try { extra = JSON.parse(bounded(input.extra || '{}', 8192, '额外参数')) } catch { throw Error('额外参数须为 JSON 对象') }
        if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw Error('额外参数须为 JSON 对象')
        Object.assign(next,{server,tool,promptField,outputField,extra:JSON.stringify(extra)})
        next.localEnv = await localEnvFor(server,input.localId)
        if (server.transport === 'http') {
          const auth = tokenFor(token, await current(), server)
          if (auth) {
            if (!safeStorage.isEncryptionAvailable() || (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
              throw Error('系统加密不可用，无法保存 MCP 令牌')
            }
            next.token = safeStorage.encryptString(auth).toString('base64')
          }
        }
      } else if (enabled) throw Error('请配置 MCP 服务')
      const temporary = file + '.tmp'
      await writeFile(temporary, JSON.stringify(next), {encoding:'utf8', flush:true})
      await rename(temporary, file)
      for (const controller of active.values()) controller.abort()
      record = next
      return publicRecord(next)
    } finally {
      saving = false
    }
  })
  ipcMain.handle('image-extension:cancel', (event, id)=>{
    checkSender(event)
    active.get(id)?.abort()
  })
  ipcMain.handle('image-extension:generate', async (event, id, workspace, revision, input)=>{
    checkSender(event)
    if (!fieldName.test(id) || active.has(id)) throw Error('图片请求无效')
    const folder = input.delivery_folder === undefined ? '图片' : input.delivery_folder
    if (!validWorkspaceName(folder)) throw Error('请提供有效的交付子目录名')
    const prompt = bounded(input.prompt, 8000, '图片提示词')
    const name = bounded(input.name ?? '生成图片', 80, '图片文件名').replace(/\.(png|jpe?g|webp)$/i,'')
    if (!prompt || !name || /^[. ]|[. ]$|[<>:"/\\|?*\u0000-\u001f]/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw Error('请输入提示词和有效的图片文件名')
    const controller = new AbortController()
    active.set(id, controller)
    let staging
    try {
      const config = await current()
      if (config.revision !== revision) throw Error('图片扩展配置已更改，请重新请求')
      if (!config.enabled || !config.server || !config.tool) throw Error('请先启用图片 MCP')
      const root = await workspaceRoot(workspace)
      const args = {...JSON.parse(config.extra), [config.promptField]:prompt}
      if (config.outputField) {
        staging = await mkdtemp(join(app.getPath('temp'), 'eiagent-image-mcp-'))
        args[config.outputField] = staging
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)])
      signal.throwIfAborted()
      const result = await withClient(config, readToken(config), signal, client=>client.callTool({
        name:config.tool, arguments:args,
      }, undefined, {signal, timeout:170_000})).catch(()=>{
        signal.throwIfAborted()
        throw Error('MCP 图片调用失败，请检查连接、工具和参数。')
      })
      return await saveImages(root, name, result, staging, signal, folder)
    } finally {
      active.delete(id)
      if (staging) {
        const temp = await realpath(app.getPath('temp')).catch(()=>undefined)
        const target = await realpath(staging).catch(()=>undefined)
        const child = temp && target ? relative(temp,target) : ''
        if (child.startsWith('eiagent-image-mcp-') && !child.includes(sep)) {
          await rm(target, {recursive:true, force:true}).catch(()=>{})
        }
      }
    }
  })
}
