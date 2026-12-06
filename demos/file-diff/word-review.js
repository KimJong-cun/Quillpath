import { compareWord, renderWord, resolveWord } from './word-engine.js'
import { button, changeCard, decisionLabel, element as node, updateReviewStatus } from './review-ui.js'

const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

function documentPreview(html, title, marks = new Map()) {
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const csp = parsed.createElement('meta')
  csp.httpEquiv = 'Content-Security-Policy'
  csp.content = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
  parsed.head.prepend(csp)
  const style = parsed.createElement('style')
  const palette = getComputedStyle(document.documentElement)
  const added = palette.getPropertyValue('--diff-added').trim()
  const removed = palette.getPropertyValue('--diff-removed').trim()
  style.textContent = `
    body { box-sizing: border-box; margin: 12px; color: #182538; }
    table { max-width: 100%; }
    ins, .rev-row-ins > td, [data-review="accept"] { background: ${added} !important; }
    del, .rev-row-del > td, [data-review="reject"] { background: ${removed} !important; }
    [data-review="mixed"] { background: linear-gradient(90deg, ${added}, ${removed}) !important; }
  `
  parsed.head.append(style)
  markDocumentPreview(parsed, marks)
  const frame = node('iframe', 'word-preview')
  frame.title = title
  frame.setAttribute('sandbox', '')
  frame.srcdoc = '<!DOCTYPE html>' + parsed.documentElement.outerHTML
  return frame
}

export function markDocumentPreview(document, marks) {
  for (const [name, { choice, selector }] of marks) {
    const target = document.getElementById(name)?.closest(selector)
    if (target) target.dataset.review = target.dataset.review && target.dataset.review !== choice ? 'mixed' : choice
  }
}

function titleOf(change) {
  if (change.details.some((detail) => /分栏|页边距/u.test(detail))) return '页面布局'
  if (change.label === '新增' && change.addedText.trim() === '¶') return '段落 · 新增'
  return change.label
}

function wordChangeCard(change, decide) {
  const view = changeCard(titleOf(change), (choice) => decide(change.id, choice), change.supported)
  const { body } = view
  for (const detail of change.details) body.append(node('p', 'word-detail', detail))
  if (change.details.length === 0 && change.description) body.append(node('p', 'word-detail', change.description))
  for (const [kind, mark, text] of [['remove', '−', change.removedText], ['add', '+', change.addedText]]) {
    if (!text.trim()) continue
    const row = node('div', `row row--${kind} word-row`)
    const sign = node('span', 'sign', mark)
    sign.setAttribute('aria-hidden', 'true')
    row.append(sign, node('span', 'value', text))
    body.append(row)
  }
  if (!change.removedText && !change.addedText && change.text?.trim()) body.append(node('p', 'word-detail', change.text))
  return view
}

export async function loadWord(before, after) {
  const review = await compareWord(before, after)
  return { review, result: await reviewResult(review, new Map()) }
}

async function reviewResult(review, decisions) {
  const { bytes, previewBytes, marks } = await resolveWord(review, decisions)
  return { bytes, marks, html: await renderWord(previewBytes ?? bytes) }
}

export function showWordReview(data, left, right, status, onProgress, renderPreview = documentPreview) {
  const { review } = data
  const decisions = new Map()
  const cards = new Map()
  const queue = node('div', 'review-list')
  const commands = node('div', 'word-commands')
  const decisionsView = node('div', 'word-decisions')
  const preview = node('div', 'word-result-preview')
  let result = data.result
  let request = 0
  let pdfUrl

  const showHtml = () => {
    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
    pdfUrl = undefined
    const badges = []
    for (const change of review.changes) {
      const choice = decisions.get(change.id)
      if (!choice) continue
      badges.push(node('span', `word-badge result-label result--${choice}`, `${decisionLabel(choice)} · ${titleOf(change)}`))
    }
    decisionsView.replaceChildren(...badges)
    const panel = renderPreview(result.html, '审阅后的 Word 内容', result.marks)
    if (preview.firstChild !== panel) preview.replaceChildren(panel)
  }

  const updateStatus = () => {
    updateReviewStatus(status, review.changes.length, decisions)
    onProgress?.(decisions.size, review.changes.length)
  }

  const pageLink = button('Word 分页预览', async () => {
    const current = ++request
    pageLink.disabled = true
    preview.replaceChildren(node('p', 'notice', '正在用 Microsoft Word 生成分页预览…'))
    try {
      const response = await fetch('/word-preview.pdf', {
        method: 'POST',
        headers: { 'Content-Type': docxType },
        body: result.bytes,
      })
      if (!response.ok) throw new Error('无法生成分页预览，请确认已安装 Microsoft Word。')
      const pdf = await response.blob()
      if (current !== request || !preview.isConnected) return
      if (pdfUrl) URL.revokeObjectURL(pdfUrl)
      pdfUrl = URL.createObjectURL(pdf)
      const frame = node('iframe', 'word-preview word-preview--pdf')
      frame.title = 'Word 分页预览'
      frame.src = pdfUrl
      preview.replaceChildren(node('p', 'notice word-page-count', `Microsoft Word · ${response.headers.get('X-Word-Pages')} 页`), frame)
    } catch (error) {
      if (current === request && preview.isConnected) preview.replaceChildren(node('p', 'notice', error.message))
    } finally {
      if (current === request) pageLink.disabled = false
    }
  })
  const htmlLink = button('文档预览', () => {
    request++
    pageLink.disabled = false
    showHtml()
  })
  commands.append(htmlLink, pageLink)

  async function decide(id, choice) {
    const current = ++request
    const previous = decisions.get(id)
    if (choice) decisions.set(id, choice)
    else decisions.delete(id)
    for (const { card } of cards.values()) for (const control of card.querySelectorAll('button')) control.disabled = true
    htmlLink.disabled = pageLink.disabled = true
    try {
      const next = await reviewResult(review, decisions)
      if (current !== request || !preview.isConnected) return
      result = next
      showHtml()
      updateStatus()
    } catch (error) {
      if (previous) decisions.set(id, previous)
      else decisions.delete(id)
      if (preview.isConnected) {
        showHtml()
        status.textContent = `无法应用该改动。${error.message}`
      }
    } finally {
      if (current === request) {
        for (const [changeId, card] of cards) card.update(decisions.get(changeId))
        htmlLink.disabled = pageLink.disabled = false
        cards.get(id)?.card.querySelector('button')?.focus()
      }
    }
  }

  for (const change of review.changes) {
    const card = wordChangeCard(change, decide)
    cards.set(change.id, card)
    queue.append(card.card)
  }
  if (review.inputsHadRevisions) queue.prepend(node('p', 'notice', '源文件中已有修订，比较按其接受后的内容进行。'))
  if (cards.size === 0) queue.append(node('p', 'notice', '可比较的 Word 内容一致。'))
  const redline = node('details', 'word-redline')
  redline.append(node('summary', '', 'Word 差异预览'), renderPreview(review.html, '带结构的 Word 差异'))
  left.replaceChildren(redline, queue)
  right.replaceChildren(commands, decisionsView, preview)
  showHtml()
  updateStatus()
  return () => {
    request++
    if (pdfUrl) URL.revokeObjectURL(pdfUrl)
  }
}
