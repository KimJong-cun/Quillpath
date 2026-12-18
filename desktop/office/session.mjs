import {randomUUID} from 'node:crypto'
import {constants} from 'node:fs'
import {copyFile, mkdtemp, realpath, rm, stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {runPpt} from './ppt.mjs'
import {runExcel} from './excel.mjs'
import {packagedRuntime} from '../runtime-paths.mjs'
import {publishDelivery, validWorkspaceName} from '../workspace-paths.mjs'

const defaultRuntime = fileURLToPath(new URL('../../.office-runtime/', import.meta.url))
const operations = new Set(['ppt_read', 'ppt_create', 'ppt_edit', 'excel_read', 'excel_edit'])
const limit = 32 * 1024 * 1024

function outputName(name, extension) {
  if (!validWorkspaceName(name) || name.length > 120 || !name.toLowerCase().endsWith(extension)
    || name.length <= extension.length || name !== name.trim()) throw Error(`请输入交付文档目录的新 ${extension} 文件名`)
  return name
}

async function resolveInput(root, source, extension) {
  if (typeof source !== 'string' || !source.toLowerCase().endsWith(extension)) throw Error(`请选择工作区内的 ${extension} 文件`)
  const parts = source.split(/[/\\]/)
  if (parts.some(part => !part || part === '.' || part === '..' || /[:\x00]/.test(part))) throw Error('请输入有效的工作区相对路径')
  const target = await realpath(path.join(root, ...parts))
  const relative = path.relative(root, target)
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('文件不在工作区内')
  const info = await stat(target)
  if (!info.isFile() || info.size > limit) throw Error('请选择不超过 32 MiB 的普通文件')
  return target
}

export function officeSession(runtime = process.env.EIAGENT_OFFICE_RUNTIME || packagedRuntime || defaultRuntime) {
  const drafts = new Map()
  const running = new Map()
  const readDraft = (root, task, id) => {
    const draft = drafts.get(id)
    if (!draft || draft.root !== root || draft.task !== task) throw Error('待审文件不存在或不属于当前任务')
    return draft
  }

  return {
    async run(root, task, operation, args, request = randomUUID()) {
      if (!operations.has(operation) || !args || typeof args !== 'object' || Array.isArray(args)) throw Error('无效的 Office 工具调用')
      if (typeof task !== 'string' || !task || typeof request !== 'string' || running.has(request)) throw Error('无效的 Office 任务标识')
      if (drafts.size >= 50) throw Error('请先处理待审文件')
      const controller = new AbortController()
      const active = {root, task, controller}
      running.set(request, active)
      let directory
      let staged = false
      try {
        const excel = operation.startsWith('excel_')
        const extension = excel ? '.xlsx' : '.pptx'
        const reading = operation.endsWith('_read')
        const output = reading ? undefined : outputName(args.output, extension)
        if (args.delivery_folder !== undefined && !validWorkspaceName(args.delivery_folder)) throw Error('请提供有效的交付子目录名')
        const relative = args.delivery_folder ? args.delivery_folder + '/' + output : output
        if (args.source !== undefined && args.draft !== undefined) throw Error('请选择源文件或待审文件中的一个')
        const input = args.draft === undefined ? (args.source === undefined ? undefined : await resolveInput(root, args.source, extension))
          : readDraft(root, task, args.draft).file
        if (input && !input.toLowerCase().endsWith(extension)) throw Error('待审文件格式不匹配')
        if ((reading || operation === 'ppt_edit') && !input) throw Error('请指定源文件或待审文件编号')
        if (operation === 'ppt_create' && input) throw Error('已有演示请用 PowerPoint 修改工具')
        directory = await mkdtemp(path.join(tmpdir(), 'eiagent-office-'))
        const source = input && path.join(directory, 'source' + extension)
        if (source) await copyFile(input, source)
        const result = excel ? await runExcel(operation, args, directory, source, controller.signal)
          : await runPpt(runtime, operation, args, directory, source, controller.signal)
        controller.signal.throwIfAborted()
        if (reading) return result
        const {file, changes} = result
        const info = await stat(file)
        if (!info.isFile() || !info.size || info.size > limit) throw Error('Office 导出文件无效或超过 32 MiB')
        const proposal = {id: randomUUID(), name: output, path: '交付文档/' + relative, changes}
        drafts.set(proposal.id, {root, task, directory, file, proposal})
        staged = true
        return {...result, file: undefined, proposal}
      } finally {
        running.delete(request)
        if (directory && !staged) await rm(directory, {recursive: true, force: true, maxRetries: 3}).catch(() => {})
      }
    },
    cancel(root, task, request) {
      const active = running.get(request)
      if (active?.root === root && active.task === task) active.controller.abort()
    },
    async list(root, task) {
      return Array.from(drafts.values()).filter(draft => draft.root === root && draft.task === task).map(({proposal}) => proposal)
    },
    presentationPath(root, task, id) {
      const draft = readDraft(root, task, id)
      if (!draft.file.endsWith('.pptx')) throw Error('待审文件不是 PowerPoint 演示')
      return draft.file
    },
    async preview(root, task, id) {
      const draft = readDraft(root, task, id)
      const directory = await mkdtemp(path.join(draft.directory, 'preview-'))
      const preview = path.join(directory, draft.proposal.name)
      await copyFile(draft.file, preview, constants.COPYFILE_EXCL)
      return preview
    },
    async decide(root, task, id, keep) {
      const draft = readDraft(root, task, id)
      if (draft.deciding || typeof keep !== 'boolean') throw Error('待审文件正在保存或决定无效')
      draft.deciding = true
      try {
        const saved = keep ? await publishDelivery(root, draft.proposal.path.slice('交付文档/'.length),
          temporary => copyFile(draft.file, temporary, constants.COPYFILE_EXCL)) : undefined
        drafts.delete(id)
        await rm(draft.directory, {recursive: true, force: true, maxRetries: 2}).catch(() => {})
        return saved
      } finally { draft.deciding = false }
    },
    async clearTemporary(include) {
      if([...running.values()].some(job=>include(job.root)))throw Error('请等待 Office 任务结束')
      for(const [id,draft] of drafts){
        if(!include(draft.root))continue
        if(draft.deciding)throw Error('请等待文件保存完成')
        await rm(draft.directory,{recursive:true,force:true,maxRetries:3})
        drafts.delete(id)
      }
    },
    async close() {
      running.forEach(({controller}) => controller.abort())
      await Promise.allSettled(Array.from(drafts.values(), ({directory}) => rm(directory, {recursive: true, force: true})))
      drafts.clear()
    },
  }
}
