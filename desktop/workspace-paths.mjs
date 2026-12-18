import {randomUUID} from 'node:crypto'
import {link, lstat, mkdir, readdir, realpath, rename, rm} from 'node:fs/promises'
import path from 'node:path'

export function validWorkspaceName(name) {
  return typeof name === 'string' && Boolean(name) && !/[<>:"/\\|?*\x00-\x1f]|[. ]$|^(?:con|nul|aux|prn|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name)
}

export async function checkNewOutputPaths(root, paths, allowed) {
  const outside = paths.map(filename => {
    if (typeof filename !== 'string') throw Error('请使用工作区相对路径')
    const parts = filename.split(/[\\/]/)
    if (!parts.every(validWorkspaceName)) throw Error('请使用有效的工作区相对路径')
    return parts
  }).filter(parts => parts.length === 1 || !allowed.includes(parts[0]))
  if (!outside.length) return
  const entries = await readdir(root, {withFileTypes: true})
  const directories = new Set(entries.filter(entry => entry.isDirectory()).map(entry => entry.name))
  if (!['参考资料', '交付文档'].every(name => directories.has(name))) return
  for (const parts of outside) {
    const existing = await lstat(path.join(root, ...parts)).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!existing?.isFile()) throw Error('请将新建文件放到工作区的「' + allowed.join('」或「') + '」目录：' + parts.join('/'))
  }
}

export async function ensureWorkspaceDirectory(root, parts) {
  let directory = root
  for (const part of parts) {
    if (!validWorkspaceName(part)) throw Error('请使用有效的工作区相对路径')
    directory = path.join(directory, part)
    await mkdir(directory).catch(error => {if (error.code !== 'EEXIST') throw error})
    if (!(await lstat(directory)).isDirectory()) throw Error('工作区目录不可用：' + part)
    const relative = path.relative(root, await realpath(directory))
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
      throw Error('目录位于工作区外')
    }
  }
  return directory
}

export async function publishDelivery(root, name, stage, check = () => {}, verify) {
  const parts = typeof name === 'string' ? name.split('/') : []
  if (!parts.length || (!verify && parts.length > 2) || !parts.every(validWorkspaceName)) throw Error('请提供有效的交付路径')
  const folders = ['交付文档', ...parts.slice(0,-1)]
  const directory = await ensureWorkspaceDirectory(root, folders)
  const folder = await lstat(directory)
  if (!folder.isDirectory()) throw Error('交付文档目录不可用')
  const target = path.join(directory, parts.at(-1))
  const temporary = path.join(directory, '.' + randomUUID() + '.tmp')
  try {
    await stage(temporary)
    if (verify) {
      const previous = await lstat(target)
      if (!previous.isFile()) throw Error('请选择普通文件')
      await verify(target)
      const currentFolder = await lstat(directory)
      if (!currentFolder.isDirectory() || currentFolder.dev !== folder.dev || currentFolder.ino !== folder.ino) {
        throw Error('交付文档目录已变化，请重新读取工作稿')
      }
      const current = await lstat(target)
      if (!current.isFile() || current.dev !== previous.dev || current.ino !== previous.ino ||
        current.size !== previous.size || current.mtimeMs !== previous.mtimeMs || current.ctimeMs !== previous.ctimeMs) {
        throw Error('磁盘文件已修改。请放弃这份旧建议，再基于最新文档生成建议。')
      }
      check()
      await rename(temporary, target)
    } else {
      check()
      await link(temporary, target).catch(error => {
        if (error.code === 'EEXIST') throw Error('交付文档中已有同名文件，请移走该文件或重新指定文件名')
        throw error
      })
    }
    return '交付文档/' + name
  } finally {
    await rm(temporary, {force: true}).catch(() => {})
  }
}
