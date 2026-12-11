import {constants} from 'node:fs'
import {copyFile, cp, lstat, mkdir, readdir, realpath, rm} from 'node:fs/promises'
import {basename, isAbsolute, join, relative, sep} from 'node:path'

const destinations = new Map([
  ['draft', ['文档底稿']],
  ['template', ['模板']],
  ['reference', ['参考资料']],
  ['library', ['代码', '开源库']],
])

export function isWorkspaceImportKind(kind) {
  return destinations.has(kind)
}

async function prepareDestination(root, parts) {
  let directory = root
  for (const part of parts) {
    directory = join(directory, part)
    try {
      await mkdir(directory)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      if (!(await lstat(directory)).isDirectory()) throw Error('导入目录不可用：' + part)
    }
  }
  return directory
}

async function copyLibrary(source, directory, name) {
  const target = join(directory, name)
  const fromSource = relative(await realpath(source), target)
  if (!fromSource || (!isAbsolute(fromSource) && fromSource !== '..' && !fromSource.startsWith('..' + sep))) {
    throw Error('请选择工作空间目标目录之外的开源库')
  }
  await mkdir(target)
  try {
    const options = {
      recursive: true, force: false, errorOnExist: true,
      filter: async entry => {
        if (['.git', 'node_modules'].includes(basename(entry))) return false
        const info = await lstat(entry)
        return info.isDirectory() || info.isFile()
      },
    }
    for (const entry of await readdir(source)) {
      await cp(join(source, entry), join(target, entry), options)
    }
  } catch (error) {
    const resolved = await realpath(target).catch(() => undefined)
    if (resolved && relative(directory, resolved) === name) {
      await rm(resolved, {recursive: true, force: true}).catch(() => {})
    }
    throw error
  }
}

export async function importWorkspaceItems(root, kind, sources) {
  const parts = destinations.get(kind)
  if (!parts) throw Error('请选择有效的导入类型')
  const result = {imported: [], skipped: []}
  if (!sources.length) return result
  const directory = await prepareDestination(root, parts)
  for (const source of sources) {
    const name = basename(source)
    const label = [...parts, name].join('/')
    try {
      const info = await lstat(source)
      if (kind === 'library') {
        if (!info.isDirectory()) throw Error('请选择本地开源库文件夹')
        await copyLibrary(source, directory, name)
      } else {
        if (!info.isFile()) throw Error('请选择普通文件')
        if (kind === 'template' && !/\.(docx|md|pptx|potx)$/i.test(name)) throw Error('模板支持 Word、Markdown 和 PowerPoint')
        await copyFile(source, join(directory, name), constants.COPYFILE_EXCL)
      }
      result.imported.push(label)
    } catch (error) {
      result.skipped.push({path: label, reason: error.code === 'EEXIST' ? '已存在' : error.message})
    }
  }
  return result
}
