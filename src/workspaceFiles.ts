export type WorkspaceFile = {kind: 'file', name: string, getFile: (bounded?: boolean) => Promise<File>}
export type WorkspaceFileReference = {workspace: string, path: string}
export type ProjectConfig={name:string,mode:'ei'|'journal'|'general'}
type ProjectInfo={config?:ProjectConfig,legacy?:string,graph?:unknown}
export type WorkspaceDirectory = ProjectInfo & {
  kind: 'directory', name: string, identity?: string, desktopId?: string, localPath?: string, values: () => AsyncIterable<WorkspaceEntry>
  readAgentCopy?: (path:string,bounded?:boolean)=>Promise<File>
  importItems?: (kind: WorkspaceImportKind, files?: File[]) => Promise<WorkspaceImportResult | null>
}
export type WorkspaceImportKind = 'mixed' | 'draft' | 'template' | 'reference' | 'library'
type WorkspaceImportResult = {imported: string[], skipped: {path: string, reason: string}[]}
export type WorkspaceEntry = WorkspaceFile | WorkspaceDirectory
export type DesktopWorkspace = ProjectInfo & {pending?:boolean,copy?:boolean,id: string, name: string, identity: string, localPath?: string}
type DesktopFile = {data: ArrayBuffer, type: string, lastModified: number}

export type AgentMemory = {kind:'project', text:string} |
  {kind:'summary', taskId:string, through:number, text:string}

export type DesktopWorkspaceBridge = {
  saveMemory?(id:string, entry?:AgentMemory):Promise<void>
  entryMenu?(id: string, parts: string[]): Promise<void>
  saveDocument(id: string, name: string, data: ArrayBuffer, expectedRevision?: string, ticket?:string): Promise<string>
  office?(id:string,task:string,action:'run'|'cancel'|'decide'|'preview',input:Record<string,unknown>):Promise<unknown>
  readPresentationDraft(id: string, task: string, proposal: string): Promise<DesktopFile>
  code(id:string,name:string,args:Record<string,unknown>,agent?:{id:string,run:string,task:string}):Promise<unknown>
  agent?(id:string,action:'stage'|'importCopy'|'capture'|'merge'|'toggle'|'compare'|'inspect'|'put'|'get'|'audit'|'experiment'|'public_data',input:object):Promise<unknown>
  onChanged(callback: (id: string, paths: string[] | null) => void): () => void
  configure?(id:string,input:ProjectConfig):Promise<DesktopWorkspace>
  graph?(id:string,graph:object):Promise<void>
  choose(): Promise<DesktopWorkspace | null>
  temporary?(task:string):Promise<DesktopWorkspace>
  clearTemporary?():Promise<string[]>
  restore(identity?:string): Promise<DesktopWorkspace | null>
  importItems(id: string, kind: WorkspaceImportKind, files?: File[]): Promise<WorkspaceImportResult | null>
  list(id: string, parts: string[]): Promise<{name: string, kind: WorkspaceEntry['kind']}[]>
  read(id: string, parts: string[], bounded?: boolean): Promise<DesktopFile>
  readAbsolute(path: string): Promise<DesktopFile>
}

function toFile(name: string, {data, type, lastModified}: DesktopFile) {
  return new File([data], name, {type, lastModified})
}

export function desktopDirectory(bridge: DesktopWorkspaceBridge, workspace: DesktopWorkspace): WorkspaceDirectory {
  function directory(name: string, parts: string[]): WorkspaceDirectory {
    return {kind: 'directory', name, async *values() {
      for (const entry of await bridge.list(workspace.id, parts)) {
        const path = [...parts, entry.name]
        if (entry.kind === 'directory') yield directory(entry.name, path)
        else yield {kind: 'file', name: entry.name, async getFile(bounded) {
          return toFile(entry.name, await bridge.read(workspace.id, path, bounded))
        }}
      }
    }}
  }
  return {...directory(workspace.name, []), config:workspace.config,legacy:workspace.legacy,graph:workspace.graph,identity: workspace.identity, desktopId:workspace.id, localPath:workspace.localPath,
    async readAgentCopy(path,bounded){
      if(!bridge.agent)throw Error('无法核验子任务副本')
      await bridge.agent(workspace.id,'inspect',{copy:path})
      const parts=path.split('/')
      return toFile(parts.at(-1)!,await bridge.read(workspace.id,parts,bounded))
    },
    importItems: (kind,files) => bridge.importItems(workspace.id, kind,files)}
}

const directoryIdentities = new WeakMap<WorkspaceDirectory, string>()
export function workspaceIdentity(directory: WorkspaceDirectory) {
  const identity = directory.identity ?? directoryIdentities.get(directory) ?? crypto.randomUUID()
  directoryIdentities.set(directory, identity)
  return identity
}

export function uploadedDirectory(files: File[]): WorkspaceDirectory {
  const root = new Map<string, WorkspaceEntry>()
  const directories = new Map<string, Map<string, WorkspaceEntry>>([['', root]])
  function makeDirectory(name: string, children: Map<string, WorkspaceEntry>): WorkspaceDirectory {
    return {kind: 'directory', name, async *values() {yield* children.values()}}
  }
  for (const file of files) {
    let path = ''
    let parent = root
    for (const name of file.webkitRelativePath.split('/').slice(1, -1)) {
      path += '/' + name
      let children = directories.get(path)
      if (!children) {
        children = new Map()
        directories.set(path, children)
        parent.set(name, makeDirectory(name, children))
      }
      parent = children
    }
    parent.set(file.name, {kind: 'file', name: file.name, async getFile() {return file}})
  }
  return makeDirectory(files[0].webkitRelativePath.split('/')[0], root)
}

const workspaceSections = ['参考资料', '文档底稿', '代码', '交付文档', '模板']

async function* workspaceEntries(directory: WorkspaceDirectory, prioritize: boolean) {
  if (!prioritize) {
    yield* directory.values()
    return
  }
  const sections = new Map<string, WorkspaceDirectory>()
  const other: WorkspaceEntry[] = []
  for await (const entry of directory.values()) {
    if (entry.kind === 'directory' && workspaceSections.includes(entry.name)) sections.set(entry.name, entry)
    else other.push(entry)
  }
  for (const name of workspaceSections) {
    const entry = sections.get(name)
    if (entry) yield entry
  }
  yield* other
}

export async function* workspacePaths(directory: WorkspaceDirectory, prefix = ''): AsyncGenerator<string> {
  for await (const entry of workspaceEntries(directory, !prefix)) {
    const path = prefix + entry.name
    if (entry.kind === 'directory') yield* workspacePaths(entry, path + '/')
    else yield path
  }
}

export function workspaceRelativePath(path: unknown): string {
  if (typeof path !== 'string') throw Error('请提供工作区相对路径')
  const relative = path.replace(/\\/g, '/').replace(/\/$/, '')
  if (relative.split('/').some(part => !part || part === '.' || part === '..' || /[:\x00-\x1f]/.test(part))) {
    throw Error('请提供工作区相对路径，且路径不能包含上级目录')
  }
  return relative
}

export async function workspaceSubdirectory(root: WorkspaceDirectory, path: string): Promise<WorkspaceDirectory | undefined> {
  let current = root
  for (const part of path.split('/')) {
    let child: WorkspaceDirectory | undefined
    for await (const entry of current.values()) {
      if (entry.name === part && entry.kind === 'directory') {
        child = entry
        break
      }
    }
    if (!child) return
    current = child
  }
  return current
}

export function isAbsoluteFilePath(path: string) {
  return /^\//.test(path) || /^[a-z]:[\\/]/i.test(path)
}

export async function localFile(path: string, workspace?: WorkspaceDirectory): Promise<File> {
  if (isAbsoluteFilePath(path)) {
    const bridge = window.eiagentDesktop?.workspace
    if (!bridge?.readAbsolute) throw Error('请在桌面版使用绝对路径读取文件')
    return toFile(path.split(/[\\/]/).at(-1)!, await bridge.readAbsolute(path))
  }
  if (!workspace) throw Error('请先选择工作空间，或提供本机文件的绝对路径')
  const file = await workspaceFile(workspace,workspaceRelativePath(path),true)
  if (!file) throw Error('未找到工作区文件：'+path)
  return file
}

export async function workspaceFile(directory: WorkspaceDirectory, path: string, bounded?: boolean): Promise<File | undefined> {
  return (await workspaceFileEntry(directory, path))?.getFile(bounded)
}

export async function workspaceFileEntry(directory: WorkspaceDirectory, path: string): Promise<WorkspaceFile | undefined> {
  // The file tree hides internal entries. Only manifested, verified copies are readable by path.
  if(directory.readAgentCopy&&path.startsWith('.eiagent/agents/')){
    return {kind:'file',name:path.split('/').at(-1)!,getFile:bounded=>directory.readAgentCopy!(path,bounded)}
  }
  const separator = path.indexOf('/')
  const name = separator < 0 ? path : path.slice(0, separator)
  for await (const entry of directory.values()) {
    if (entry.name !== name) continue
    if (separator < 0 && entry.kind === 'file') return entry
    if (separator >= 0 && entry.kind === 'directory') return workspaceFileEntry(entry, path.slice(separator + 1))
    break
  }
}
