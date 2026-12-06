import { compareFiles } from '../file-diff/compare.js'
import { button, element } from '../file-diff/review-ui.js'
import { showTextReview } from './text-review.js'
import '../file-diff/style.css'
import './style.css'

const fileList = document.querySelector('#file-list')
const fileReview = document.querySelector('#file-review')
const template = document.querySelector('#file-view')
const code = (normalize, emptyCheck) => [
  'export function filterNames(names: string[], query: string) {',
  `  const keyword = query${normalize}.toLowerCase()`,
  ...(emptyCheck ? ['  if (!keyword) return []'] : []),
  '  return names.filter(name => name.toLowerCase().includes(keyword))',
  '}',
].join('\n')
const settings = (timeout, retries) => JSON.stringify({ timeout, retries, locale: 'zh-CN' }, null, 2)
const samples = [
  { name: '实验报告.docx', type: 'Word' },
  { name: 'filter.ts', type: 'TypeScript', texts: [code('', false), code('.trim()', true)] },
  { name: 'settings.json', type: 'JSON', texts: [settings(1500, 1), settings(3000, 2)] },
]

const entries = samples.map((sample) => {
  const view = sample.type === 'Word' ? document.querySelector('#word-review') : template.content.firstElementChild.cloneNode(true)
  view.hidden = true
  if (sample.texts) view.querySelector('.file-name').textContent = sample.name
  const control = button(undefined, () => void select(entry), 'file-button')
  const progress = element('span', 'file-progress')
  control.append(element('strong', 'file-title', sample.name), element('span', 'file-type', sample.type), progress)
  const entry = { sample, view, control, progress, loaded: false, loading: false }
  fileList.append(control)
  fileReview.append(view)
  return entry
})

async function select(entry) {
  for (const item of entries) {
    item.view.hidden = item !== entry
    if (item === entry) item.control.setAttribute('aria-current', 'true')
    else item.control.removeAttribute('aria-current')
  }
  if (!entry.sample.texts || entry.loaded || entry.loading) return
  entry.loading = true
  const { sample, view, progress } = entry
  const left = view.querySelector('.review-content')
  const right = view.querySelector('.review-result')
  const status = view.querySelector('.file-status')
  status.textContent = '正在比较…'
  const updateProgress = (reviewed, total) => { progress.textContent = `${reviewed}/${total}` }
  try {
    const pair = sample.texts.map((text) => new File([text], sample.name, { type: 'text/plain' }))
    showTextReview(await compareFiles(...pair), left, right, status, updateProgress)
    entry.loaded = true
  } catch (error) {
    status.textContent = error.message
  } finally {
    entry.loading = false
  }
}

void select(entries[0])
