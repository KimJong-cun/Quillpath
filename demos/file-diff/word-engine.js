import { convertDocxToHtml } from 'docxodus/core'
import { initEngine } from '../docx-diff/source/src/engine/docxodus.ts'
import { runCompare } from '../docx-diff/source/src/engine/pipeline.ts'
import { exportDocx } from '../docx-diff/source/src/engine/exportDocx.ts'
import { analyzeComparison } from '../docx-diff/source/src/model/analyze.ts'
import { ElementIndex, parseConstituentKey, readPart, unzipDocx, writePart, W_NS, zipDocx } from '../docx-diff/source/src/engine/ooxml.ts'

const maxBytes = 5 * 1024 * 1024
const labels = {
  inserted: '新增', deleted: '删除', replaced: '替换', formatting: '格式',
  moved: '移动', paragraph: '段落',
}
let initialized

const directChild = (element, name) =>
  Array.from(element?.childNodes ?? []).find((child) => child.namespaceURI === W_NS && child.localName === name)
const attribute = (element, name) => element?.getAttributeNS(W_NS, name) || undefined
const points = (value) => `${Number(value) / 2} 磅`
const width = (value) => `${Math.round(Number(value) / 1440 * 2.54 * 100) / 100} cm`
const columns = (value) => `${value} 栏`
const twips = (value) => `${Number(value) / 20} 磅`
const descendants = (element, name) => Array.from(element?.getElementsByTagNameNS(W_NS, name) ?? [])
const ancestor = (element, name) => {
  for (let candidate = element; candidate?.nodeType === 1; candidate = candidate.parentNode) {
    if (candidate.namespaceURI === W_NS && candidate.localName === name) return candidate
  }
}

function describeProperties(current, previous) {
  const fields = [
    ['sz', 'val', '字号', points], ['b', 'val', '加粗', (value) => ['false', '0', 'off'].includes(value) ? '关闭' : '开启'],
    ['jc', 'val', '对齐', (value) => ({ left: '左对齐', right: '右对齐', center: '居中', both: '两端对齐' })[value] ?? value],
    ['cols', 'num', '分栏', columns], ['pgMar', 'left', '左页边距', width], ['pgMar', 'right', '右页边距', width],
    ['pgMar', 'top', '上页边距', width], ['pgMar', 'bottom', '下页边距', width],
    ['gridSpan', 'val', '跨列数', (value) => value],
  ]
  const details = fields.flatMap(([name, key, label, format]) => {
    const valueOf = (parent) => {
      const child = directChild(parent, name)
      return attribute(child, key) ?? (name === 'cols' ? '1' : name === 'b' ? (child ? 'on' : 'off') : undefined)
    }
    const before = valueOf(previous)
    const after = valueOf(current)
    if (before === after) return []
    return [`${label} ${before === undefined ? '继承样式' : format(before)} → ${after === undefined ? '继承样式' : format(after)}`]
  })
  const compare = (label, valueOf) => {
    const before = valueOf(previous)
    const after = valueOf(current)
    if (before && after && before !== after) details.push(`${label} ${before} → ${after}`)
  }
  compare('表格列宽', (element) =>
    descendants(element, 'gridCol').map((column) => twips(attribute(column, 'w'))).join('、'))
  compare('单元格宽度', (element) => {
    const cell = directChild(element, 'tcW')
    const value = attribute(cell, 'w')
    switch (attribute(cell, 'type')) {
      case 'dxa': return value && twips(value)
      case 'pct': return value && (value.endsWith('%') ? value : `${Number(value) / 50}%`)
      case 'auto': return '自动'
    }
  })
  return details
}

function revisionDetails(redline, revisions) {
  const archive = unzipDocx(redline)
  const indices = new Map()
  return new Map(revisions.map((revision) => {
    if (!indices.has(revision.partUri)) {
      const part = readPart(archive, revision.partUri)
      if (part) indices.set(revision.partUri, new ElementIndex(part))
    }
    const index = indices.get(revision.partUri)
    const elements = revision.constituentKeys.map((key) => index?.find(parseConstituentKey(key))).filter(Boolean)
    const format = revision.type === 'format' ? elements.flatMap((element) => {
      const current = element.parentNode
      return describeProperties(current, directChild(element, current.localName))
    }) : []
    const pageBreak = elements.some((element) => descendants(element, 'br').some((lineBreak) => attribute(lineBreak, 'type') === 'page'))
    return [revision.id, { format, pageBreak, inTable: elements.some((element) => ancestor(element, 'tbl')) }]
  }))
}

export async function compareWord(before, after) {
  if (Math.max(before.size, after.size) > maxBytes) throw new Error('演示支持最大 5 MiB 的 Word 文件。')
  initialized ??= initEngine(window.location.href)
  await initialized
  const inputs = await Promise.all([before, after].map(async (file) => new Uint8Array(await file.arrayBuffer())))
  const result = await runCompare(...inputs)
  const analysis = analyzeComparison(result)
  const details = revisionDetails(result.redline, result.revisions)
  const revisions = new Map(result.revisions.map((revision) => [revision.id, revision]))
  const changes = analysis.items.map((item) => {
    const metadata = item.revisionIds.map((id) => details.get(id))
    const inTable = item.location.scope === 'table' || metadata.some((detail) => detail.inTable)
    const label = metadata.some((detail) => detail.pageBreak) ? '分页符' : inTable ? '表格' : ''
    return {
      ...item,
      label: [label, labels[item.kind]].filter(Boolean).join(' · '),
      details: [...new Set(metadata.flatMap((detail) => detail.format))],
      supported: item.revisionIds.every((id) => revisions.get(id)?.resolutionStatus === 'supported'),
    }
  })
  return { ...result, changes }
}

export function renderWord(bytes) {
  return convertDocxToHtml(bytes, { renderFootnotesAndEndnotes: true, renderHeadersAndFooters: true })
}

export async function resolveWord(review, decisions) {
  const revisions = new Map(review.revisions.map(({ id }) => [id, 'accept']))
  const markedRevisions = new Map()
  for (const item of review.changes) {
    const choice = decisions.get(item.id)
    if (choice) {
      for (const id of item.revisionIds) {
        revisions.set(id, choice)
        markedRevisions.set(id, choice)
      }
    }
  }
  if (!decisions.size) return { bytes: await exportDocx(review.redline, review.revisions, revisions), marks: new Map() }

  // Content-dependent HTML anchors are recalculated after resolving the revisions.
  // Keep the preview position with temporary Word bookmarks next to the revision markup.
  const files = unzipDocx(review.redline)
  const marks = new Map()
  const bookmarkIds = new Map()
  const parts = Map.groupBy(review.revisions.filter(({ id }) => markedRevisions.has(id)), ({ partUri }) => partUri)
  for (const [part, partRevisions] of parts) {
    const document = readPart(files, part)
    if (!document) continue
    const index = new ElementIndex(document)
    const existing = descendants(document, 'bookmarkStart')
    const names = new Set(existing.map((element) => attribute(element, 'name')))
    const usedIds = [...existing, ...descendants(document, 'bookmarkEnd')].map((element) => Number(attribute(element, 'id')))
    let id = usedIds.filter(Number.isFinite).reduce((max, value) => Math.max(max, value), -1)
    for (const revision of partRevisions) {
      const choice = markedRevisions.get(revision.id)
      const targets = new Map()
      for (const key of revision.constituentKeys) {
        const element = index.find(parseConstituentKey(key))
        if (!element) continue
        const container = ancestor(element, 'p') ?? ancestor(element, 'tc') ?? ancestor(element, 'tr') ?? ancestor(element, 'tbl')
        if (!container) continue
        const paragraph = container.localName === 'p' ? container : descendants(container, 'p')[0]
        if (!paragraph) continue
        const selector = container.localName === 'tbl' ? 'table'
          : container.localName === 'tr' ? 'tr'
          : ancestor(paragraph, 'tc') ? 'td, th' : 'p, h1, h2, h3, h4, h5, h6'
        targets.set(paragraph, selector)
      }
      for (const [paragraph, selector] of targets) {
        let name
        do name = `EiReview${++id}`
        while (names.has(name) || marks.has(name))
        const property = directChild(paragraph, 'pPr')
        const position = property ? property.nextSibling : paragraph.firstChild
        for (const kind of ['bookmarkStart', 'bookmarkEnd']) {
          const marker = document.createElementNS(W_NS, `w:${kind}`)
          marker.setAttributeNS(W_NS, 'w:id', String(id))
          if (kind === 'bookmarkStart') marker.setAttributeNS(W_NS, 'w:name', name)
          paragraph.insertBefore(marker, position)
        }
        marks.set(name, { choice, selector })
        if (!bookmarkIds.has(part)) bookmarkIds.set(part, new Set())
        bookmarkIds.get(part).add(String(id))
      }
    }
    if (bookmarkIds.has(part)) writePart(files, part, document)
  }
  const previewBytes = await exportDocx(zipDocx(files), review.revisions, revisions)
  const clean = unzipDocx(previewBytes)
  for (const [part, ids] of bookmarkIds) {
    const document = readPart(clean, part)
    if (!document) continue
    for (const kind of ['bookmarkStart', 'bookmarkEnd']) {
      for (const marker of descendants(document, kind)) {
        if (ids.has(attribute(marker, 'id'))) marker.parentNode.removeChild(marker)
      }
    }
    writePart(clean, part, document)
  }
  return { bytes: zipDocx(clean), previewBytes, marks }
}
