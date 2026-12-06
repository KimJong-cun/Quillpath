import { compareFiles, inlineParts } from './compare.js'
import { changeCard, decisionLabel, element, updateReviewStatus } from './review-ui.js'
import beforeWord from './版式原稿.docx?url'
import afterWord from './版式建议稿.docx?url'
import './style.css'

const sampleButtons = [...document.querySelectorAll('[data-sample]')]
const filename = document.querySelector('#filename')
const status = document.querySelector('#status')
const content = document.querySelector('#content')
const resultPane = document.querySelector('#result')
const files = document.querySelector('#files')
const decisions = new Map()
let comparison
let generation = 0
let disposeWord

const textFile = (name, text) => new File([text], name, { type: 'text/plain' })
const codeBefore = [
  'export function filterNames(names: string[], query: string) {',
  '  const keyword = query.toLowerCase()',
  '  const results = names.filter(name => name.includes(keyword))',
  '  return results',
  '}',
  '',
].join('\n')
const codeAfter = [
  'export function filterNames(names: string[], query: string) {',
  '  const keyword = query.trim().toLowerCase()',
  '  const results = names.filter(name => name.includes(keyword))',
  '  if (!keyword) return []',
  '  return results',
  '}',
  '',
].join('\n')

async function fetchFile(url, name) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('无法加载 Word 样稿。')
  return new File([await response.blob()], name)
}

const samples = {
  word: () => Promise.all([fetchFile(beforeWord, '版式原稿.docx'), fetchFile(afterWord, '版式建议稿.docx')]),
  code: () => [textFile('filter.ts', codeBefore), textFile('filter.ts', codeAfter)],
  json: () => [
    textFile('settings.json', JSON.stringify({ timeout: 1500, retries: 1, locale: 'zh-CN' }, null, 2) + '\n'),
    textFile('settings.json', JSON.stringify({ timeout: 3000, retries: 2, locale: 'zh-CN' }, null, 2) + '\n'),
  ],
}

function row(kind, oldNumber, newNumber, text, parts, mode) {
  const node = element('div', `row row--${kind}`)
  const line = element('span', 'line', [
    oldNumber ? String(oldNumber) : '·',
    newNumber ? String(newNumber) : '·',
  ].join('  '))
  line.title = '原编号 / 新编号'
  const mark = element('span', 'sign', kind === 'add' ? '+' : kind === 'remove' ? '−' : '')
  mark.setAttribute('aria-hidden', 'true')
  const value = element(mode ? 'code' : 'span', 'value')
  if (!parts) {
    value.textContent = text || '\u00a0'
  } else {
    for (const part of parts) {
      if (kind === 'add' && part.removed || kind === 'remove' && part.added) continue
      value.append(part.added ? element('ins', '', part.value)
        : part.removed ? element('del', '', part.value) : document.createTextNode(part.value))
    }
    if (!value.textContent) value.textContent = '\u00a0'
  }
  node.append(line, mark, value)
  return node
}

function describe(change, word) {
  const kind = change.old.length && change.new.length ? '替换' : change.old.length ? '删除' : '新增'
  const from = change.old.length ? change.oldStart : change.newStart
  const to = from + (change.old.length || change.new.length) - 1
  return `${word ? '段落' : '行'} ${from}${from === to ? '' : `–${to}`} · ${kind}`
}

function changeRows(group, word) {
  const parts = group.old.length === group.new.length
    ? group.old.map((text, index) => inlineParts(text, group.new[index], word)) : []
  return [
    ...group.old.map((text, index) => row('remove', group.oldStart + index, null, text, parts[index], !word)),
    ...group.new.map((text, index) => row('add', null, group.newStart + index, text, parts[index], !word)),
  ]
}

function renderChange(group, index, word) {
  const { card, body, update } = changeCard(describe(group, word), (choice) => {
    if (choice) decisions.set(index, choice)
    else decisions.delete(index)
    resultPane.querySelector(`[data-index="${index}"]`).replaceWith(renderResultChange(group, index, word))
    update(choice)
    updateStatus()
    card.querySelector('button')?.focus()
  })
  body.append(...changeRows(group, word))
  return card
}

function renderContext(group, word, index, total) {
  const count = group.same.length
  const nodes = []
  const context = (offset) => row('context', group.oldStart + offset, group.newStart + offset, group.same[offset], null, !word)
  if (index !== 0) {
    for (let offset = 0; offset < Math.min(2, count); offset++) nodes.push(context(offset))
  }
  const endStart = index === total - 1 ? count : Math.max(nodes.length, count - 2)
  const skipped = endStart - nodes.length
  if (skipped > 0) {
    const gap = element('details', 'context-gap')
    gap.append(element('summary', 'muted', `${skipped} ${word ? '段' : '行'}相同内容`))
    const start = nodes.length
    gap.addEventListener('toggle', () => {
      if (gap.open && gap.childElementCount === 1) {
        for (let offset = start; offset < endStart; offset++) gap.append(context(offset))
      }
    })
    nodes.push(gap)
  }
  for (let offset = endStart; offset < count; offset++) nodes.push(context(offset))
  return nodes
}

function renderResultChange(group, index, word) {
  const choice = decisions.get(index) ?? 'pending'
  const rows = choice === 'reject' ? group.old : group.new
  const block = element('div', `result-change result--${choice}`)
  block.dataset.index = index
  const label = decisionLabel(choice)
  block.append(element('p', 'result-label', rows.length ? label : `${label}${choice === 'reject' ? '新增' : '删除'}`))
  for (const text of rows) block.append(element(word ? 'div' : 'code', 'result-line', text || '\u00a0'))
  return block
}

function updateStatus() {
  const changes = comparison.groups.filter((group) => !group.same).length
  updateReviewStatus(status, changes, decisions)
}

function render() {
  const { groups, word } = comparison
  updateStatus()
  if (groups.every((group) => group.same)) {
    content.replaceChildren(element('p', 'notice', '可比较的内容一致。'))
  } else {
    const list = element('div', 'review-list')
    list.append(...groups.flatMap((group, index) => group.same
      ? renderContext(group, word, index, groups.length) : [renderChange(group, index, word)]))
    content.replaceChildren(list)
  }
  const output = element('div', 'text-result')
  output.append(...groups.flatMap((group, index) => group.same
    ? group.same.map((text) => element(word ? 'div' : 'code', 'result-line', text || '\u00a0'))
    : [renderResultChange(group, index, word)]))
  if (!output.hasChildNodes()) output.append(element('p', 'notice', '没有内容。'))
  resultPane.replaceChildren(output)
}

async function load(sample, getFiles) {
  const current = ++generation
  disposeWord?.()
  disposeWord = undefined
  for (const button of sampleButtons) button.setAttribute('aria-pressed', String(button.dataset.sample === sample))
  filename.textContent = ''
  status.textContent = '正在比较…'
  content.replaceChildren()
  resultPane.replaceChildren()
  try {
    const [before, after] = await getFiles()
    const bothWord = [before, after].every((file) => /\.docx$/i.test(file.name))
    const wordModule = bothWord ? await import('./word-review.js') : null
    const result = wordModule ? await wordModule.loadWord(before, after) : await compareFiles(before, after)
    if (current !== generation) return
    comparison = result
    filename.textContent = before.name === after.name ? before.name : `${before.name} → ${after.name}`
    decisions.clear()
    if (wordModule) {
      disposeWord = wordModule.showWordReview(result, content, resultPane, status)
      return
    }
    render()
  } catch (error) {
    if (current === generation) status.textContent = error.message
  }
}

for (const button of sampleButtons) button.addEventListener('click', () => void load(button.dataset.sample, samples[button.dataset.sample]))
files.addEventListener('submit', (event) => {
  event.preventDefault()
  const data = new FormData(files)
  void load(null, () => [data.get('before'), data.get('after')])
})
void load('word', samples.word)
