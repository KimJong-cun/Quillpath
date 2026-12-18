import assert from 'node:assert/strict'
import { chromium, expect } from 'playwright/test'
import {createRequire} from 'node:module'
const require = createRequire(import.meta.url)
const Zip = createRequire(require.resolve('docx-preview'))('jszip')
const docx = new Zip()
docx.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`)
docx.file('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`)
docx.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
  <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>研究报告</w:t></w:r></w:p>
  <w:tbl><w:tr><w:tc><w:p><w:r><w:t>试验结果</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
  <w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>
</w:body></w:document>`)
const docxBytes = Array.from(await docx.generateAsync({type: 'uint8array'}))
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge', ignoreDefaultArgs: ['--hide-scrollbars']})
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}})
  await page.goto('http://127.0.0.1:5173')
  const ready = () => page.locator('canvas[data-ready="true"]').first().waitFor()
  const attachmentInput = page.locator('input[accept*="application/pdf"]')
  await attachmentInput.setInputFiles('tests/fixtures/sleep.pdf')
  await attachmentInput.setInputFiles('tests/fixtures/methods.pdf')
  await page.locator('.attachment').first().click()
  await ready()
  await expect(page.getByRole('button', {name: '自动', exact: true})).toHaveAttribute('aria-pressed', 'true')
  for (const handle of await page.getByRole('separator').all()) {
    const box = await handle.boundingBox()
    await page.mouse.move(box.x+box.width/2, box.y+40)
    await page.mouse.down()
    await page.mouse.move(box.x+35,box.y+40)
    await page.mouse.up()
    assert.ok(Math.abs((await handle.boundingBox()).x-box.x)>10)
  }
  for(const name of ['文件','对话','预览']){
    await page.getByRole('button',{name:name==='文件'?'收起侧栏':'关闭'+name+'栏',exact:true}).click()
    await page.getByRole('button',{name:'布局',exact:true}).click()
    await page.getByLabel('显示'+name+'栏').check()
    await page.getByRole('button',{name:'布局',exact:true}).click()
  }
  await page.getByRole('button',{name:'关闭预览栏'}).click()
  await page.locator('.attachment').first().click()
  await ready()
  await page.locator('.attachment').nth(1).click()
  await ready()
  assert.equal(await page.locator('.tab').count(),2)
  await page.locator('.tab.active button').last().click()
  await ready()
  assert.equal(await page.locator('.tab').count(),1)
  const paper = page.getByRole('region', {name: 'PDF 页面预览'})
  const pageNumber = page.getByLabel('PDF 当前页')
  await expect(pageNumber).toHaveText('1 / 2')
  await expect(paper.locator('[data-pdf-page]')).toHaveCount(2)
  await paper.hover()
  await page.mouse.wheel(0, 900)
  await expect(pageNumber).toHaveText('2 / 2')
  await expect(paper.locator('canvas[data-page="2"][data-ready="true"]')).toBeInViewport()
  const scrollTop = await paper.evaluate(el => el.scrollTop)
  assert.ok(scrollTop > 0)

  await page.locator('.attachment').nth(1).click()
  await ready()
  await expect(pageNumber).toHaveText('1 / 2')
  await page.getByRole('tab', {name: 'sleep.pdf', exact: true}).click()
  await expect(pageNumber).toHaveText('2 / 2')
  await expect.poll(() => paper.evaluate(el => el.scrollTop)).toBe(scrollTop)

  await paper.focus()
  await page.keyboard.press('Home')
  await expect(pageNumber).toHaveText('1 / 2')
  const box = await paper.boundingBox()
  const scrollbar = await paper.evaluate(el => ({
    width: el.offsetWidth - el.clientWidth,
    thumbHeight: el.clientHeight ** 2 / el.scrollHeight,
  }))
  assert.equal(scrollbar.width, 10)
  for (const pane of [paper, page.locator('.messages'), page.locator('aside')]) {
    const appearance = await pane.evaluate(el => ({
      track: getComputedStyle(el, '::-webkit-scrollbar-track').backgroundColor,
      button: getComputedStyle(el, '::-webkit-scrollbar-button').display,
      corner: getComputedStyle(el, '::-webkit-scrollbar-corner').backgroundColor,
    }))
    assert.deepEqual(appearance, {track: 'rgba(0, 0, 0, 0)', button: 'none', corner: 'rgba(0, 0, 0, 0)'})
  }
  const scrollbarX = box.x + box.width - scrollbar.width / 2
  const thumbY = box.y + scrollbar.thumbHeight / 2
  await page.mouse.move(scrollbarX, thumbY)
  await page.mouse.down()
  await page.mouse.move(scrollbarX, box.y + box.height - scrollbar.thumbHeight / 2, {steps: 8})
  await page.mouse.up()
  await expect(pageNumber).toHaveText('2 / 2')
  await page.getByRole('button',{name:'上一页'}).click()
  await expect(pageNumber).toHaveText('1 / 2')
  await page.getByRole('button',{name:'下一页'}).click()
  await expect(pageNumber).toHaveText('2 / 2')
  await expect(paper.locator('canvas[data-page="2"][data-ready="true"]')).toBeInViewport()
  await page.locator('input[webkitdirectory]').setInputFiles('tests')
  const tree = page.locator('.tree')
  const reports = tree.getByRole('button', {name: 'fixtures', exact: true})
  const methods = tree.getByRole('button', {name: 'methods.pdf', exact: true})
  await expect(reports).toHaveAttribute('aria-expanded', 'false')
  await expect(methods).toHaveCount(0)
  await reports.click()
  await expect(reports).toHaveAttribute('aria-expanded', 'true')
  await methods.click()
  await expect(page.locator('.tab.active')).toContainText('methods.pdf')
  await ready()
  await reports.click()
  await expect(methods).toHaveCount(0)
  await page.locator('input[webkitdirectory]').setInputFiles('docs')
  await page.locator('.tree').getByRole('button',{name:'handoff.md'}).waitFor()
  await tree.getByRole('button', {name: 'usage.md'}).click()
  await expect(page.getByRole('heading', {name: 'Quillpath 项目使用说明'})).toBeVisible()
  await expect(page.getByRole('button', {name: '自动', exact: true})).toHaveAttribute('aria-pressed', 'true')
  const heading = page.getByRole('heading', {name: 'Quillpath 项目使用说明'})
  const originalHeight = (await heading.boundingBox()).height
  await page.getByRole('button', {name: '放大', exact: true}).click()
  await expect(page.getByRole('button', {name: '重置缩放'})).toHaveText('110%')
  assert.ok((await heading.boundingBox()).height > originalHeight)
  await page.getByRole('button', {name: '源码', exact: true}).click()
  await expect(page.locator('.sourcePreview code')).toContainText('# Quillpath 项目使用说明')
  await page.locator('input[webkitdirectory]').setInputFiles('src')
  await tree.getByRole('button', {name: 'main.tsx'}).click()
  await expect(page.locator('.sourcePreview code')).toContainText('import')
  await expect(page.locator('.sourcePreview .hljs-keyword').first()).toBeVisible()
  await expect(page.getByRole('button', {name: '重置缩放'})).toHaveText('100%')
  await expect(page.getByRole('tab',{name:'usage.md'})).toHaveCount(0)
  await page.getByLabel('切换工作空间',{exact:true}).click()
  await page.locator('#workspace-menu [data-workspace]').filter({hasText:'docs'}).click()
  await page.getByRole('tab', {name: 'usage.md', exact: true}).click()
  await expect(page.getByRole('button', {name: '重置缩放'})).toHaveText('110%')
  await page.getByRole('button', {name: '重置缩放'}).click()
  await expect(page.getByRole('button', {name: '重置缩放'})).toHaveText('100%')
  await page.getByRole('button', {name: '自动', exact: true}).click()
  await expect(page.getByRole('button', {name: '自动', exact: true})).toHaveAttribute('aria-pressed', 'true')
  assert.equal(await page.locator('.tree').getByText('methods.pdf').count(),0)

  const lazy = await browser.newPage()
  await lazy.addInitScript(bytes => {
    window.scannedFolders = []
    window.showDirectoryPicker = async () => ({
      kind: 'directory', name: '按需工作空间',
      async *values() {
        window.scannedFolders.push('root')
        await new Promise(resolve => { window.finishListing = resolve })
        yield {kind: 'directory', name: '子目录', async *values() {
          window.scannedFolders.push('child')
          yield {kind: 'file', name: '实验笔记.txt', async getFile() {
            throw Error('仅浏览目录时不应读取文件内容')
          }}
          yield {kind: 'file', name: '报告.docx', async getFile() {
            return new File([Uint8Array.from(bytes)], '报告.docx')
          }}
          yield {kind: 'file', name: '数据.bin', async getFile() {
            return new File([Uint8Array.of(0, 255, 10)], '数据.bin')
          }}
        }}
      },
    })
  }, docxBytes)
  let showPdf
  const waitForPdf = new Promise(resolve => { showPdf = resolve })
  await lazy.route(/\/(src\/pdfDocument\.ts|assets\/pdfDocument-[\w-]+\.js)/, async route => {
    await waitForPdf
    await route.continue()
  })
  try {
    await lazy.goto('http://127.0.0.1:5173')
    await lazy.locator('input[accept*="application/pdf"]').setInputFiles('tests/fixtures/sleep.pdf')
    await lazy.locator('.attachment').click()
    await expect(lazy.getByText('正在加载 PDF…', {exact: true})).toBeVisible()
  } finally {
    showPdf()
  }
  await expect(lazy.getByText('正在加载 PDF…', {exact: true})).toHaveCount(0)
  await lazy.getByRole('button', {name: '选择工作空间'}).click()
  try {
    await expect(lazy.getByText('正在读取工作空间…', {exact: true})).toBeVisible()
  } finally {
    await lazy.evaluate(() => window.finishListing?.())
  }
  const subfolder = lazy.getByRole('button', {name: '子目录'})
  await expect(subfolder).toBeVisible()
  assert.deepEqual(await lazy.evaluate(() => window.scannedFolders), ['root'])
  await subfolder.click()
  await expect(lazy.getByRole('button', {name: '实验笔记.txt'})).toBeVisible()
  assert.deepEqual(await lazy.evaluate(() => window.scannedFolders), ['root', 'child'])
  await lazy.getByRole('button', {name: '报告.docx', exact: true}).click()
  const word = lazy.frameLocator('iframe[title="Word 文档预览"]')
  await expect(word.getByText('研究报告', {exact: true})).toBeVisible()
  await expect(word.locator('table')).toContainText('试验结果')
  const wordPage = word.locator('section').first()
  const frame = lazy.getByTitle('Word 文档预览')
  const pageWidth = (await wordPage.boundingBox()).width
  assert.ok(pageWidth < (await frame.boundingBox()).width)
  const separator = await lazy.getByRole('separator').last().boundingBox()
  await lazy.mouse.move(separator.x + separator.width / 2, separator.y + 40)
  await lazy.mouse.down()
  await lazy.mouse.move(separator.x - 80, separator.y + 40, {steps: 5})
  await lazy.mouse.up()
  await expect.poll(async () => (await wordPage.boundingBox()).width).toBeGreaterThan(pageWidth)
  const cell = word.getByText('试验结果', {exact: true})
  const cellWidth = (await cell.boundingBox()).width
  await lazy.getByRole('button', {name: '放大', exact: true}).click()
  await expect.poll(async () => (await cell.boundingBox()).width).toBeGreaterThan(cellWidth)
  await lazy.getByRole('button', {name: '数据.bin', exact: true}).click()
  await expect(lazy.locator('.filePreview pre')).toContainText('0000  00 ff 0a')
  await expect(lazy.getByRole('link', {name: '下载文件'})).toHaveAttribute('download', '数据.bin')
  console.log('Workspace switch and PDF preview passed')
} finally { await browser.close() }
