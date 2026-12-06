import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { chromium, expect } from 'playwright/test'
import { build, preview } from 'vite'
import { wordPdfPlugin } from './word-pdf.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const verify = process.argv.includes('--verify')
const outDir = await mkdtemp(join(tmpdir(), 'ei-file-diff-'))
const config = {
  root,
  configFile: false,
  assetsInclude: ['**/*.docx'],
  build: { outDir, emptyOutDir: true, assetsInlineLimit: 0 },
  resolve: {
    alias: { 'docxodus/core': fileURLToPath(new URL('../docx-diff/source/node_modules/docxodus/dist/core.js', import.meta.url)) },
  },
  define: { __DOCXODUS_VERSION__: JSON.stringify('13.0.0') },
  plugins: [wordPdfPlugin()],
}
let server
try {
  await build(config)
  await cp(new URL('../docx-diff/source/node_modules/docxodus/dist/wasm/', import.meta.url), join(outDir, 'wasm'), {
    recursive: true,
    filter: (file) => !file.endsWith('.br'),
  })
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0 } })
  const { port } = server.httpServer.address()
  const url = `http://127.0.0.1:${port}/`
  const browser = await chromium.launch({ channel: 'msedge', headless: verify })
  try {
    const page = await browser.newPage({
      viewport: verify ? { width: 1360, height: 940 } : null,
    })
    await page.goto(url, { timeout: 30_000 })
    await expect(page.getByRole('status')).toContainText(/\d+ 处改动/, { timeout: 30_000 })
    if (verify) {
      await verifyReview(page)
    } else if (!page.isClosed()) {
      await page.waitForEvent('close', { timeout: 0 })
    }
  } finally {
    await browser.close()
  }
} finally {
  await server?.close()
  await rm(outDir, { recursive: true, force: true })
}

async function verifyReview(page) {
  const sampleUrl = new URL('./版式原稿.docx', import.meta.url)
  const original = await readFile(sampleUrl)
  const suggestionUrl = new URL('./版式建议稿.docx', import.meta.url)
  const suggestion = await readFile(suggestionUrl)
  const review = page.getByRole('region', { name: '差异审阅', exact: true })
  const result = page.getByRole('region', { name: '审阅结果', exact: true })
  await expect(review).toBeVisible()
  await expect(result).toBeVisible()
  assert.ok((await review.boundingBox()).x < (await result.boundingBox()).x)
  const wordCard = review.locator('.review-list > .change').first()
  await expect(wordCard.getByRole('button', { name: '接受' })).toBeVisible()
  const wordHeader = await wordCard.locator('.changebar').evaluate((node) => {
    const style = getComputedStyle(node)
    return { background: style.backgroundColor, padding: style.padding, height: style.minHeight }
  })
  await expect(review.locator('.word-redline')).not.toHaveAttribute('open', '')
  await review.getByText('Word 差异预览', { exact: true }).click()
  const redline = page.frameLocator('iframe[title="带结构的 Word 差异"]')
  const rendered = page.frameLocator('iframe[title="审阅后的 Word 内容"]')
  const table = review.getByRole('region', { name: /表格.*替换/ }).filter({ hasText: '87.5%' })
  const layout = review.getByRole('region', { name: '页面布局', exact: true })
  const formatting = review.getByRole('region', { name: '格式', exact: true }).filter({ hasText: '字号' })
  const pageBreak = review.getByRole('region', { name: '分页符 · 新增', exact: true })
  await expect(redline.getByRole('cell').filter({ hasText: '87.5%' })).toBeVisible()
  await review.getByText('Word 差异预览', { exact: true }).click()
  await expect(rendered.getByRole('cell', { name: '89.2%' })).toBeVisible()
  await expect(layout).toContainText('分栏 1 栏 → 2 栏')
  await expect(layout).toContainText('左页边距')
  await expect(review.getByRole('region', { name: '表格 · 格式' }).filter({ hasText: '表格列宽' })).toContainText('234 磅、234 磅 → 198 磅、198 磅')
  await expect(pageBreak).toBeVisible()
  await expect(formatting).toContainText('字号 11 磅 → 14 磅')
  await expect(formatting).toContainText('加粗 关闭 → 开启')
  await formatting.getByRole('button', { name: '接受' }).click()
  await expect(result.locator('.word-badge.result--accept')).toContainText('格式')
  await expect(rendered.locator('[data-review="accept"]').filter({ hasText: '本文对早期烟雾进行检测。' }).first()).toBeVisible()
  await table.getByRole('button', { name: '拒绝' }).click()
  await expect(rendered.getByRole('cell', { name: '87.5%' })).toBeVisible()
  await expect(rendered.getByRole('cell', { name: '89.2%' })).toHaveCount(0)
  await expect(result.locator('.word-badge.result--reject')).toContainText('表格')
  const rejectedCell = rendered.getByRole('cell', { name: '87.5%' }).and(rendered.locator('[data-review="reject"]'))
  await expect(rejectedCell).toBeVisible()
  const wordRejectedColor = await rejectedCell.evaluate((node) => getComputedStyle(node).backgroundColor)
  await page.screenshot({ path: fileURLToPath(new URL('Word版式效果.png', import.meta.url)), fullPage: true })
  await table.getByRole('button', { name: '撤销' }).click()
  await expect(rendered.getByRole('cell', { name: '89.2%' })).toBeVisible()
  await layout.getByRole('button', { name: '接受' }).click()
  await expect(layout.getByRole('button', { name: '撤销' })).toBeVisible()
  await pageBreak.getByRole('button', { name: '接受' }).click()
  const accepted = await verifyPdfPreview(page, result, 2)
  assert.match(accepted, /<w:cols\b[^>]*\bw:num="2"/)
  assert.match(accepted, /<w:pgMar\b[^>]*\bw:left="2160"/)
  assert.match(accepted, /<w:br\b[^>]*\bw:type="page"/)
  await layout.getByRole('button', { name: '撤销' }).click()
  await layout.getByRole('button', { name: '拒绝' }).click()
  await pageBreak.getByRole('button', { name: '撤销' }).click()
  await pageBreak.getByRole('button', { name: '拒绝' }).click()
  const rejected = await verifyPdfPreview(page, result, 1)
  assert.match(rejected, /<w:cols\b[^>]*\bw:num="1"/)
  assert.match(rejected, /<w:pgMar\b[^>]*\bw:left="1440"/)
  assert.doesNotMatch(rejected, /<w:br\b[^>]*\bw:type="page"/)

  await page.getByRole('button', { name: '代码', exact: true }).click()
  await expect(page.locator('#filename')).toHaveText('filter.ts')
  const codeCard = review.locator('.review-list > .change').first()
  await expect(codeCard.getByRole('button', { name: '接受' })).toBeVisible()
  const codeHeader = await codeCard.locator('.changebar').evaluate((node) => {
    const style = getComputedStyle(node)
    return { background: style.backgroundColor, padding: style.padding, height: style.minHeight }
  })
  assert.deepEqual(codeHeader, wordHeader)
  await codeCard.getByRole('button', { name: '拒绝' }).click()
  await expect(codeCard.locator('.decision')).toHaveText('已拒绝')
  await expect(result.locator('.result--reject .result-label')).toContainText('已拒绝')
  await expect(result.locator('.result--reject')).toHaveCSS('background-color', wordRejectedColor)
  await page.screenshot({ path: fileURLToPath(new URL('双栏效果.png', import.meta.url)), fullPage: true })
  await codeCard.getByRole('button', { name: '撤销' }).click()
  await expect(codeCard.getByRole('button', { name: '接受' })).toBeVisible()
  await expect(page.locator('.row ins').filter({ hasText: 'trim' })).toBeVisible()
  await expect(page.locator('.row--remove .line').first()).toBeVisible()
  await page.getByRole('button', { name: 'JSON', exact: true }).click()
  await expect(page.locator('#filename')).toHaveText('settings.json')
  await expect(page.locator('.row ins').filter({ hasText: '3000' })).toBeVisible()

  await page.getByText('对比自己的文件').click()
  const file = (name, data) => ({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(data),
  })
  await page.getByLabel('原文件').setInputFiles(file('test.yaml', 'timeout: 1000\r\n'))
  await page.getByLabel('建议文件').setInputFiles(file('test.yaml', 'timeout: 2000\r\n'))
  await page.getByRole('button', { name: '开始对比' }).click()
  await expect(page.locator('.row ins')).toHaveText('2000')
  await page.getByRole('button', { name: '接受' }).click()
  await expect(result.locator('.result--accept')).toContainText('2000')
  await page.getByLabel('原文件').setInputFiles(file('delete.txt', '删除这一行\n'))
  await page.getByLabel('建议文件').setInputFiles(file('delete.txt', ''))
  await page.getByRole('button', { name: '开始对比' }).click()
  await page.getByRole('button', { name: '接受' }).click()
  await expect(result.locator('.result--accept')).toContainText('已接受删除')
  await expect(result).not.toContainText('删除这一行')
  await page.getByLabel('建议文件').setInputFiles(file('broken.bin', [0, 255]))
  await page.getByRole('button', { name: '开始对比' }).click()
  await expect(page.getByRole('status')).toContainText('支持')
  assert.deepEqual(await readFile(sampleUrl), original)
  assert.deepEqual(await readFile(suggestionUrl), suggestion)
  console.log('Word、代码、JSON、自选 YAML 和二进制提示验证通过。')
}

async function verifyPdfPreview(page, result, pages) {
  const pdf = page.waitForResponse((response) => response.url().endsWith('/word-preview.pdf'), { timeout: 35_000 })
  await result.getByRole('button', { name: 'Word 分页预览' }).click()
  const response = await pdf
  assert.equal(response.status(), 200)
  assert.equal((await response.body()).subarray(0, 5).toString(), '%PDF-')
  await expect(result.getByTitle('Word 分页预览')).toBeVisible()
  await expect(result.locator('.word-page-count')).toHaveText(`Microsoft Word · ${pages} 页`)
  const archive = await JSZip.loadAsync(response.request().postDataBuffer())
  const xml = await archive.file('word/document.xml').async('string')
  assert.doesNotMatch(xml, /EiReview/)
  return xml
}
