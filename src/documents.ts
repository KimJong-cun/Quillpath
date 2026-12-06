import JSZip from 'jszip'
import {compareFiles, decodeText, openWord, paragraphText} from '../demos/file-diff/compare.js'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const documentPath = 'word/document.xml'
const wordType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const fileLimit = 5 * 1024 * 1024
const contentLimit = 64 * 1024
const invalidText = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u

export type DocumentProposal = {before: File, after: File, id?: string, replyIndex?: number}
export type DocumentSource = {workspace: string, path: string}
export type DocumentWork = {file?: File, source?: DocumentSource, proposal?: DocumentProposal}
export type DocumentDraft = DocumentWork & {previous?: File, other?: DocumentWork[]}
export type DocumentAccess = {
  read(): DocumentDraft | undefined
  commit(expected: DocumentDraft | undefined, next: DocumentDraft): void
}

export function activateDocument(draft: DocumentDraft | undefined, target: DocumentWork): DocumentDraft {
  const {previous, other, ...current} = draft ?? {}
  const remaining = (other ?? []).filter(work => work !== target)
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

export async function describeDocument(file: File) {
  const bytes = await readBytes(file)
  if (format(file.name) === 'md') {
    const text = decodeText(bytes)
    if (text.length > contentLimit) throw Error('Markdown 正文超过 64 Ki 字符')
    return JSON.stringify({name: file.name, format: 'markdown', text})
  }
  const {paragraphs} = await openWord(bytes)
  const rows = paragraphs.map((paragraph, index) => {
    const style = paragraph.getElementsByTagNameNS(wordNamespace, 'pStyle')[0]?.getAttributeNS(wordNamespace, 'val')
    return {paragraph: index + 1, style: style ?? undefined, text: paragraphText(paragraph), editable: Boolean(textRuns(paragraph))}
  })
  const description = JSON.stringify({name: file.name, format: 'docx', paragraphs: rows})
  if (description.length > contentLimit || rows.length > 6000) throw Error('Word 正文超过读取上限')
  return description
}

function blankWordZip() {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file(documentPath, '<w:document xmlns:w="' + wordNamespace + '"><w:body><w:sectPr/></w:body></w:document>')
  return zip
}

function isWord(element: Element, ...names: string[]) {
  return element.namespaceURI === wordNamespace && names.includes(element.localName)
}

function textRuns(paragraph: Element): Element[] | undefined {
  const runs = Array.from(paragraph.children).filter(child => !isWord(child, 'pPr'))
  if (runs.some(run => !isWord(run, 'r') || Array.from(run.children).some(child => !isWord(child, 'rPr', 't', 'tab', 'cr') &&
    !(isWord(child, 'br') && !child.hasAttributeNS(wordNamespace, 'type'))))) return
  return runs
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
      if (paragraphText(paragraph) === item.text) continue
      const runs = textRuns(paragraph)
      if (!runs) throw Error('第 ' + index + ' 段含复杂结构，暂时无法替换')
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
    if (typeof name !== 'string' || name.length > 150 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || name !== name.trim()) {
      throw Error('请给出以 .docx 或 .md 结尾的文件名')
    }
    before = format(name) === 'docx'
      ? new File([await blankWordZip().generateAsync({type: 'arraybuffer'})], name, {type: wordType})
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
