import {app, dialog, ipcMain, net} from 'electron'
import {createHash, randomUUID} from 'node:crypto'
import {open, opendir, readFile, readdir, realpath, rename, rm, stat, writeFile} from 'node:fs/promises'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {initializeWorkspace} from './init-workspace.mjs'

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
  let picking = false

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
}
