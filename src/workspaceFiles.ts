export type WorkspaceFile = {kind: 'file', name: string, getFile: () => Promise<File>}
export type WorkspaceDirectory = {
  kind: 'directory', name: string, values: () => AsyncIterable<WorkspaceEntry>
}
type WorkspaceEntry = WorkspaceFile | WorkspaceDirectory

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

export async function* workspacePaths(directory: WorkspaceDirectory, prefix = ''): AsyncGenerator<string> {
  for await (const entry of directory.values()) {
    const path = prefix + entry.name
    if (entry.kind === 'directory') yield* workspacePaths(entry, path + '/')
    else yield path
  }
}

export async function workspaceFile(directory: WorkspaceDirectory, path: string): Promise<File | undefined> {
  const separator = path.indexOf('/')
  const name = separator < 0 ? path : path.slice(0, separator)
  for await (const entry of directory.values()) {
    if (entry.name !== name) continue
    if (separator < 0 && entry.kind === 'file') return entry.getFile()
    if (separator >= 0 && entry.kind === 'directory') return workspaceFile(entry, path.slice(separator + 1))
    break
  }
}
