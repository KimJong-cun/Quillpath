import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const require = createRequire(import.meta.url)
const Zip = createRequire(require.resolve('docx-preview'))('jszip')
const root = await mkdtemp(join(tmpdir(), 'eiagent-preview-'))
const fixtures = await mkdtemp(join(tmpdir(), 'eiagent-documents-'))
const workspace = join(fixtures, '论文工作空间')
const nextWorkspace = join(fixtures, '第二个工作空间')
const launch = () => _electron.launch({args:['desktop/main.mjs', '--user-data-dir=' + root], timeout:20000})
const workspaceButton = page => page.getByRole('button', {name:'更改工作空间'})
async function chooseWorkspace(page, path) {
  await app.evaluate(({dialog}, selected) => {
    dialog.showOpenDialog = async () => ({canceled: !selected, filePaths: selected ? [selected] : []})
  }, path)
  await workspaceButton(page).click()
}
const longNames = Array.from({length: 12}, (_, index) =>
  `第${String(index + 1).padStart(2, '0')}轮-用于测试窄预览栏和完整文件名显示.json`)
let app
try {
  await mkdir(workspace)
  await mkdir(nextWorkspace)
  const nested = join(workspace, '素材')
  await mkdir(nested)
  await writeFile(join(nested, '示例.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>')
  const docx = new Zip()
  docx.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  docx.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  docx.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:r><w:t>研究报告</w:t></w:r></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>试验结果</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:br w:type="page"/><w:t>第二页正文</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>
  </w:body></w:document>`)
  await writeFile(join(workspace, '报告.docx'), await docx.generateAsync({type:'nodebuffer'}))
  const longWord = 'LongIdentifier'.repeat(90)
  docx.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:r><w:t>${'这是一段很长的中文正文。'.repeat(45)}</w:t></w:r></w:p>
    <w:p><w:r><w:t>${longWord}</w:t></w:r></w:p>
    <w:sectPr/>
  </w:body></w:document>`)
  await writeFile(join(workspace, '长行.docx'), await docx.generateAsync({type:'nodebuffer'}))
  await writeFile(join(workspace, '损坏.docx'), 'invalid zip')
  const fallbackDoc = new Zip()
  fallbackDoc.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>回退正文样本</w:t></w:r></w:p></w:body></w:document>')
  fallbackDoc.file('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="missing.xml"/></Relationships>')
  await writeFile(join(workspace,'正文回退.docx'),await fallbackDoc.generateAsync({type:'nodebuffer'}))
  if (process.env.EIAGENT_TEST_DOCX) await copyFile(process.env.EIAGENT_TEST_DOCX, join(workspace, '论文样本.docx'))
  await Promise.all(longNames.map((name, index) => writeFile(join(workspace, name), JSON.stringify({index}))))
  app = await launch()
  let page = await app.firstWindow()
  page.on('pageerror', error => console.error(error))
  await page.getByRole('button', {name:'配置模型'}).waitFor()
  const existingEntries = (await readdir(workspace)).sort()
  await chooseWorkspace(page, workspace)
  await expect(page.getByRole('button', {name:'论文工作空间', exact:true})).toBeVisible()
  assert.deepEqual((await readdir(workspace)).sort(), existingEntries)
  const tree = page.locator('.tree')
  const iframe = page.getByTitle('Word 文档预览')
  const word = page.frameLocator('iframe[title="Word 文档预览"]')
  await tree.getByRole('button', {name:'报告.docx', exact:true}).click()
  await expect(word.getByText('研究报告', {exact:true})).toBeVisible()
  await expect(word.locator('table')).toContainText('试验结果')
  await expect(word.locator('head meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1)
  await expect(word.locator('html')).toHaveCSS('scrollbar-gutter', 'stable')
  assert.equal(await word.locator('section').first().evaluate(section => section.offsetWidth), 794)
  await expect.poll(async () => (await word.locator('section').first().boundingBox()).width)
    .toBeLessThan((await iframe.boundingBox()).width)
  if (process.env.EIAGENT_TEST_WORD === '1') {
    const reportPath = join(workspace, '报告.docx')
    const original = await readFile(reportPath)
    await page.getByRole('button', {name:'Word 分页预览', exact:true}).click()
    await expect(page.getByLabel('PDF 当前页')).toHaveText('1 / 2', {timeout: 40_000})
    await expect(page.getByLabel('PDF 第 1 页')).toHaveAttribute('data-ready', 'true')
    assert.deepEqual(await readFile(reportPath), original)
    await page.getByRole('button', {name:'返回快速预览', exact:true}).click()
    await expect(word.getByText('研究报告', {exact:true})).toBeVisible()
  }
  await app.evaluate(({ipcMain}) => {
    ipcMain.removeHandler('word:preview-pdf')
    ipcMain.handle('word:preview-pdf', () => ({error:'unavailable'}))
  })
  await page.getByRole('button', {name:'Word 分页预览', exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('无法启动本机 Microsoft Word')
  await page.getByRole('button', {name:'返回快速预览', exact:true}).click()
  await expect(word.getByText('研究报告', {exact:true})).toBeVisible()

  if (process.env.EIAGENT_TEST_DOCX) {
    await tree.getByRole('button', {name:'论文样本.docx', exact:true}).click()
    await expect(word.locator('section').first()).toBeVisible()
    await expect(word.locator('section p').first()).toBeVisible()
    await expect.poll(() => word.locator('img').evaluateAll(images =>
      images.some(image => image.complete && image.naturalWidth > 0))).toBe(true)
  }

  await tree.getByRole('button', {name:'损坏.docx', exact:true}).click()
  await tree.getByRole('button', {name:'正文回退.docx', exact:true}).click()
  await expect(page.getByText('回退正文样本',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'关闭 正文回退.docx',exact:true}).click()
  await expect(page.getByRole('alert')).toContainText('无法预览此 Word 文档')
  await expect(page.getByRole('link', {name:'下载文件'})).toHaveAttribute('download', '损坏.docx')

  for (const name of longNames) await tree.getByRole('button', {name, exact:true}).click()
  const tablist = page.getByRole('tablist', {name:'预览标签'})
  const selectedTab = () => tablist.getByRole('tab', {selected:true})
  const allTabs = page.getByRole('button', {name:'全部预览标签'})
  await expect(selectedTab()).toHaveAccessibleName(longNames.at(-1))
  assert.ok(await tablist.getByRole('tab').count() < longNames.length)
  await expect(selectedTab()).toBeInViewport()
  const capacity = await tablist.getByRole('tab').count()
  const resize = await page.getByRole('separator').last().boundingBox()
  await page.mouse.move(resize.x + resize.width / 2, resize.y + 100)
  await page.mouse.down()
  await page.mouse.move(resize.x - 180, resize.y + 100, {steps: 6})
  await page.mouse.up()
  await expect.poll(() => tablist.getByRole('tab').count()).toBeGreaterThan(capacity)
  await expect(selectedTab()).toHaveAccessibleName(longNames.at(-1))
  await allTabs.click()
  const listing = page.getByRole('dialog', {name:'全部预览标签'})
  await expect(listing.getByRole('button')).toHaveCount(longNames.length + (process.env.EIAGENT_TEST_DOCX ? 4 : 3))
  await listing.getByRole('button', {name:'报告.docx', exact:true}).click()
  await expect(listing).toHaveCount(0)
  await expect(selectedTab()).toHaveAccessibleName('报告.docx')
  await expect(selectedTab()).toBeFocused()
  await expect(word.locator('table')).toContainText('试验结果')
  await allTabs.click()
  await page.keyboard.press('Escape')
  await expect(allTabs).toBeFocused()
  await expect(listing).toHaveCount(0)
  await selectedTab().press('ArrowRight')
  const nextName = process.env.EIAGENT_TEST_DOCX ? '论文样本.docx' : '损坏.docx'
  await expect(selectedTab()).toHaveAccessibleName(nextName)
  await selectedTab().press('Delete')
  await expect(selectedTab()).toBeFocused()
  await expect(selectedTab()).toHaveAccessibleName(nextName === '论文样本.docx' ? '损坏.docx' : longNames[0])
  await tree.getByRole('button', {name:'长行.docx', exact:true}).click()
  await expect(word.locator('section p')).toHaveCount(2)
  const zoom = page.getByRole('button', {name:'重置缩放'})
  await expect(zoom).toHaveText(/^(?:[4-9]\d|100)%$/)
  const paragraphs = await word.locator('section p').evaluateAll(items => items.map(paragraph => {
    const range = paragraph.ownerDocument.createRange()
    range.selectNodeContents(paragraph)
    const page = paragraph.closest('section')
    const right = page.getBoundingClientRect().right
    const lines = Array.from(range.getClientRects()).filter(rect => rect.height && rect.width)
    return {pageWidth: page.offsetWidth, wrapped: new Set(lines.map(line => line.top)).size > 1,
      clipped: lines.some(line => line.right > right + 1)}
  }))
  for (const paragraph of paragraphs) assert.deepEqual(paragraph, {pageWidth:816, wrapped:true, clipped:false})
  await expect.poll(() => word.locator('html').evaluate(html => html.scrollWidth - html.clientWidth)).toBeLessThanOrEqual(1)
  await zoom.click()
  await expect(zoom).toHaveText('100%')
  await page.getByRole('button', {name:'自动', exact:true}).click()
  await expect(zoom).toHaveText(/^(?:[4-9]\d|100)%$/)
  const refreshFolder = tree.getByRole('button', {name:'素材', exact:true})
  const refresh = page.getByRole('button', {name:'刷新文件树'})
  await refreshFolder.click()
  await expect(tree.getByRole('button', {name:'示例.svg', exact:true})).toBeVisible()
  // Suppress desktop notifications to exercise the manual refresh separately.
  await app.evaluate(({BrowserWindow}) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents
    const send = contents.send
    contents.send = (channel, ...args) => {
      if (channel !== 'workspace:changed') send.call(contents, channel, ...args)
    }
    globalThis.restoreWorkspaceNotifications = () => {contents.send = send}
  })
  const manualFile = join(nested, '手动刷新.txt')
  await writeFile(manualFile, '手动刷新验证')
  const manualRow = tree.getByRole('button', {name:'手动刷新.txt', exact:true})
  await expect(manualRow).toHaveCount(0)
  await refresh.click()
  await expect(manualRow).toBeVisible()
  await expect(refreshFolder).toHaveAttribute('aria-expanded', 'true')
  await rm(manualFile)
  await refresh.click()
  await expect(manualRow).toHaveCount(0)
  await app.evaluate(() => globalThis.restoreWorkspaceNotifications())

  const refreshedFile = join(nested, '刷新验证.txt')
  const refreshedRow = tree.getByRole('button', {name:'刷新验证.txt', exact:true})
  await writeFile(refreshedFile, '自动刷新初始内容')
  await expect(refreshedRow).toBeVisible()
  await refreshedRow.click()
  await expect(page.getByText('自动刷新初始内容', {exact:true})).toBeVisible()
  await writeFile(refreshedFile, '自动刷新修改内容')
  await expect(page.getByText('自动刷新修改内容', {exact:true})).toBeVisible()
  await page.getByRole('tab', {name:'刷新验证.txt'}).press('Delete')
  await rm(refreshedFile)
  await expect(refreshedRow).toHaveCount(0)
  await refreshFolder.click()
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await expect(page.getByRole('button', {name:'论文工作空间', exact:true})).toBeVisible()
  await page.locator('.tree').getByRole('button', {name:'报告.docx', exact:true}).click()
  await expect(page.frameLocator('iframe[title="Word 文档预览"]').locator('table')).toContainText('试验结果')
  const folder = page.getByRole('button', {name:'素材', exact:true})
  const imageFile = page.locator('.tree').getByRole('button', {name:'示例.svg', exact:true})
  await expect(folder).toHaveAttribute('aria-expanded', 'false')
  await expect(imageFile).toHaveCount(0)
  await folder.click()
  await imageFile.click()
  await expect.poll(() => page.getByRole('img', {name:'示例.svg'}).evaluate(image => image.naturalWidth)).toBe(8)

  await chooseWorkspace(page, nextWorkspace)
  await expect(page.getByRole('button', {name:'第二个工作空间', exact:true})).toBeVisible()
  const categories = ['交付文档', '代码', '模板', '参考资料']
  assert.deepEqual((await readdir(nextWorkspace)).sort(), categories.sort())
  for (const name of categories) {
    await expect(page.locator('.tree').getByRole('button', {name, exact:true})).toBeVisible()
    const description = await readFile(join(nextWorkspace, name, 'README.md'), 'utf8')
    assert.ok(description.startsWith('# ' + name + '\n\n') && description.trim().length > name.length + 4)
  }
  const customReadme = join(nextWorkspace, '模板', 'README.md')
  await writeFile(customReadme, '自定义模板说明', 'utf8')
  await chooseWorkspace(page, nextWorkspace)
  await expect(workspaceButton(page)).toBeEnabled()
  assert.equal(await readFile(customReadme, 'utf8'), '自定义模板说明')
  const draft = join(fixtures, '汇报底稿.md')
  const template = join(fixtures, '汇报模板.md')
  const library = join(fixtures, '示例开源库')
  await writeFile(draft, '# 待编写的汇报')
  await writeFile(template, '# 可复用结构')
  await mkdir(library)
  await writeFile(join(library, 'LICENSE'), '示例许可证')
  await writeFile(join(library, 'main.js'), 'export const example = true')
  await mkdir(join(library, 'node_modules'))
  async function importSelection(kind, sources) {
    await page.getByLabel('导入类型').selectOption(kind)
    await app.evaluate(({dialog}, paths) => {
      dialog.showOpenDialog = async () => ({canceled: !paths.length, filePaths: paths})
    }, sources)
    await page.getByRole('button', {name:'导入到工作空间', exact:true}).click()
    await expect(page.getByRole('button', {name:'导入到工作空间', exact:true})).toBeEnabled()
  }
  await importSelection('draft', [draft])
  await expect(page.getByRole('status').filter({hasText:'文档底稿/汇报底稿.md'})).toBeVisible()
  await expect(page.locator('.tree').getByRole('button', {name:'文档底稿', exact:true})).toBeVisible()
  assert.equal(await readFile(join(nextWorkspace, '文档底稿', '汇报底稿.md'), 'utf8'), '# 待编写的汇报')
  await writeFile(draft, '# 本地原稿更新')
  await importSelection('draft', [draft])
  await expect(page.getByRole('status').filter({hasText:'已存在'})).toBeVisible()
  assert.equal(await readFile(join(nextWorkspace, '文档底稿', '汇报底稿.md'), 'utf8'), '# 待编写的汇报')
  await importSelection('library', [library])
  await expect(page.getByRole('status').filter({hasText:'代码/开源库/示例开源库'})).toBeVisible()
  const importedLibrary = join(nextWorkspace, '代码', '开源库', '示例开源库')
  assert.deepEqual((await readdir(importedLibrary)).sort(), ['LICENSE', 'main.js'])
  assert.equal(await readFile(join(importedLibrary, 'LICENSE'), 'utf8'), '示例许可证')
  await importSelection('template', [])
  assert.deepEqual(await readdir(join(nextWorkspace, '模板')), ['README.md'])
  await importSelection('template', [template])
  assert.equal(await readFile(join(nextWorkspace, '模板', '汇报模板.md'), 'utf8'), '# 可复用结构')
  await chooseWorkspace(page, null)
  await expect(workspaceButton(page)).toBeEnabled()

  await app.close()
  app = await launch()
  page = await app.firstWindow()
  await expect(page.getByRole('button', {name:'第二个工作空间', exact:true})).toBeVisible()
  assert.equal(await readFile(customReadme, 'utf8'), '自定义模板说明')

  await app.close()
  await rename(nextWorkspace, join(fixtures, '已移动的工作空间'))
  app = await launch()
  page = await app.firstWindow()
  await expect(page.getByRole('alert')).toContainText('上次的工作空间无法打开')
  await chooseWorkspace(page, workspace)
  await expect(page.getByRole('button', {name:'论文工作空间', exact:true})).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  console.log('Electron DOCX, preview tabs and workspace restoration passed')
} finally {
  await app?.close()
  await rm(fixtures, {recursive:true, force:true})
  await rm(root, {recursive:true, force:true})
}
