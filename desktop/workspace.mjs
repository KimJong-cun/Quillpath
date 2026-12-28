import {app, dialog, ipcMain, Menu, net, shell} from 'electron'
import {createHash, randomUUID} from 'node:crypto'
import {watch} from 'node:fs'
import {lstat, mkdir, open, opendir, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {profile,configure,readGraph,saveGraph} from './project.mjs'
import {saveAgentMemory} from './init-workspace.mjs'
import {codingSession} from './coding.mjs'
import {runExperiment} from './experiment.mjs'
import {publicData} from './public-data.mjs'
import {resourceStore} from './research.mjs'
import {agentFiles} from './agent-files.mjs'
import {importWorkspaceItems, isWorkspaceImportKind} from './workspace-import.mjs'
import {officeSession} from './office/session.mjs'
import {checkNewOutputPaths, publishDelivery} from './workspace-paths.mjs'

const agentReadLimit = 32 * 1024 * 1024

async function readBoundedFile(target) {
  const info = await stat(target)
  if (!info.isFile()) throw Error('请选择普通文件')
  if (info.size > agentReadLimit) throw Error('文件超过 32 MiB 读取上限')
  const handle = await open(target, 'r')
  try {
    const current = await handle.stat()
    if (!current.isFile()) throw Error('请选择普通文件')
    if (current.size > agentReadLimit) throw Error('文件超过 32 MiB 读取上限')
    const buffer = Buffer.alloc(current.size)
    let position = 0
    while (position < current.size) {
      const {bytesRead} = await handle.read(buffer,position,current.size-position,position)
      if (!bytesRead) break
      position += bytesRead
    }
    return {data:buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+position),type:'',lastModified:current.mtimeMs}
  } finally {
    await handle.close()
  }
}

export function registerWorkspaceHandlers(window, checkSender) {
  const record = path.join(app.getPath('userData'), 'last-workspace.json')
  const roots = new Map()
  let activeId
  const coding = codingSession()
  const agents = agentFiles()
  const resources=resourceStore()
  ipcMain.handle('workspace:agent',async(event,id,action,input)=>{
    checkSender(event)
    const check=()=>{if(activeId!==id)throw Error('工作空间已切换')}
    const root=await resolveEntry(id,[])
    check()
    if(action==='public_data'){
      const result=await publicData(input)
      check()
      return result
    }
    if(action==='experiment')return runExperiment(root,input,check)
    if(['put','get','audit'].includes(action))return resources(root,action,input)
    if(action==='compare')return agents.compare(root,input)
    if(action==='toggle')return agents.toggle(root,input,check)
    if(action==='merge')return agents.merge(root,input,check)
    if(action==='stage'){
      if(!(input.data instanceof ArrayBuffer))throw Error('缺少工作副本')
      return agents.stage(root,input.agent,input.path,Buffer.from(input.data),check,input.reviewOnly)
    }
    if(action==='importCopy')return agents.importCopy(root,input.agent,input.copy,check)
    if(action==='capture')return agents.capture(root,input.agent,input.path,check)
    if(action==='inspect')return agents.inspect(root,input.copy)
    throw Error('未知子任务操作')
  })
  const office = officeSession()
  window.once('closed', () => {void coding.close().catch(console.error)})
  window.once('closed', () => {void office.close().catch(console.error)})
  ipcMain.handle('workspace:office', async (event, id, task, action, input) => {
    checkSender(event)
    const root = await resolveEntry(id, [])
    switch (action) {
      case 'run': return office.run(root, task, input.name, input.args, input.request)
      case 'cancel': return office.cancel(root, task, input.request)
      case 'decide': return office.decide(root, task, input.proposal, input.keep)
      case 'read-presentation': return readBoundedFile(office.presentationPath(root, task, input.proposal))
      case 'preview': {
        const error = await shell.openPath(await office.preview(root, task, input.proposal))
        if (error) throw Error(error)
        return
      }
      default: throw Error('未知 Office 工具操作')
    }
  })
  ipcMain.handle('workspace:code',async (event,id,name,args,agent)=>{
    checkSender(event)
    const workspace=await resolveEntry(id,[])
    const root=agent?await agents.directory(workspace,agent):workspace
    if(agent&&name!=='stop_program'&&activeId!==id)throw Error('工作空间已切换')
    switch (name) {
      case 'write_file': return coding.write(root,args.path,args.text)
      case 'run_program': {
        const outputs = [...(args.new_documents ?? []), ...(args.document_versions ?? []).map(pair => pair.after_path)]
        await checkNewOutputPaths(root, outputs, ['交付文档'])
        if (args.output_files !== undefined) {
          if (!Array.isArray(args.output_files) || args.output_files.length > 50) throw Error('需要最多 50 个工作区相对路径')
          await checkNewOutputPaths(root, args.output_files, ['代码', '交付文档'])
        }
        return coding.run(root,args.program,args.args ?? [])
      }
      case 'process_status': return coding.status(root,args.id)
      case 'stop_program': return coding.stop(root,args.id)
      default: throw Error('未知代码工具')
    }
  })
  const savingDeliveries = new Set()
  ipcMain.handle('workspace:save-document', async (event, id, name, bytes, expectedRevision, ticket) => {
    checkSender(event)
    const check = () => {
      if (id !== activeId) throw Error('工作区已切换，请切回生成文档的工作区后再保留')
    }
    check()
    if (typeof name !== 'string' || !/\.(docx|md)$/i.test(name) || name.split('/').at(-1).length > 150 ||
      !(bytes instanceof ArrayBuffer) || bytes.byteLength > agentReadLimit) throw Error('需要不超过 32 MiB 的 Word 或 Markdown 文件')
    if (expectedRevision !== undefined && (typeof expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(expectedRevision))) {
      throw Error('缺少有效的文件版本，请重新读取工作稿')
    }
    const root = await resolveEntry(id, [])
    const key = path.join(root, name).toLowerCase()
    if (savingDeliveries.has(key)) throw Error('正在保存该文件，请稍后重试')
    savingDeliveries.add(key)
    try {
      const verify = expectedRevision === undefined ? undefined : async target => {
        const {data} = await readBoundedFile(target)
        if (createHash('sha256').update(Buffer.from(data)).digest('hex') !== expectedRevision) {
          throw Error('磁盘文件已修改。请放弃这份旧建议，再基于最新文档生成建议。')
        }
      }
      const commit=await agents.prepare(root,'交付文档/'+name,expectedRevision??null,Buffer.from(bytes),ticket,check)
      const saved=await publishDelivery(root, name, temporary => writeFile(temporary, Buffer.from(bytes), {flag: 'wx', flush: true}), check, verify)
      commit()
      return saved
    } finally {
      savingDeliveries.delete(key)
    }
  })
  let picking = false
  let watchedId
  let stopWatching = () => {}
  window.once('closed', () => stopWatching())

  function watchRoot(id, root) {
    stopWatching()
    let watcher
    try {
      watcher = watch(root, {recursive:true, persistent:false})
    } catch {
      return
    }
    watchedId=id
    let timer
    const changed = new Set()
    let refreshAll = false
    stopWatching = () => {
      clearTimeout(timer)
      watchedId=undefined
      watcher.close()
    }
    watcher.on('error', stopWatching)
    watcher.on('change', (_, file) => {
      if (file?.split(path.sep)[0].toLowerCase() === '.agent') return
      if (!file || changed.size >= 256) refreshAll = true
      else if (!refreshAll) changed.add(file.split(path.sep).join('/'))
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        if (!window.isDestroyed()) {
          window.webContents.send('workspace:changed', id, refreshAll ? null : [...changed])
        }
        changed.clear()
        refreshAll = false
      }, 180)
    })
  }

  const temporaryBase=path.join(app.getPath('userData'),'temporary-workspaces')
  const temporaryIds=new Set()
  let clearingTemporary=false
  const inTemporary=directory=>{
    const rel=path.relative(temporaryBase,directory)
    return !path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep)
  }
  async function managedDirectory(directory){
    await mkdir(directory).catch(error=>{if(error.code!=='EEXIST')throw error})
    if(!(await lstat(directory)).isDirectory()||path.relative(directory,await realpath(directory)))throw Error('临时目录位置异常')
  }
  ipcMain.handle('workspace:temporary',async(event,task)=>{
    checkSender(event)
    if(typeof task!=='string'||!/^[-_a-zA-Z0-9]{1,128}$/.test(task))throw Error('无效的任务编号')
    if(picking)throw Error('正在切换工作空间')
    const root=path.join(temporaryBase,identityOf(task))
    const id=[...temporaryIds].find(key=>roots.get(key)===root)??randomUUID()
    temporaryIds.add(id)
    roots.set(id,root)
    activeId=id
    stopWatching()
    // Do not recreate an empty directory merely because the tree was refreshed after a purge.
    const info=await lstat(root).catch(error=>{if(error.code!=='ENOENT')throw error})
    if(info){
      await managedDirectory(temporaryBase)
      await managedDirectory(root)
      if(activeId===id)watchRoot(id,root)
    }
    return {id,name:'临时对话',localPath:root,identity:identityOf(root)}
  })
  ipcMain.handle('workspace:clear-temporary',async event=>{
    checkSender(event)
    if(picking||savingDeliveries.size)throw Error('请等待文件操作完成')
    picking=true
    clearingTemporary=true
    try{
      await managedDirectory(temporaryBase)
      if(temporaryIds.has(activeId)){stopWatching();activeId=undefined}
      await coding.close(inTemporary)
      await office.clearTemporary(inTemporary)
      const removed=new Set([...temporaryIds].map(id=>identityOf(roots.get(id))))
      for(const id of temporaryIds)roots.delete(id)
      temporaryIds.clear()
      for(const entry of await readdir(temporaryBase,{withFileTypes:true})){
        if(!/^[a-f0-9]{64}$/.test(entry.name))continue
        if(!entry.isDirectory())throw Error('临时任务目录异常')
        const directory=path.join(temporaryBase,entry.name)
        await rm(directory,{recursive:true,force:true,maxRetries:3})
        removed.add(identityOf(directory))
      }
      return [...removed]
    }finally{clearingTemporary=false;picking=false}
  })

  async function openRoot(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw Error('Invalid workspace')
    const root = await realpath(directory)
    if(inTemporary(root))throw Error('临时任务目录不能作为正式工作空间')
    const contents = await opendir(root)
    await contents.close()
    return root
  }

  async function registerRoot(root) {
    const config=await profile(root)
    const id = [...roots].find(([, directory]) => directory === root)?.[0] ?? randomUUID()
    roots.set(id, root)
    activeId = id
    watchRoot(id, root)
    return {id, name: config?.name || path.basename(root) || root, config, legacy:identityOf(root),
      graph:config&&config.mode!=='general'?await readGraph(root):null, identity:config?.id??identityOf(root), localPath: root}
  }

  async function resolveEntry(id, parts) {
    const root = roots.get(id)
    if (!root || !Array.isArray(parts) || parts.some(part =>
      typeof part !== 'string' || !part || part === '.' || part === '..' || /[\\/:]/.test(part))) {
      throw Error('Invalid workspace entry')
    }
    if(temporaryIds.has(id)){
      if(clearingTemporary)throw Error('正在清理临时目录')
      await managedDirectory(temporaryBase)
      await managedDirectory(root)
      if(!temporaryIds.has(id))throw Error('临时目录已清理')
      if(activeId===id&&watchedId!==id)watchRoot(id,root)
    }
    const target = await realpath(path.join(root, ...parts))
    const relative = path.relative(root, target)
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw Error('Entry is outside the workspace')
    }
    return target
  }

  async function savedRoots() {
    const raw = await readFile(record, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (!raw) return []
    const {directory, recent = []} = JSON.parse(raw)
    return [...new Set([directory, ...recent])].filter(value => typeof value === 'string')
  }

  const identityOf = root => createHash('sha256').update(root).digest('hex')

  async function rememberRoot(root, prior) {
    const temporary = record + '.tmp'
    try {
      const recent = prior.filter(item => item !== root)
      await writeFile(temporary, JSON.stringify({directory: root, recent}), {encoding:'utf8', flush:true})
      await rename(temporary, record)
    } catch (error) {
      await rm(temporary, {force:true}).catch(() => {})
      throw error
    }
    return registerRoot(root)
  }

  ipcMain.handle('workspace:restore', async (event, identity) => {
    checkSender(event)
    if (picking) throw Error('正在切换工作空间')
    picking = true
    try {
      const prior = await savedRoots()
      if (identity === undefined && !prior.length) return null
      // Only reopen directories previously selected via the native picker.
      let path = identity === undefined ? prior[0] : prior.find(item => identityOf(item) === identity)
      if(!path)for(const item of prior){
        if((await profile(item).catch(()=>null))?.id===identity){path=item;break}
      }
      if (!path) throw Error('请重新选择原目录')
      const root = await openRoot(path)
      if (root !== path) throw Error('目录位置已改变，请重新选择')
      return identity === undefined ? registerRoot(root) : await rememberRoot(root, prior)
    } finally {
      picking = false
    }
  })

  let pendingProject
  ipcMain.handle('workspace:configure',async(event,id,input)=>{
    checkSender(event)
    if(picking)throw Error('正在切换工作空间')
    const pending=pendingProject?.id===id?pendingProject:null
    const root=pending?.root??(activeId===id?roots.get(id):undefined)
    if(!root||temporaryIds.has(id))throw Error('请重新选择目录')
    picking=true
    try{
      if(await openRoot(root)!==root)throw Error('目录发生变化')
      await configure(root,input,pending?.copy)
      pendingProject=undefined
      return await rememberRoot(root,await savedRoots())
    }finally{picking=false}
  })
  ipcMain.handle('workspace:graph',async(event,id,graph)=>{
    checkSender(event)
    const root=roots.get(id)
    if(!root||activeId!==id||graph.mode!==(await profile(root))?.mode||!['ei','journal'].includes(graph.mode))throw Error('科研空间已切换')
    await saveGraph(root,graph)
  })

  ipcMain.handle('workspace:choose', async event => {
    checkSender(event)
    if (picking) return null
    picking = true
    try {
      const selection = await dialog.showOpenDialog(window, {properties: ['openDirectory']})
      if (selection.canceled) return null
      const root = await openRoot(selection.filePaths[0])
      const prior=await savedRoots().catch(()=>[])
      const config=await profile(root)
      let copy=false
      if(config)for(const item of prior){
        if(item!==root&&(await profile(item).catch(()=>null))?.id===config.id){copy=true;break}
      }
      if(!config||copy){
        const id=randomUUID()
        pendingProject={id,root,copy}
        return {id,identity:identityOf(root),name:config?.name??path.basename(root),pending:true,copy,config}
      }
      return await rememberRoot(root,prior)
    } finally {
      picking = false
    }
  })

  ipcMain.handle('workspace:entry-menu', async (event, id, parts) => {
    checkSender(event)
    const target = await resolveEntry(id, parts)
    const directory = (await stat(target)).isDirectory()
    const menu = Menu.buildFromTemplate([{
      label: directory ? '在文件资源管理器中打开文件夹' : '在文件资源管理器中显示',
      click: async () => {
        try {
          const current = await resolveEntry(id, parts)
          if (target !== current) throw Error('Entry changed')
          if (!directory) return shell.showItemInFolder(current)
          if (!(await stat(current)).isDirectory() || await shell.openPath(current)) throw Error('Cannot open folder')
        } catch {
          if (!window.isDestroyed()) void dialog.showMessageBox(window, {type:'warning', message:'无法打开该位置，请刷新项目文件后重试。'})
        }
      }
    }])
    menu.popup({window})
  })

  let memoryQueue = Promise.resolve()
  ipcMain.handle('workspace:save-memory', (event, id, entry) => {
    checkSender(event)
    const pending = memoryQueue.then(async () => saveAgentMemory(await resolveEntry(id, []), entry))
    memoryQueue = pending.catch(() => {})
    return pending
  })

  ipcMain.handle('workspace:list', async (event, id, parts) => {
    checkSender(event)
    if(temporaryIds.has(id)&&Array.isArray(parts)&&!parts.length){
      const exists=await lstat(roots.get(id)).catch(error=>{if(error.code!=='ENOENT')throw error})
      if(!exists)return []
    }
    const directory = await resolveEntry(id, parts)
    const entries = await readdir(directory, {withFileTypes: true})
    return entries.filter(entry => (parts.length || !['.agent', '.eiagent'].includes(entry.name.toLowerCase())) &&
      (entry.isDirectory() || entry.isFile()))
      .map(entry => ({name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file'}))
  })

  ipcMain.handle('workspace:import', async (event, id, kind, dropped) => {
    checkSender(event)
    if (picking) return null
    if (kind !== 'mixed' && !isWorkspaceImportKind(kind)) throw Error('请选择有效的导入类型')
    picking = true
    try {
      const root = await resolveEntry(id, [])
      if (dropped !== undefined && (kind !== 'mixed' || !Array.isArray(dropped) ||
        !dropped.every(source => typeof source === 'string' && path.isAbsolute(source)))) throw Error('请选择本地文件')
      const selection = dropped ? {filePaths:dropped} : await dialog.showOpenDialog(window, {
        title: kind === 'library' ? '选择已下载的开源库文件夹' : '选择要导入工作空间的文件',
        properties: [kind === 'library' ? 'openDirectory' : 'openFile', 'multiSelections'],
        filters: kind === 'template' ? [{name: '文档和演示模板', extensions: ['docx', 'md', 'pptx', 'potx']}] : undefined,
      })
      if (selection.canceled) return null
      if (kind !== 'mixed') return await importWorkspaceItems(root, kind, selection.filePaths)
      const choices = []
      for (const source of selection.filePaths) {
        const {response} = await dialog.showMessageBox(window, {
          title: '选择文件用途', message: path.basename(source), detail: source,
          buttons: ['作为参考', '修改这份', '用作模板', '取消导入'], defaultId: 0, cancelId: 3,
        })
        if (response === 3 || id !== activeId) return null
        choices.push({source, kind: ['reference', 'draft', 'template'][response]})
      }
      const result = {imported: [], skipped: []}
      for (const choice of choices) {
        const batch = await importWorkspaceItems(root, choice.kind, [choice.source])
        result.imported.push(...batch.imported)
        result.skipped.push(...batch.skipped)
      }
      return result
    } finally {
      picking = false
    }
  })

  ipcMain.handle('workspace:read', async (event, id, parts, bounded) => {
    checkSender(event)
    const target = await resolveEntry(id, parts)
    if (bounded === true) return readBoundedFile(target)
    const info = await stat(target)
    if (!info.isFile()) throw Error('Workspace entry is not a file')
    const response = await net.fetch(pathToFileURL(target).href)
    if (!response.ok) throw Error('Unable to read workspace file')
    return {
      data: await response.arrayBuffer(),
      type: response.headers.get('content-type') ?? '',
      lastModified: info.mtimeMs,
    }
  })

  ipcMain.handle('workspace:read-absolute', async (event, target) => {
    checkSender(event)
    if (typeof target !== 'string' || target.includes('\0') || !path.isAbsolute(target) ||
      (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(target) || target.slice(2).includes(':')))) {
      throw Error('请提供本机文件的绝对路径')
    }
    return readBoundedFile(await realpath(target))
  })
  return id=>resolveEntry(id, [])
}
