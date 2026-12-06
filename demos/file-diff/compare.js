import { diffArrays, diffWordsWithSpace } from 'diff'
import JSZip from 'jszip'

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const maxBytes = 5 * 1024 * 1024
const maxXmlChars = 2 * 1024 * 1024
const maxRows = 6000
const unsupported = '此演示支持 .docx 和文本文件。'
const wordFile = (file) => /\.docx$/i.test(file.name)

export function nearestParagraph(element) {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.localName === 'p' && parent.namespaceURI === wordNamespace) return parent
  }
}

export async function openWord(bytes) {
  const zip = await JSZip.loadAsync(bytes)
  const part = zip.file('word/document.xml')
  if (!part) throw new Error('找不到 Word 正文。')
  const xml = await part.async('string')
  if (xml.length > maxXmlChars) throw new Error('Word 正文超过演示的处理上限。')
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const body = document.getElementsByTagNameNS(wordNamespace, 'body')[0]
  if (!body || document.querySelector('parsererror')) throw new Error('无法解析 Word 正文。')
  return {zip, document, body, paragraphs: Array.from(body.getElementsByTagNameNS(wordNamespace, 'p'))}
}

export function paragraphText(paragraph) {
  return Array.from(paragraph.getElementsByTagNameNS(wordNamespace, '*'))
    .filter((element) => nearestParagraph(element) === paragraph)
    .map((element) => {
      if (element.localName === 'br' || element.localName === 'cr') return '\n'
      if (element.localName === 'tab') return '\t'
      return element.localName === 't' ? element.textContent : ''
    }).join('')
}

async function readWord(bytes) {
  return (await openWord(bytes)).paragraphs.map(paragraphText)
}

export function decodeText(bytes) {
  const prefix = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength))
  const encoding = prefix[0] === 255 && prefix[1] === 254 ? 'utf-16le'
    : prefix[0] === 254 && prefix[1] === 255 ? 'utf-16be' : 'utf-8'
  let text
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error(`无法按 UTF-8 或带 BOM 的 UTF-16 读取。${unsupported}`)
  }
  if (/[\u0000-\u0008\u000e-\u001f]/u.test(text)) throw new Error(unsupported)
  return text
}

function readText(bytes) {
  const text = decodeText(bytes)
  return text ? text.replace(/\r\n?/g, '\n').split('\n') : []
}

export async function compareFiles(before, after) {
  const word = wordFile(before)
  if (word !== wordFile(after)) throw new Error('请用两份 Word 或两份文本文件对比。')
  if (Math.max(before.size, after.size) > maxBytes) throw new Error('演示支持最大 5 MiB 的文件。')
  const read = word ? readWord : readText
  const [oldRows, newRows] = await Promise.all([before, after].map(async (file) => read(await file.arrayBuffer())))
  if (Math.max(oldRows.length, newRows.length) > maxRows) throw new Error('文件行数超过演示的处理上限。')
  const parts = diffArrays(oldRows, newRows, { maxEditLength: 2500, timeout: 1200 })
  if (!parts) throw new Error('差异过多，请用较短的文件试用。')

  const groups = []
  let oldStart = 1
  let newStart = 1
  for (const part of parts) {
    if (!part.added && !part.removed) {
      groups.push({ same: part.value, oldStart, newStart })
      oldStart += part.value.length
      newStart += part.value.length
      continue
    }
    let change = groups.at(-1)
    if (!change || change.same) {
      change = { old: [], new: [], oldStart, newStart }
      groups.push(change)
    }
    if (part.removed) {
      change.old.push(...part.value)
      oldStart += part.value.length
    } else {
      change.new.push(...part.value)
      newStart += part.value.length
    }
  }
  return { groups, word }
}

export function inlineParts(before, after, word) {
  if (before === undefined || after === undefined) return null
  if (before.length + after.length > 8000) return null
  if (!word) return diffWordsWithSpace(before, after, { timeout: 60 })

  const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
  const words = (text) => Array.from(segmenter.segment(text), ({ segment }) => segment)
  const parts = diffArrays(words(before), words(after), { timeout: 60 })
  return parts?.map(({ added, removed, value }) => ({ added, removed, value: value.join('') }))
}
