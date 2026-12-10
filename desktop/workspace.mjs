import {app, dialog, ipcMain, net, shell} from 'electron'
import {createHash, randomUUID} from 'node:crypto'
import {watch} from 'node:fs'
import {open, opendir, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {initializeWorkspace} from './init-workspace.mjs'
import {codingSession} from './coding.mjs'
import {importWorkspaceItems, isWorkspaceImportKind} from './workspace-import.mjs'
import {officeSession} from './office/session.mjs'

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
  const coding = codingSession()
  const office = officeSession(undefined, async () => {
    const {response} = await dialog.showMessageBox(window, {
      type: 'question',
      title: '启用 Excel 工具',
      message: '允许 Microsoft Excel 连接 EIagent 的本机加载项？',
      detail: 'EIagent 将为当前 Windows 用户生成用于 localhost 加载项的开发证书。Windows 可能另行显示信任确认窗口。',
      buttons: ['取消', '继续设置'],
      defaultId: 0,
      cancelId: 0,
    })
    return response === 1
  })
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
  ipcMain.handle('workspace:code',async (event,id,name,args)=>{
    checkSender(event)
    const root = await resolveEntry(id,[])
    switch (name) {
      case 'write_file': return coding.write(root,args.path,args.text)
      case 'run_program': return coding.run(root,args.program,args.args ?? [])
      case 'process_status': return coding.status(root,args.id)
      case 'stop_program': return coding.stop(root,args.id)
      default: throw Error('未知代码工具')
    }
  })
  let picking = false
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
    let timer
    const changed = new Set()
    let refreshAll = false
    stopWatching = () => {
      clearTimeout(timer)
      watcher.close()
    }
    watcher.on('error', stopWatching)
    watcher.on('change', (_, file) => {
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

  async function openRoot(directory) {
    if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw Error('Invalid workspace')
    const root = await realpath(directory)
    const contents = await opendir(root)
    await contents.close()
    return root
  }

  function registerRoot(root) {
    const id = randomUUID()
    roots.set(id, root)
    watchRoot(id, root)
    return {id, name: path.basename(root) || root, identity: createHash('sha256').update(root).digest('hex')}
  }

  async function resolveEntry(id, parts) {
    const root = roots.get(id)
    if (!root || !Array.isArray(parts) || parts.some(part =>
      typeof part !== 'string' || !part || part === '.' || part === '..' || /[\\/:]/.test(part))) {
      throw Error('Invalid workspace entry')
    }
    const target = await realpath(path.join(root, ...parts))
    const relative = path.relative(root, target)
    if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw Error('Entry is outside the workspace')
    }
    return target
  }

  ipcMain.handle('workspace:restore', async event => {
    checkSender(event)
    const saved = await readFile(record, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (saved === null) return null
    return registerRoot(await openRoot(JSON.parse(saved).directory))
  })

  ipcMain.handle('workspace:choose', async event => {
    checkSender(event)
    if (picking) return null
    picking = true
    try {
      const selection = await dialog.showOpenDialog(window, {properties: ['openDirectory']})
      if (selection.canceled) return null
      const root = await openRoot(selection.filePaths[0])
      await initializeWorkspace(root)
      const temporary = record + '.tmp'
      try {
        await writeFile(temporary, JSON.stringify({directory: root}), {encoding: 'utf8', flush: true})
        await rename(temporary, record)
      } catch (error) {
        await rm(temporary, {force: true}).catch(() => {})
        throw error
      }
      return registerRoot(root)
    } finally {
      picking = false
    }
  })

  ipcMain.handle('workspace:list', async (event, id, parts) => {
    checkSender(event)
    const directory = await resolveEntry(id, parts)
    const entries = await readdir(directory, {withFileTypes: true})
    return entries.filter(entry => entry.isDirectory() || entry.isFile())
      .map(entry => ({name: entry.name, kind: entry.isDirectory() ? 'directory' : 'file'}))
  })

  ipcMain.handle('workspace:import', async (event, id, kind) => {
    checkSender(event)
    if (picking) return null
    if (!isWorkspaceImportKind(kind)) throw Error('请选择有效的导入类型')
    picking = true
    try {
      const root = await resolveEntry(id, [])
      const selection = await dialog.showOpenDialog(window, {
        title: kind === 'library' ? '选择已下载的开源库文件夹' : '选择要导入工作空间的文件',
        properties: [kind === 'library' ? 'openDirectory' : 'openFile', 'multiSelections'],
        filters: kind === 'template' ? [{name: 'Word 和 Markdown 模板', extensions: ['docx', 'md']}] : undefined,
      })
      if (selection.canceled) return null
      return await importWorkspaceItems(root, kind, selection.filePaths)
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
