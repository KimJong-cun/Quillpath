import JSZip from 'jszip'
import {compareFiles, decodeText, openWord, paragraphText} from '../demos/file-diff/compare.js'
import {workspaceFile, workspaceIdentity, type WorkspaceDirectory, type WorkspaceFile} from './workspaceFiles'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const documentPath = 'word/document.xml'
const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const fileLimit = 5 * 1024 * 1024
const contentLimit = 64 * 1024
const invalidText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u

export type DocumentProposal = {paperInputs?:DocumentSource[],verifiedDraft?:string,before: File, after: File, id?: string, replyIndex?: number, destination?: DocumentSource}
export type DocumentSource = {workspace: string, path: string, revision?: string, delivery?: true}
export type DocumentWork = {file?: File, source?: DocumentSource, proposal?: DocumentProposal}
export type DocumentDraft = DocumentWork & {previous?: File, other?: DocumentWork[]}
export type DocumentAccess = {
  read(): DocumentDraft | undefined
  commit(expected: DocumentDraft | undefined, next: DocumentDraft): void
  observedSource?: DocumentSource
  selection?: {paragraph: number, text: string}
}

export function sameDocumentSource(left?: DocumentSource, right?: DocumentSource) {
  return Boolean(left && right && left.workspace === right.workspace && left.path === right.path)
}

export async function documentRevision(bytes: ArrayBuffer) {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function latestDocumentWork<T extends DocumentWork>(work: T, workspace?: WorkspaceDirectory): Promise<T> {
  const source = work.source
  if (!source) return work
  if (!workspace || workspaceIdentity(workspace) !== source.workspace) {
    throw Error('请切换到文档所属工作区后读取磁盘版本')
  }
  let disk: File | undefined
  try {
    disk = await workspaceFile(workspace, source.path, true)
  } catch {
    // The directory or file may have changed during the read.
  }
  if (!disk) throw Error(work.file ? '磁盘文件已移动、删除或无法读取：'+source.path : '未找到工作区文件：'+source.path)
  const revision = await documentRevision(await disk.arrayBuffer())
  if (work.file && source.revision === revision) return work
  // Older saved tasks did not record which disk revision produced their working copy.
  const file = work.file && !source.revision && disk.lastModified <= work.file.lastModified ? work.file : disk
  return {...work, file, source: {...source, revision}}
}

export function documentPreviewSource(work?: DocumentWork, workspace?: WorkspaceDirectory): WorkspaceFile | undefined {
  if (!work?.file) return undefined
  return {name: work.file.name, kind: 'file', async getFile() {
    return (await latestDocumentWork(work, workspace)).file!
  }}
}

export function activateDocument(draft: DocumentDraft | undefined, target: DocumentWork): DocumentDraft {
  const {previous, other, ...current} = draft ?? {}
  const remaining = (other ?? []).filter(work => !sameDocumentSource(work.source, target.source) && work !== target)
  if (current.source || current.proposal) remaining.push(current)
  return {...target, previous: current.file ?? previous, other: remaining}
}

function format(name: string) {
  if (/\.docx$/i.test(name)) return 'docx'
  if (/\.md$/i.test(name)) return 'md'
  throw Error('请选择 .docx 或 .md 文档')
}

async function readBytes(file: File) {
  if (file.size > fileLimit) throw Error('文档超过 5 MiB')
  return file.arrayBuffer()
}

function checkContent(text: unknown): asserts text is string {
  if (typeof text !== 'string' || text.length > contentLimit || invalidText.test(text)) {
    throw Error('正文必须是有效文本，且不超过 64 Ki 字符')
  }
}

export async function describeDocument(file: File, path?: string) {
  const bytes = await readBytes(file)
  if (format(file.name) === 'md') {
    const text = decodeText(bytes)
    if (text.length > contentLimit) throw Error('Markdown 正文超过 64 Ki 字符')
    return JSON.stringify({name: file.name, path, format: 'markdown', text})
  }
  const {paragraphs} = await openWord(bytes)
  const rows = paragraphs.map((paragraph, index) => {
    const style = paragraph.getElementsByTagNameNS(wordNamespace, 'pStyle')[0]?.getAttributeNS(wordNamespace, 'val')
    return {
      paragraph: index + 1, style: style ?? undefined, text: paragraphText(paragraph),
      editable: Boolean(uniformTextRuns(paragraph)), exactMatch: Boolean(exactTextSpans(paragraph)?.length),
      tableCell: isWordParent(paragraph, 'tc') || undefined,
    }
  })
  const description = JSON.stringify({name: file.name, path, format: 'docx', paragraphs: rows})
  if (description.length > contentLimit || rows.length > 6000) throw Error('Word 正文超过读取上限')
  return description
}

export async function blankWordDocument(name: string) {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file(documentPath, '<w:document xmlns:w="' + wordNamespace + '"><w:body><w:sectPr/></w:body></w:document>')
  return new File([await zip.generateAsync({type: 'arraybuffer'})], name, {type: wordType})
}

function isWord(element: Element, ...names: string[]) {
  return element.namespaceURI === wordNamespace && names.includes(element.localName)
}

function isWordParent(element: Element, name: string) {
  return Boolean(element.parentElement && isWord(element.parentElement, name))
}

function textRuns(paragraph: Element): Element[] | undefined {
  const runs = Array.from(paragraph.children).filter(child => !isWord(child, 'pPr'))
  if (runs.some(run => !isWord(run, 'r') || Array.from(run.children).some(child => !isWord(child, 'rPr', 't', 'tab', 'cr') &&
    !(isWord(child, 'br') && !child.hasAttributeNS(wordNamespace, 'type'))))) return
  return runs
}

function sameRunStyle(first: Element, second: Element) {
  const properties = (run: Element) => Array.from(run.children).find(child => isWord(child, 'rPr'))
  const a = properties(first), b = properties(second)
  return a === b || Boolean(a && b && a.isEqualNode(b))
}

function uniformTextRuns(paragraph: Element) {
  const runs = textRuns(paragraph)
  if (runs?.every(run => sameRunStyle(runs[0], run))) return runs
}

function exactTextSpans(paragraph: Element) {
  let offset = 0
  const spans: {node: Element, run: Element, start: number, end: number}[] = []
  const runs = Array.from(paragraph.children).filter(child => !isWord(child, 'pPr'))
    .flatMap(child => isWord(child, 'hyperlink') ? Array.from(child.children) : [child])
  for (const run of runs) {
    if (!isWord(run, 'r')) return
    for (const node of Array.from(run.children)) {
      if (isWord(node, 'rPr')) continue
      if (!isWord(node, 't', 'tab', 'br', 'cr')) return
      const end = offset + (isWord(node, 't') ? (node.textContent ?? '').length : 1)
      if (isWord(node, 't') && end > offset) spans.push({node, run, start: offset, end})
      offset = end
    }
  }
  return spans
}

function replaceExactText(paragraph: Element, match: string, replacement: string, index: number) {
  const source = paragraphText(paragraph)
  const start = source.indexOf(match)
  if (start === -1) throw Error('第 ' + index + ' 段未找到待替换原文，请重新读取')
  if (source.indexOf(match, start + 1) !== -1) throw Error('第 ' + index + ' 段的匹配不唯一，请提供更多上下文')
  if (match === replacement) return
  const end = start + match.length
  const spans = exactTextSpans(paragraph)?.filter(span => span.end > start && span.start < end)
  if (!spans?.length) throw Error('第 ' + index + ' 段含字段、图片或其他暂不支持精确编辑的结构')
  const first = spans[0]
  let covered = start
  for (const span of spans) {
    if (span.start > covered || span.run.parentElement !== first.run.parentElement || !sameRunStyle(first.run, span.run)) {
      throw Error('第 ' + index + ' 段的匹配跨越格式、链接或控制字符边界，请缩小修改范围')
    }
    covered = span.end
  }
  if (covered < end) throw Error('第 ' + index + ' 段的匹配跨越控制字符边界，请缩小修改范围')
  for (const span of spans) {
    const value = span.node.textContent ?? ''
    const prefix = span === first ? value.slice(0, start - span.start) + replacement : ''
    span.node.textContent = prefix + value.slice(Math.min(end, span.end) - span.start)
    span.node.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
  }
}

function setParagraph(paragraph: Element, runs: Element[], value: string) {
  const doc = paragraph.ownerDocument
  const create = (name: string) => doc.createElementNS(wordNamespace, 'w:' + name)
  const run = runs.find(item => Array.from(item.children).some(child => isWord(child, 't'))) ??
    runs[0] ?? paragraph.appendChild(create('r'))
  for (const existing of runs) {
    for (const child of Array.from(existing.children)) {
      if (!isWord(child, 'rPr')) child.remove()
    }
  }
  for (const part of value.split(/(\r\n|\r|\n|\t)/)) {
    if (!part) continue
    if (part === '\t') run.append(create('tab'))
    else if (/^[\r\n]/.test(part)) run.append(create('br'))
    else {
      const text = create('t')
      text.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve')
      text.textContent = part
      run.append(text)
    }
  }
}

async function writeWord(file: File, text: unknown, replacements: unknown) {
  const {zip, document, body, paragraphs} = await openWord(await readBytes(file))
  if (replacements !== undefined) {
    if (!Array.isArray(replacements) || replacements.length > 200) throw Error('每轮最多替换 200 个段落')
    const seen = new Set<number>()
    let length = 0
    for (const item of replacements) {
      const index = item?.paragraph
      if (!Number.isSafeInteger(index) || index < 1 || index > paragraphs.length || seen.has(index)) {
        throw Error('段落编号不存在或重复，请重新读取当前文档')
      }
      checkContent(item.text)
      length += item.text.length
      if (length > contentLimit) throw Error('替换内容超过 64 Ki 字符')
      seen.add(index)
      const paragraph = paragraphs[index - 1]
      if (item.match !== undefined) {
        checkContent(item.match)
        if (!item.match || /[\t\r\n]/.test(item.match + item.text)) throw Error('精确替换需要非空的行内原文，新文字不能含换行或制表符')
        replaceExactText(paragraph, item.match, item.text, index)
        continue
      }
      if (paragraphText(paragraph) === item.text) continue
      const runs = uniformTextRuns(paragraph)
      if (!runs) throw Error('第 ' + index + ' 段含混合格式或复杂结构，不能整段覆盖。请检查 exactMatch 并尝试精确替换')
      setParagraph(paragraph, runs, item.text)
    }
  }
  if (text !== undefined) {
    checkContent(text)
    if (text) {
      const section = Array.from(body.children).find(child => isWord(child, 'sectPr')) ?? null
      for (const line of text.split(/\r\n?|\n/)) {
        const paragraph = document.createElementNS(wordNamespace, 'w:p')
        setParagraph(paragraph, [], line)
        body.insertBefore(paragraph, section)
      }
    }
  }
  zip.file(documentPath, new XMLSerializer().serializeToString(document))
  return new File([await zip.generateAsync({type: 'arraybuffer', compression: 'DEFLATE'})], file.name, {type: wordType})
}

export async function proposeDocument(draft: DocumentDraft | undefined, args: Record<string, unknown>) {
  if (draft?.proposal) throw Error('请先审阅此文件的上一份建议。可以先切换到其他工作稿继续修改')
  const {name, text, replacements} = args
  let before = draft?.file
  if (before) {
    if (name !== undefined && name !== before.name) throw Error('请省略文件名以继续编辑当前工作稿')
  } else {
    if (typeof name !== 'string' || name.length > 150 || /[<>:"/\\|?*\x00-\x1f]|^(?:con|nul|aux|prn|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(name) || name !== name.trim()) {
      throw Error('请给出以 .docx 或 .md 结尾的文件名')
    }
    before = format(name) === 'docx'
      ? await blankWordDocument(name)
      : new File([], name, {type: 'text/markdown'})
  }
  let after: File
  if (format(before.name) === 'md') {
    if (replacements !== undefined) throw Error('Markdown 请通过 text 提交完整正文')
    checkContent(text)
    after = new File([text], before.name, {type: 'text/markdown'})
  } else {
    after = await writeWord(before, text, replacements)
  }
  await describeDocument(after)
  const comparison = await compareFiles(before, after)
  if (draft?.file && comparison.groups.every(group => 'same' in group) &&
    (comparison.word || await before.text() === await after.text())) throw Error('文档内容没有变化')
  return {before, after, id: crypto.randomUUID()}
}
