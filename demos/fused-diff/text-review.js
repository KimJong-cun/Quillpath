import { inlineParts } from '../file-diff/compare.js'
import { changeCard, decisionLabel, element, updateReviewStatus } from '../file-diff/review-ui.js'

function sourceRow(kind, number, text, parts) {
  const row = element('div', `row row--${kind} text-row`)
  const sign = element('span', 'sign', kind === 'remove' ? '−' : '+')
  sign.setAttribute('aria-hidden', 'true')
  const code = element('code', 'value')
  if (!parts) code.textContent = text || '\u00a0'
  else {
    for (const part of parts) {
      if ((kind === 'remove' && part.added) || (kind === 'add' && part.removed)) continue
      code.append(part.added ? element('ins', '', part.value) : part.removed
        ? element('del', '', part.value) : document.createTextNode(part.value))
    }
  }
  row.append(element('span', 'line', number), sign, code)
  return row
}

export function showTextReview({ groups, word }, left, right, status, onProgress) {
  const decisions = new Map()
  const list = element('div', 'review-list')
  const output = element('div', 'text-result')
  const count = groups.filter((group) => !group.same).length
  const updateProgress = () => {
    if (onProgress) {
      updateReviewStatus(status, count, decisions)
      onProgress(decisions.size, count)
    } else status.textContent = `${count} 处改动`
  }
  const outputLine = (text) => element('code', 'result-line', text || '\u00a0')

  groups.forEach((group, index) => {
    if (group.same) {
      output.append(...group.same.map(outputLine))
      return
    }
    const start = group.old.length ? group.oldStart : group.newStart
    const end = start + (group.old.length || group.new.length) - 1
    const kind = group.old.length && group.new.length ? '替换' : group.old.length ? '删除' : '新增'
    const result = element('div')
    const renderResult = (choice = 'pending') => {
      const lines = choice === 'reject' ? group.old : group.new
      const label = decisionLabel(choice) + (lines.length ? '' : choice === 'reject' ? '新增' : '删除')
      result.className = `result-change result--${choice}`
      result.replaceChildren(element('p', 'result-label', label), ...lines.map(outputLine))
    }
    const { card, body, update } = changeCard(`${word ? '段落' : '行'} ${start}${end === start ? '' : `–${end}`} · ${kind}`, (choice) => {
      if (choice) decisions.set(index, choice)
      else decisions.delete(index)
      update(choice)
      renderResult(choice ?? undefined)
      updateProgress()
      card.querySelector('button')?.focus()
    })
    if (!onProgress) card.querySelector('.actions').remove()
    const parts = group.old.map((text, offset) =>
      offset < group.new.length ? inlineParts(text, group.new[offset], word) : undefined)
    body.append(...group.old.map((text, offset) => sourceRow('remove', group.oldStart + offset, text, parts[offset])),
      ...group.new.map((text, offset) => sourceRow('add', group.newStart + offset, text, parts[offset])))
    list.append(card)
    renderResult()
    output.append(result)
  })
  if (!count) list.append(element('p', 'notice', '可比较的内容一致。'))
  left.replaceChildren(list)
  right.replaceChildren(output)
  updateProgress()
}
