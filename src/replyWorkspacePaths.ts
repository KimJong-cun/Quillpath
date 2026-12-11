import {workspaceIdentity, workspaceSubdirectory, type WorkspaceDirectory, type WorkspaceEntry, type WorkspaceFileReference} from './workspaceFiles'

export type ReplyWorkspacePath = WorkspaceFileReference & {alias: string, folder: boolean, absolute: boolean}

export async function replyWorkspacePaths(text: string, root: WorkspaceDirectory, replyWorkspace?: string, signal?: AbortSignal) {
  const workspace = workspaceIdentity(root)
  if (!root.localPath || replyWorkspace && replyWorkspace !== workspace) return []
  const localPath = root.localPath.replaceAll('\\', '/').replace(/\/$/, '')
  const windows = /^[a-z]:/i.test(localPath)
  const source = text.replaceAll('\\', '/')
  const entries = new WeakMap<WorkspaceDirectory, Promise<WorkspaceEntry[]>>()
  const matches = new Map<string, ReplyWorkspacePath>()

  async function children(directory: WorkspaceDirectory) {
    const cached = entries.get(directory)
    if (cached) return cached
    const pending = (async () => {
      const found: WorkspaceEntry[] = []
      for await (const item of directory.values()) {
        signal?.throwIfAborted()
        found.push(item)
      }
      return found.sort((a,b) => b.name.length - a.name.length)
    })()
    entries.set(directory, pending)
    return pending
  }

  async function resolve(start: number, absolute: boolean) {
    let directory = root
    let offset = start
    const parts: string[] = []
    for (let depth = 0; depth < 32; depth++) {
      signal?.throwIfAborted()
      const entry = (await children(directory)).find(({name,kind}) => {
        const segment = source.slice(offset, offset + name.length)
        if (windows ? segment.toLowerCase() !== name.toLowerCase() : segment !== name) return false
        const end = offset + name.length
        return source[end] === '/' ? kind === 'directory'
          : !source[end] || /^[\s`*\]）)】》。，、：；！？,;!?"'”’]|^\.(?![a-z0-9_])/i.test(source.slice(end,end+2))
      })
      if (!entry) return
      parts.push(entry.name)
      offset += entry.name.length
      if (source[offset] !== '/') return {path:parts.join('/'), end:offset, folder:entry.kind === 'directory'}
      if (entry.kind !== 'directory') return
      directory = entry
      offset++
      if (absolute && (offset === source.length || /[\s`]/.test(source[offset]))) {
        return {path:parts.join('/'), end:offset-1, folder:true}
      }
    }
  }

  async function scan(prefix: string, absolute: boolean) {
    if (!prefix) return
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp('(?<![a-zA-Z0-9_.%:/-])' + escaped + '/', windows ? 'gi' : 'g')
    for (const match of source.matchAll(pattern)) {
      if (matches.size >= 50) break
      const item = await resolve(match.index + match[0].length,absolute)
      if (!item) continue
      const alias = source.slice(match.index,item.end)
      matches.set(alias, {workspace, path:item.path, alias, folder:item.folder, absolute})
    }
  }

  await scan(localPath,true)
  // Legacy replies need an absolute path to identify the workspace before accepting shortened paths.
  if (matches.size || replyWorkspace) await scan(root.name,false)
  return [...matches.values()]
}

export async function replyFolderFiles(root: WorkspaceDirectory, folder: ReplyWorkspacePath) {
  const directory = await workspaceSubdirectory(root,folder.path)
  if (!directory) throw Error('找不到文件夹')
  const files: WorkspaceFileReference[] = []
  for await (const entry of directory.values()) {
    if (entry.kind === 'file') files.push({workspace:folder.workspace,path:folder.path+'/'+entry.name})
  }
  const names = new Intl.Collator(undefined,{numeric:true,sensitivity:'base'})
  return files.sort((a,b)=>names.compare(a.path,b.path))
}
