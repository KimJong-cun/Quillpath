import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from 'playwright/test'
import { build, preview } from 'vite'

const root = fileURLToPath(new URL('.', import.meta.url))
const wordDemo = (name) => fileURLToPath(new URL(`../docx-diff/${name}`, import.meta.url))
const wordBuild = wordDemo('source/dist')
const original = wordDemo('原稿.docx')
const edited = wordDemo('AI建议稿.docx')
const verify = process.argv.includes('--verify')
try {
  await access(join(wordBuild, 'index.html'))
} catch {
  throw new Error('未找到 docx-diff 构建。请按 demos/docx-diff/README.md 重建后再打开融合演示。')
}

const outDir = await mkdtemp(join(tmpdir(), 'ei-fused-diff-'))
const config = { root, configFile: false, build: { outDir, emptyOutDir: true } }
const local = { host: '127.0.0.1', port: 0 }
const urlOf = (server) => `http://127.0.0.1:${server.httpServer.address().port}/`
let server
let wordServer
let browser
try {
  await build(config)
  server = await preview({ ...config, preview: local })
  wordServer = await preview({ configFile: false, build: { outDir: wordBuild }, preview: local })
  browser = await chromium.launch({ channel: 'msedge', headless: verify })
  const page = await browser.newPage({ viewport: verify ? { width: 1560, height: 1000 } : null, colorScheme: 'light' })
  await page.goto(urlOf(server), { timeout: 30_000 })
  const frame = page.locator('#word-review')
  await frame.evaluate((iframe, url) => { iframe.src = url }, urlOf(wordServer))
  const word = frame.contentFrame()
  await word.getByLabel('Original document').setInputFiles(original, { timeout: 20_000 })
  await word.getByLabel('Edited document').setInputFiles(edited, { timeout: 20_000 })
  await expect(word.getByTestId('changes-totals')).toContainText('4 text changes', { timeout: 60_000 })
  if (verify) await verifyReview(page, word)
  else if (!page.isClosed()) await page.waitForEvent('close', { timeout: 0 })
} finally {
  await browser?.close()
  await wordServer?.close()
  await server?.close()
  await rm(outDir, { recursive: true, force: true })
}

async function verifyReview(page, word) {
  const [originalBytes, editedBytes] = await Promise.all([readFile(original), readFile(edited)])
  const files = page.getByRole('navigation', { name: '待审阅文件' })
  const wordFile = files.getByRole('button', { name: /实验报告\.docx/ })
  const code = files.getByRole('button', { name: /filter\.ts/ })
  const json = files.getByRole('button', { name: /settings\.json/ })
  const changes = word.getByTestId('changes-list').getByTestId('change-card')
  const originalPane = word.getByRole('region', { name: '原稿', exact: true })
  const editedPane = word.getByRole('region', { name: 'AI 改良稿', exact: true })
  const table = changes.filter({ hasText: '89.2%' })
  await expect(wordFile).toHaveAttribute('aria-current', 'true')
  await expect(word.getByRole('toolbar').getByRole('button', { name: 'Download…' })).toBeVisible()
  await expect(word.locator('section.document-panel')).toHaveCount(2)
  await expect(originalPane.getByRole('cell', { name: '87.5%' })).toBeVisible()
  await expect(editedPane.getByRole('cell', { name: '89.2%' })).toBeVisible()
  await table.getByRole('button', { name: 'Reject', exact: true }).click()
  await expect(editedPane.getByRole('cell', { name: '87.5%' })).toBeVisible()
  await expect(editedPane.locator('.change-rejected').filter({ hasText: '87.5%' })).toBeVisible()
  await changes.filter({ hasText: '轻量化' }).getByRole('button', { name: 'Accept', exact: true }).click()
  await expect(editedPane.locator('.change-accepted').filter({ hasText: '轻量化' })).toBeVisible()
  await expect(page.getByRole('region', { name: '审阅结果' })).toHaveCount(0)
  await page.screenshot({ path: join(root, 'Word.png'), fullPage: true })

  const review = page.getByRole('region', { name: '差异审阅' })
  const result = page.getByRole('region', { name: '审阅结果' })
  await code.click()
  await expect(page.locator('#word-review')).toBeHidden()
  await expect(review.locator('.row ins').filter({ hasText: 'trim' })).toBeVisible()
  const codeChange = review.locator('.change').first()
  await codeChange.getByRole('button', { name: '拒绝' }).click()
  await expect(result.locator('.result--reject')).toContainText('已拒绝')
  await page.screenshot({ path: join(root, '代码.png'), fullPage: true })
  await json.click()
  await expect(review.locator('.row ins').filter({ hasText: '3000' })).toBeVisible()
  await review.getByRole('button', { name: '接受' }).first().click()
  await expect(result.locator('.result--accept')).toContainText('3000')
  await code.click()
  await codeChange.getByRole('button', { name: '撤销' }).click()
  await expect(page.getByRole('status')).toContainText('已拒绝 0')
  await wordFile.click()
  await expect(table.getByRole('button', { name: 'Reset', exact: true })).toBeVisible()
  await expect(editedPane.getByRole('cell', { name: '87.5%' })).toBeVisible()
  await table.getByRole('button', { name: 'Reset', exact: true }).click()
  await expect(editedPane.getByRole('cell', { name: '89.2%' })).toBeVisible()
  assert.deepEqual(await readFile(original), originalBytes)
  assert.deepEqual(await readFile(edited), editedBytes)
  console.log('融合演示验证通过。')
}
