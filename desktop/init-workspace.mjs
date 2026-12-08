import {lstat, mkdir, opendir, realpath, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {importWorkspaceItems, isWorkspaceImportKind} from './workspace-import.mjs'

const categories = new Map([
  ['交付文档', '存放已确认交付的 Word、Markdown、PDF 和交付清单。待审稿可继续在 EIagent 的任务中迭代。'],
  ['代码', '存放独立脚本、示例代码和新建项目。已有项目可继续在原目录维护。'],
  ['模板', '存放可复用的 Word 和 Markdown 模板。用模板生成的正式成稿请放到「交付文档」。'],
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
