import {lstat, mkdir, opendir, realpath, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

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
  const directory = process.argv[2]
  if (!directory || process.argv.length !== 3) {
    console.error('用法：node desktop/init-workspace.mjs "<工作空间目录>"')
    process.exitCode = 1
  } else {
    try {
      const created = await initializeWorkspace(await realpath(directory))
      console.log(created ? '已初始化工作空间目录和说明。' : '工作空间已有内容或已初始化。')
    } catch (error) {
      console.error('工作空间初始化失败：' + error.message)
      process.exitCode = 1
    }
  }
}
