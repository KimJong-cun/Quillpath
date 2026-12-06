import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chromium, expect } from 'playwright/test'
import { preview } from 'vite'

const localPath = (name) => fileURLToPath(new URL(name, import.meta.url))
const require = createRequire(import.meta.url)
const verify = process.argv.includes('--verify')
const originalPath = localPath('原稿.docx')
const editedPath = localPath('AI建议稿.docx')
const original = await readFile(originalPath)
const edited = await readFile(editedPath)
const server = await preview({
  configFile: false,
  build: { outDir: localPath('source/dist') },
  preview: { host: '127.0.0.1', port: 0 },
})

try {
  const { port } = server.httpServer.address()
  const url = `http://127.0.0.1:${port}/`
  console.log(url)
  const browser = await chromium.launch({ channel: 'msedge', headless: verify })
  try {
    const page = await browser.newPage({
      viewport: verify ? { width: 1560, height: 900 } : null,
      colorScheme: 'light',
    })
    await page.goto(url, { timeout: 30_000 })
    await page.getByLabel('Original document').setInputFiles(originalPath, { timeout: 20_000 })
    await page.getByLabel('Edited document').setInputFiles(editedPath, { timeout: 20_000 })
    await expect(page.getByTestId('changes-totals')).toContainText('4 text changes', { timeout: 60_000 })

    if (verify) {
      const originalPane = page.getByRole('region', { name: '原稿', exact: true }).locator('.doc')
      const aiPane = page.getByRole('region', { name: 'AI 改良稿', exact: true }).locator('.doc')
      await expect(page.locator('section.document-panel')).toHaveCount(2)
      const changes = page.getByTestId('changes-list').getByTestId('change-card')
      const rewrite = changes.filter({ hasText: '轻量化' })
      const insertion = changes.filter({ hasText: '新增评估' })
      const tableChange = changes.filter({ hasText: '89.2%' })
      await tableChange.click()
      await expect(tableChange).toHaveAttribute('aria-current', 'true')
      await expect(aiPane.getByRole('cell', { name: '89.2%' })).toBeVisible()
      await tableChange.getByRole('button', { name: 'Reject', exact: true }).click()
      await expect(aiPane.getByRole('cell', { name: '87.5%' })).toBeVisible()
      await expect(aiPane.getByRole('cell', { name: '89.2%' })).toBeHidden()
      await expect(aiPane.locator('.change-rejected').filter({ hasText: '87.5%' })).toBeVisible()
      await insertion.getByRole('button', { name: 'Reject', exact: true }).click()
      await expect(aiPane.getByText('新增评估：', { exact: false })).toBeHidden()
      await insertion.getByRole('button', { name: 'Reset', exact: true }).click()
      await expect(aiPane.getByText('新增评估：', { exact: false })).toBeVisible()
      await insertion.getByRole('button', { name: 'Reject', exact: true }).click()
      await rewrite.getByRole('button', { name: 'Accept', exact: true }).click()
      await expect(aiPane.getByText('轻量化', { exact: true })).toBeVisible()
      await expect(originalPane.getByText('实时', { exact: true })).toBeVisible()
      await expect(originalPane.locator('.change-accepted, .change-rejected')).toHaveCount(0)
      await expect(page.getByTestId('changes-totals')).toContainText('1 accepted, 2 rejected, 1 undecided')
      await page.screenshot({ path: localPath('对比效果.png') })

      await page.getByRole('toolbar').getByRole('button', { name: 'Download…' }).click()
      const exportDialog = page.getByRole('dialog', { name: 'Download the reviewed document' })
      await exportDialog.getByLabel(/Accept undecided changes/).check()
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        exportDialog.getByRole('button', { name: 'Download', exact: true }).click(),
      ])
      const Zip = createRequire(require.resolve('docx-preview'))('jszip')
      const exported = await Zip.loadAsync(await readFile(await download.path()))
      const documentXml = await exported.file('word/document.xml').async('string')
      assert.match(documentXml, /轻量化/u)
      assert.match(documentXml, /87\.5%/u)
      assert.doesNotMatch(documentXml, /新增评估|89\.2%/u)
      assert.deepEqual(await readFile(originalPath), original)
      assert.deepEqual(await readFile(editedPath), edited)
      console.log(await page.getByTestId('changes-totals').innerText())
    } else if (!page.isClosed()) {
      await page.waitForEvent('close', { timeout: 0 })
    }
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
