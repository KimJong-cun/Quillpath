import {randomUUID} from 'node:crypto'
import {lstat, mkdir, opendir, realpath, rename, rm, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {importWorkspaceItems, isWorkspaceImportKind} from './workspace-import.mjs'

const categories = new Map([
  ['交付文档', '存放已确认交付的 Word、Markdown、PDF 和交付清单。待审稿可继续在 Quillpath 的任务中迭代。'],
  ['参考资料', '存放参考论文、项目资料和数据说明，供写作或分析时查阅。'],
])

const readme = 'README.md'

export async function initializeWorkspace(root) {
  const existing = []
  for await (const entry of await opendir(root)) {
    if (!entry.isDirectory() || !categories.has(entry.name)) return false
    existing.push(entry.name)
  }

  // A retry can complete a partially initialized layout before project files are added.
  for (const name of existing) {
    for await (const entry of await opendir(join(root, name))) {
      if (!entry.isFile() || entry.name !== readme) return false
    }
  }

  let created = false
  for (const [name, description] of categories) {
    const directory = join(root, name)
    try {
      await mkdir(directory)
    } catch (error) {
      if (error.code !== 'EEXIST' || !(await lstat(directory)).isDirectory()) throw error
    }
    try {
      await writeFile(join(directory, readme), `# ${name}\n\n${description}\n`, {encoding: 'utf8', flag: 'wx'})
      created = true
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  return created
}

// Keep Quillpath files separate from other tools that also use .agent.
export async function saveAgentMemory(root, entry) {
  let directory = root
  for (const name of ['.agent', 'eiagent']) {
    directory = join(directory, name)
    try {
      await mkdir(directory, {mode:0o700})
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    const info = await lstat(directory)
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== directory) {
      throw Error('Invalid memory directory')
    }
  }
  if (entry === undefined) return
  const {kind, text, taskId, through} = entry
  if (typeof text !== 'string' || !['project','summary'].includes(kind)) throw Error('Invalid memory')
  const summary = kind === 'summary'
  if (summary && (typeof taskId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(taskId) ||
    !Number.isSafeInteger(through) || through < 0 || !text.trim())) throw Error('Invalid summary')
  const target = join(directory, summary ? 'task-'+taskId+'.json' : 'project.json')
  const data = {version:1, kind, text, updatedAt:new Date().toISOString(),
    ...(summary ? {taskId, through} : {})}
  const temporary = join(directory, randomUUID()+'.tmp')
  try {
    await writeFile(temporary, JSON.stringify(data,null,2), {flag:'wx', mode:0o600, flush:true})
    await rename(temporary, target)
  } finally {
    await rm(temporary, {force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, ...options] = process.argv.slice(2)
  const imports = new Map()
  for (let i = 0; i < options.length; i += 2) {
    const flag = options[i]
    const source = options[i + 1]
    if (!flag.startsWith('--') || !isWorkspaceImportKind(flag.slice(2)) || !source || source.startsWith('--')) break
    const kind = flag.slice(2)
    const paths = imports.get(kind) ?? []
    paths.push(source)
    imports.set(kind, paths)
  }
  const supplied = Array.from(imports.values()).reduce((total, paths) => total + paths.length, 0)
  if (!directory || supplied * 2 !== options.length) {
    console.error('用法：node desktop/init-workspace.mjs "<工作空间目录>" [--draft "<文件>" | --template "<文件>" | --reference "<文件>" | --library "<目录>"] ...')
    process.exitCode = 1
  } else {
    try {
      const root = await realpath(directory)
      const created = await initializeWorkspace(root)
      console.log(created ? '已初始化工作空间目录和说明。' : '工作空间已有内容或已初始化。')
      for (const [kind, paths] of imports) {
        const result = await importWorkspaceItems(root, kind, paths)
        for (const file of result.imported) console.log('已导入 ' + file)
        for (const {path, reason} of result.skipped) console.error(path + '（' + reason + '）')
        if (result.skipped.length) process.exitCode = 1
      }
    } catch (error) {
      console.error('工作空间初始化失败：' + error.message)
      process.exitCode = 1
    }
  }
}
