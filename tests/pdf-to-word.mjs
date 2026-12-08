import assert from 'node:assert/strict'
import {EventEmitter, once} from 'node:events'
import {modelProgress, registerPdfToWord, validatePdf} from '../desktop/pdf-to-word.mjs'

const bytes = text => new TextEncoder().encode(text).buffer
assert.equal(validatePdf(bytes('%PDF-1.7\n')), undefined)
assert.equal(validatePdf(bytes('not a pdf')), 'invalid')
assert.equal(validatePdf(new Uint8Array(51 * 1024 * 1024).buffer), 'too-large')
assert.equal(validatePdf('%PDF-1.7'), 'invalid')

const updates = []
const readModelLog = modelProgress(update => updates.push(update))
readModelLog('Downloading model.tar ...')
readModelLog('[===     ] 30.00%')
readModelLog('Extracting model.tar')
readModelLog('[=====   ] 50.00%')
assert.deepEqual(updates, [
  {stage: 'download', model: 'model.tar'},
  {stage: 'download', model: 'model.tar', percent: 30},
  {stage: 'prepare'},
])

const win = Object.assign(new EventEmitter(), {
  isDestroyed: () => false,
  close() { this.emit('closed') },
})
let handler
registerPdfToWord({handle: (_, invoke) => {handler = invoke}}, win, {}, () => {})
const conversion = handler({}, bytes('%PDF-1.7\n'), 'input.pdf')
const closed = once(win, 'closed')
let closePrevented = false
win.emit('close', {preventDefault: () => { closePrevented = true }})
assert.equal(closePrevented, true)
assert.deepEqual(await conversion, {canceled: true})
await closed

if (process.env.EIAGENT_TEST_OCR === '1') {
  const {execFileSync} = await import('node:child_process')
  const {mkdir, mkdtemp, readFile, rm} = await import('node:fs/promises')
  const {tmpdir} = await import('node:os')
  const {join, resolve} = await import('node:path')
  const {_electron} = await import('playwright')
  const {expect} = await import('playwright/test')
  const {default: Zip} = await import('jszip')
  const root = await mkdtemp(join(tmpdir(), 'eiagent-ocr-test-'))
  const workspace = join(root, 'workspace')
  const pdf = join(workspace, '中文扫描.pdf')
  const output = join(root, '中文识别.docx')
  const python = process.env.EIAGENT_OCR_PYTHON || resolve('.venv-ocr/Scripts/python.exe')
  let app
  try {
    await mkdir(workspace)
    execFileSync(python, ['-X', 'utf8', '-c', `
from PIL import Image, ImageDraw, ImageFont
import sys
font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 44)
pages = []
for line in ("第一页研究报告", "第二页试验结果"):
    image = Image.new("RGB", (900, 1200), "white")
    draw = ImageDraw.Draw(image)
    draw.text((90, 100), line, fill="black", font=font)
    if pages:
        for x in (90, 330, 570, 810):
            draw.line((x, 320, x, 680), fill="black", width=3)
        for y in (320, 440, 560, 680):
            draw.line((90, y, 810, y), fill="black", width=3)
        for row, values in enumerate((("Item", "Value", "Unit"), ("Speed", "35", "rpm"), ("Time", "20", "s"))):
            for col, value in enumerate(values):
                draw.text((110 + col * 240, 350 + row * 120), value, fill="black", font=font)
    pages.append(image)
pages[0].save(sys.argv[1], save_all=True, append_images=pages[1:], resolution=96)
`, pdf], {timeout: 20_000})
    const original = await readFile(pdf)
    app = await _electron.launch({args: ['desktop/main.mjs', '--user-data-dir=' + join(root, 'profile')], timeout: 20_000})
    await app.evaluate(({dialog}, {workspace, output}) => {
      dialog.showOpenDialog = async () => ({canceled: false, filePaths: [workspace]})
      dialog.showSaveDialog = async () => ({canceled: false, filePath: output})
    }, {workspace, output})
    const page = await app.firstWindow()
    await page.getByRole('button', {name: '更改工作空间'}).click()
    await page.locator('.tree').getByRole('button', {name: '中文扫描.pdf', exact: true}).click()
    await expect(page.getByLabel('PDF 第 1 页')).toHaveAttribute('data-ready', 'true')
    await expect(page.getByRole('link', {name: '下载 PDF'})).toHaveCount(0)
    await expect(page.getByRole('combobox', {name: '识别模式'})).toHaveCount(0)
    const started = performance.now()
    await page.getByRole('button', {name: '转为 Word'}).click()
    await expect(page.getByRole('progressbar', {name: '识别进度'})).toBeVisible({timeout: 120_000})
    const result = page.getByText('Word 文档已保存。').or(page.locator('.readerTools [role=alert]'))
    await expect(result).toBeVisible({timeout: 30 * 60 * 1000 + 30_000})
    assert.equal(await result.textContent(), 'Word 文档已保存。')
    const archive = await Zip.loadAsync(await readFile(output))
    const xml = await archive.file('word/document.xml').async('string')
    assert.match(xml, /第一页研究报告[\s\S]*第二页试验结果/)
    assert.match(xml, /<w:tbl>/)
    assert.match(xml, /<w:t[^>]*>Speed<\/w:t>/)
    assert.deepEqual(await readFile(pdf), original)
    console.log(`PDF OCR lightweight: ${((performance.now() - started) / 1000).toFixed(1)} s`)
  } finally {
    await app?.close()
    await rm(root, {recursive: true, force: true, maxRetries: 5})
  }
}
