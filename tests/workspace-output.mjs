import assert from 'node:assert/strict'
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
import JSZip from 'jszip'

const data = await mkdtemp(join(tmpdir(), 'eiagent-workspace-output-'))
let app
try {
  const workspace = join(data, '新工作区')
  await mkdir(workspace)
  const launch=()=>_electron.launch({args: ['desktop/main.mjs', '--user-data-dir=' + data], timeout: 20_000})
  app = await launch()
  let page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  await page.getByRole('button', {name: '配置模型'}).click()
  for (const [label, value] of [
    ['供应商名称', 'Mock'], ['API 基础地址', 'https://example.test/v1'],
    ['模型 ID', 'test'], ['API 密钥', 'test'],
  ]) await page.getByLabel(label, {exact: true}).fill(value)
  await page.getByRole('button', {name: '保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText: '供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button', {name: '关闭设置'}).click()
  const opened=new Set()
  async function choose(directory, name) {
    await app.evaluate(({dialog}, directory) => {
      dialog.showOpenDialog = async () => ({canceled: false, filePaths: [directory]})
    }, directory)
    await page.locator('.projectSwitcher').click()
    await page.locator('#workspace-menu [data-workspace="open-folder"]').click()
    if(!opened.has(directory))await page.getByRole('button',{name:'保存工作空间'}).click()
    opened.add(directory)
    await page.locator('.workspaceIdentity strong').filter({hasText:name}).waitFor()
  }
  await choose(workspace, '新工作区')
  await page.getByRole('button', {name: '新建任务'}).click()
  const permission = page.getByLabel('权限模式')
  await permission.selectOption('全部同意')

  let call
  let result
  let messages
  let reply = '已完成本轮操作'
  const mockAgent = async route => {
    messages = route.request().postDataJSON().messages
    const last = messages.at(-1)
    if (last.role === 'tool') result = last.content
    const message = last.role === 'user' && call
      ? {content: null, tool_calls: [{id: 'output', type: 'function', function: call}]}
      : {content: reply}
    await route.fulfill({json: {choices: [{message}]}})
  }
  await page.route('https://example.test/v1/chat/completions', mockAgent)
  async function run(name, args) {
    call = name ? {name, arguments: JSON.stringify(args)} : undefined
    result = undefined
    const send = page.getByRole('button', {name: '发送', exact: true})
    await page.getByLabel('消息', {exact: true}).fill('处理工作区文件')
    await send.click()
    await send.waitFor()
    return result
  }
  const changes = page.getByRole('region', {name: '待审文件改动'})
  const keep = changes.getByRole('button', {name: '保留', exact: true})
  const discard = changes.getByRole('button', {name: '撤销', exact: true})
  const output = '交付文档/新建.docx'
  const destination = join(workspace, output)
  const draft = {name: '新建.docx', text: '中文新稿\n第二段'}

  await writeFile(join(workspace, '参考资料', '数据.txt'), '实验数据来自第一组。')
  await writeFile(join(workspace, '旧项目.txt'), '历史资料')
  const listed = JSON.parse(await run('list_files', {}))
  assert.equal(listed[0].split('/')[0], '参考资料')
  assert.ok(listed.includes('旧项目.txt'))
  assert.ok(messages.some(message => message.role === 'system' && message.content.includes('先用 list_files 查看「参考资料」')))
  assert.match(await run('read_text', {path: '参考资料/数据.txt'}), /实验数据来自第一组/)

  const archive = '论文归档'
  const folderName = '六篇论文最终稿（含致谢）'
  const originals = `${archive}/${folderName}`
  await mkdir(join(workspace, originals), {recursive: true})
  for (let i = 1; i <= 48; i++) {
    await mkdir(join(workspace, `${i} 号项目`))
    await writeFile(join(workspace, `${i} 号资料.txt`), '其他项目文件')
  }
  await writeFile(join(workspace, '交付文档', '没有核实.docx'), '不在本次查询范围内')
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const papers = Array.from({length: 6}, (_, i) => `Research Paper ${i + 1}.docx`)
  for (const [i, name] of papers.entries()) {
    const docx = new JSZip()
    docx.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    docx.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    docx.file('word/document.xml', `<w:document xmlns:w="${word}"><w:body><w:p><w:r><w:t>论文正文 ${i + 1}</w:t></w:r></w:p></w:body></w:document>`)
    await writeFile(join(workspace, originals, name), await docx.generateAsync({type: 'nodebuffer'}))
  }
  const folderPath = join(workspace, originals)
  const sourceName = '致谢来源(1).docx'
  const sourcePath = '新工作区\\' + sourceName
  await writeFile(join(workspace, sourceName), await readFile(join(folderPath, papers[5])))
  reply = `你要找的六篇英文论文最终稿在这个文件夹中：\n\n${folderPath}\n\n` +
    '致谢来源文件：`' + sourcePath + '`。\n\n' +
    `工作区外：${join(data, '其他工作区', originals)}。`
  await run()
  const plainReplyPosition = await page.locator('.reply').count() - 1
  const plainReply = page.locator('.reply').nth(plainReplyPosition)
  const folderLink = plainReply.getByRole('link', {name: folderPath, exact: true})
  const tree = page.locator('.workspaceTree')
  const sidebar = page.locator('aside')
  const currentRow = tree.locator('[aria-current=true]')
  const scrollPosition = () => sidebar.evaluate(element => element.scrollTop)
  const distanceFromCenter = row => row.evaluate(element => {
    const bounds = element.getBoundingClientRect()
    const pane = element.closest('aside')
    const top = pane.querySelector('.sidehead').getBoundingClientRect().bottom
    const bottom = pane.getBoundingClientRect().bottom
    return Math.abs((bounds.top + bounds.bottom - top - bottom) / 2)
  })
  const archiveRow = tree.getByRole('button', {name: archive, exact: true})
  const folderRow = tree.getByRole('button', {name: folderName, exact: true})
  await expect(folderLink).toBeVisible()
  await expect(plainReply.getByRole('link')).toHaveCount(8)
  await page.getByRole('button', {name: '收起侧栏'}).click()
  await expect(tree).toHaveCount(0)
  await folderLink.press('Enter')
  await expect(plainReply.getByRole('link')).toHaveCount(2)
  await expect(archiveRow).toHaveAttribute('aria-expanded', 'true')
  await expect(folderRow).toHaveAttribute('aria-expanded', 'true')
  await expect(folderRow).toHaveAttribute('aria-current', 'true')
  await folderLink.press('Enter')
  const plainPaper = plainReply.getByRole('link', {name: papers[0], exact: true})
  await archiveRow.click()
  await expect(archiveRow).toHaveAttribute('aria-expanded', 'false')
  await sidebar.evaluate(element => {element.scrollTop = 0})
  await plainPaper.click()
  const paperRow = tree.getByRole('button', {name: papers[0], exact: true})
  await expect(archiveRow).toHaveAttribute('aria-expanded', 'true')
  await expect(folderRow).toHaveAttribute('aria-expanded', 'true')
  await expect(paperRow).toHaveAttribute('aria-current', 'true')
  await expect(paperRow).toBeInViewport()
  await expect.poll(scrollPosition).toBeGreaterThan(0)
  await expect.poll(() => distanceFromCenter(paperRow)).toBeLessThanOrEqual(2)
  await expect(currentRow).toHaveCount(1)
  await expect(paperRow).toHaveCSS('font-weight', '600')
  await expect(paperRow).toHaveCSS('background-color', 'rgb(239, 213, 197)')
  if (process.env.EIAGENT_WORKSPACE_LINK_SCREENSHOTS) {
    await page.screenshot({path: join(process.env.EIAGENT_WORKSPACE_LINK_SCREENSHOTS, 'warm.png')})
  }
  await paperRow.evaluate(element => {
    const pane = element.closest('aside')
    pane.scrollTop += element.getBoundingClientRect().top - pane.getBoundingClientRect().top
  })
  await plainPaper.press('Enter')
  await expect.poll(() => distanceFromCenter(paperRow)).toBeLessThanOrEqual(2)
  await folderRow.click()
  await expect(folderRow).toHaveAttribute('aria-expanded', 'false')
  await plainPaper.press('Enter')
  await expect(paperRow).toHaveAttribute('aria-current', 'true')
  await expect(page.frameLocator('iframe[title="Word 文档预览"]').getByText('论文正文 1', {exact: true})).toBeVisible()
  const paperScrollPosition = await scrollPosition()
  await plainReply.getByRole('link', {name: sourcePath, exact: true}).click()
  await expect(page.frameLocator('iframe[title="Word 文档预览"]').getByText('论文正文 6', {exact: true})).toBeVisible()
  const sourceRow = tree.getByRole('button', {name: sourceName, exact: true})
  await expect(sourceRow).toBeInViewport({ratio: 1})
  await expect(sourceRow).toHaveAttribute('aria-current', 'true')
  await expect(paperRow).not.toHaveAttribute('aria-current', 'true')
  await expect(currentRow).toHaveCount(1)
  await expect.poll(scrollPosition).toBeGreaterThan(paperScrollPosition)
  await page.getByRole('button', {name: '设置', exact: true}).click()
  await page.getByRole('button', {name: '通用', exact: true}).click()
  await page.getByLabel('界面色调').selectOption('night')
  await page.getByRole('button', {name: '关闭设置'}).click()
  await expect(sourceRow).toHaveCSS('background-color', 'rgb(81, 66, 62)')
  if (process.env.EIAGENT_WORKSPACE_LINK_SCREENSHOTS) {
    await page.screenshot({path: join(process.env.EIAGENT_WORKSPACE_LINK_SCREENSHOTS, 'night.png')})
  }

  reply = [
    `文件位于 ${originals}。`,
    ...papers.map(name => `- [${name}](./${encodeURI(`${originals}/${name}`)})`),
    `- [所在目录](./${encodeURI(originals)})`,
    '- [越界文件](../外部.docx)',
    '- [猜测的文件](./交付文档/没有核实.docx)',
  ].join('\n')
  await permission.selectOption('只读')
  assert.deepEqual(JSON.parse(await run('list_files', {directory: originals, format: 'docx'})).sort(),
    papers.map(name => `${originals}/${name}`))
  const paperList = page.locator('.reply').last()
  await expect(paperList.getByRole('link')).toHaveCount(6)
  assert.ok(messages.some(message => message.role === 'system' && message.content.includes('逐个列出')))
  const papersPreview = page.frameLocator('iframe[title="Word 文档预览"]')
  for (const [i, name] of papers.entries()) {
    await paperList.getByRole('link', {name, exact: true}).click()
    await expect(papersPreview.getByText(`论文正文 ${i + 1}`, {exact: true})).toBeVisible()
  }
  const paperLink = page.locator('.reply').nth(plainReplyPosition + 1).getByRole('link', {name: papers[0], exact: true})
  reply = '说明见 `直接读取的笔记.md`。'
  await writeFile(join(workspace, '直接读取的笔记.md'), '# 原有的项目笔记')
  assert.match(await run('read_text', {path: '直接读取的笔记.md'}), /原有的项目笔记/)
  await expect(page.getByRole('link', {name: '直接读取的笔记.md', exact: true})).toBeVisible()
  await permission.selectOption('全部同意')
  reply = '已完成本轮操作'
  assert.match(await run('write_file', {path: '分析.py', text: 'print("分析")'}), /请将新建文件/)
  await assert.rejects(readFile(join(workspace, '分析.py')), {code: 'ENOENT'})
  const script = '代码/分析.py'
  reply = '已保存 `代码/分析.py`。'
  assert.equal(JSON.parse(await run('write_file', {path: script, text: 'print("分析")'})).path, script)
  assert.equal(await readFile(join(workspace, script), 'utf8'), 'print("分析")')
  const codeLink = page.getByRole('link', {name: script, exact: true})
  await codeLink.press('Enter')
  await expect(page.getByRole('tab', {name: '分析.py', exact: true})).toHaveAttribute('aria-selected', 'true')
  const table = '交付文档/实验 结果.csv'
  reply = '已保存 [实验表](./交付文档/实验%20结果.csv)，以及 `未生成.csv`。'
  const programResult = await run('run_program', {program: process.execPath,
    args: ['-e', 'require("node:fs").writeFileSync(process.argv[1], "组别,得分\\nA,2")', table],
    output_files: [table, '交付文档/未生成.csv']})
  assert.equal(JSON.parse(programResult).exitCode, 0)
  await expect(page.getByRole('link', {name: '未生成.csv', exact: true})).toHaveCount(0)
  await page.getByRole('link', {name: '实验表', exact: true}).click()
  await expect(page.getByRole('tab', {name: '实验 结果.csv', exact: true})).toHaveAttribute('aria-selected', 'true')
  reply = '已完成本轮操作'
  assert.match(await run('run_program', {program: process.execPath, args: ['-e', '0'], new_documents: ['误存.docx']}), /请将新建文件/)

  assert.match(await run('write_document', draft), /待审阅/)
  await assert.rejects(readFile(destination), {code: 'ENOENT'})
  await discard.click()
  await expect(changes).toHaveCount(0)
  await assert.rejects(readFile(destination), {code: 'ENOENT'})
  reply = `请审阅 [中文新稿](${encodeURI(output)})。文件是 \`新建.docx\`，路径为 ./${output}。\n\n[外部来源](https://example.org/) [不存在](../越界.docx)\n\n\`\`\`text\n${output}\n\`\`\``
  const toolResult = await run('write_document', draft)
  const documentLink = page.getByRole('link', {name: '中文新稿', exact: true})
  await expect(documentLink).toHaveCount(0)
  reply = '已完成本轮操作'
  await expect(changes.getByRole('button', {name: output, exact: true})).toBeVisible()
  const aligned = () => page.evaluate(() => {
    const review = document.querySelector('.composerChanges').getBoundingClientRect()
    const composer = document.querySelector('.composer').getBoundingClientRect()
    return Math.max(Math.abs(review.left - composer.left), Math.abs(review.right - composer.right))
  })
  await expect.poll(aligned).toBeLessThanOrEqual(1)
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(650, 900))
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThanOrEqual(680)
  await expect.poll(aligned).toBeLessThanOrEqual(1)
  await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].setSize(1440, 900))
  assert.match(await run('read_document', {}), /待审阅.*交付文档\/新建\.docx/)
  await permission.selectOption('只读')
  await keep.click()
  await expect(page.getByRole('alert')).toContainText('当前权限为只读')
  await assert.rejects(readFile(destination), {code: 'ENOENT'})
  await permission.selectOption('全部同意')
  const other = join(data, '其他工作区')
  await mkdir(join(other, '交付文档'), {recursive: true})
  await mkdir(join(other, originals), {recursive: true})
  await writeFile(join(other, originals, papers[0]), await readFile(join(workspace, originals, papers[1])))
  await choose(other, '其他工作区')
  await expect(plainPaper).toHaveCount(0)
  await expect(keep).toHaveCount(0)
  await expect(paperLink).toHaveCount(0)
  await assert.rejects(readFile(join(other, output)), {code: 'ENOENT'})
  await choose(workspace, '新工作区')
  await expect(permission).toHaveValue('询问我')
  await permission.selectOption('全部同意')
  await writeFile(destination, '同名文件')
  await keep.click()
  await expect(page.getByRole('alert')).toContainText('同名文件')
  assert.equal(await readFile(destination, 'utf8'), '同名文件')
  await rm(destination)
  const iteration = page.getByRole('dialog', {name: '文档迭代'})
  const comparison = page.getByRole('button', {name: '查看文档前后对比', exact: true})
  const frame = page.frameLocator('iframe[title="docx-diff Word 审阅"]')
  const apply = () => frame.getByRole('button', {name: '应用建议', exact: true}).click()
  const closeReview = () => iteration.getByRole('button', {name: '关闭文档迭代'}).click()
  const openPending = () => changes.getByRole('button', {name: output, exact: true}).click()
  const documentXml = async () => (await JSZip.loadAsync(await readFile(destination))).file('word/document.xml').async('string')
  await openPending()
  await frame.getByRole('button', {name: '全部接受', exact: true}).click()
  await frame.getByRole('dialog').getByRole('button', {name: '全部接受', exact: true}).click()
  await apply()
  await expect(changes).toHaveCount(0)
  await closeReview()
  assert.match(await documentXml(), /中文新稿.*第二段/s)
  const deliveryComparisons = comparison.filter({hasText: draft.name})
  await expect(deliveryComparisons.last().locator('[data-outcome="accepted"]')).toHaveText('全部接受')
  assert.ok(toolResult.includes(output))
  await page.getByRole('button',{name:'成果',exact:true}).click()
  const results=page.getByLabel('任务成果',{exact:true})
  await expect(results.getByText(/历史版本/)).toBeVisible()
  await expect(results.locator('.resultName').filter({hasText:draft.name}).first()).toBeVisible()
  await page.getByRole('button',{name:'关闭成果'}).click()
  await expect(page.getByRole('button', {name: '查看已应用文档'})).toContainText(output)
  await expect(documentLink).toHaveAttribute('title', output)
  await expect(page.getByRole('link', {name: '新建.docx', exact: true})).toBeVisible()
  await expect(page.getByRole('link', {name: './'+output, exact: true})).toHaveCount(1)
  await expect(page.getByRole('link', {name: '不存在', exact: true})).toHaveCount(0)
  await expect(page.locator('.markdown a').filter({hasText:/^外部来源$/})).toHaveAttribute('href', 'https://example.org/')
  await page.getByRole('button', {name: '关闭预览栏'}).click()
  await documentLink.click()
  const wordPreview = page.frameLocator('iframe[title="Word 文档预览"]')
  await expect(wordPreview.getByText('中文新稿', {exact: true})).toBeVisible()
  await documentLink.hover()
  await expect(documentLink).toHaveCSS('text-decoration-line', 'underline')
  await page.getByRole('link', {name: '新建.docx', exact: true}).click()
  await expect(page.getByRole('tab', {name: '新建.docx', exact: true})).toHaveCount(1)
  await expect(tree.getByRole('button', {name: '交付文档', exact: true})).toHaveAttribute('aria-expanded', 'true')
  await expect(tree.getByRole('button', {name: '新建.docx', exact: true})).toHaveAttribute('aria-current', 'true')
  await assert.rejects(readFile(join(workspace, draft.name)), {code: 'ENOENT'})
  reply = '已保存新建.docx。'
  assert.equal(JSON.parse(await run('read_document', {})).path, output)
  await expect(page.locator('.reply').last().getByRole('link', {name: '新建.docx', exact: true})).toBeVisible()
  const firstVersion = await readFile(destination)
  reply = `待审阅 [巡检续稿](./${output})。`
  assert.match(await run('write_document', {replacements: [{paragraph: 1, text: '追加复查时间'}], text: '拒绝的段落'}),
    /更新.*交付文档\/新建\.docx/)
  assert.deepEqual(await readFile(destination), firstVersion)
  await openPending()
  await frame.locator('.change-card').filter({hasText: '拒绝的段落'})
    .getByRole('button', {name: '拒绝', exact: true}).click()
  await apply()
  await expect(changes).toHaveCount(0)
  await closeReview()
  assert.match(await documentXml(), /追加复查时间/)
  assert.doesNotMatch(await documentXml(), /拒绝的段落/)
  await expect(wordPreview.getByText('追加复查时间', {exact: true})).toBeVisible()
  await expect(deliveryComparisons.last().locator('[data-outcome="partial"]')).toHaveText('部分接受')
  const revisionLink = page.getByRole('link', {name: '巡检续稿', exact: true})
  await revisionLink.click()
  await expect(tree.getByRole('button', {name: '新建.docx', exact: true})).toHaveAttribute('aria-current', 'true')
  await deliveryComparisons.last().click()
  await expect(frame.getByRole('button', {name: '全部接受', exact: true})).toBeVisible()
  await closeReview()
  await expect(deliveryComparisons.last().locator('[data-outcome="partial"]')).toHaveText('部分接受')

  const revisedVersion = await readFile(destination)
  reply = '请审阅此次修改。'
  assert.match(await run('write_document', {text: '全部拒绝时不写入'}), /更新/)
  await openPending()
  await frame.getByRole('button', {name: '全部拒绝', exact: true}).click()
  await frame.getByRole('dialog').getByRole('button', {name: '全部拒绝', exact: true}).click()
  await apply()
  await expect(changes).toHaveCount(0)
  await closeReview()
  await expect(deliveryComparisons.last().locator('[data-outcome="rejected"]')).toHaveText('全部拒绝')
  assert.deepEqual(await readFile(destination), revisedVersion)

  assert.match(await run('write_document', {text: '基于旧版的建议'}), /更新/)
  await permission.selectOption('只读')
  await keep.click()
  await expect(page.getByRole('alert')).toContainText('当前权限为只读')
  await permission.selectOption('全部同意')
  await writeFile(destination, firstVersion)
  await keep.click()
  await expect(page.getByRole('alert')).toContainText('磁盘文件已修改')
  assert.deepEqual(await readFile(destination), firstVersion)
  await discard.click()
  await writeFile(destination, revisedVersion)

  const protectedPath = '交付文档/原有底稿.md'
  await writeFile(join(workspace, protectedPath), '# 原有底稿\n')
  assert.match(await run('open_document', {path: protectedPath}), /已切换/)
  assert.match(await run('write_document', {text: '# 任务内的新版\n'}), /只更新任务内工作稿/)
  await keep.click()
  await expect(changes).toHaveCount(0)
  assert.equal(await readFile(join(workspace, protectedPath), 'utf8'), '# 原有底稿\n')
  assert.match(await run('open_document', {path: output}), /已切换/)

  await writeFile(join(other, output), '另一个工作区的同名文件')
  await choose(other, '其他工作区')
  await expect(documentLink).toHaveCount(0)
  assert.equal(await readFile(join(other, output),'utf8'),'另一个工作区的同名文件')
  await choose(workspace, '新工作区')
  await expect(permission).toHaveValue('询问我')
  const pendingWrite = run('write_file', {path:'代码/项目隔离.txt',text:'原目录'})
  const allow = page.getByRole('button',{name:'允许这一次',exact:true})
  await allow.waitFor()
  await choose(other, '其他工作区')
  await expect(allow).toHaveCount(0)
  await choose(workspace, '新工作区')
  await allow.click()
  await pendingWrite
  await expect(page.getByRole('button',{name:'发送',exact:true})).toBeVisible()
  assert.equal(await readFile(join(workspace,'代码','项目隔离.txt'),'utf8'),'原目录')
  await assert.rejects(readFile(join(other,'代码','项目隔离.txt')), {code:'ENOENT'})
  await page.evaluate(async (folderPath) => {
    const connection = indexedDB.open('eiagent.conversations', 1)
    const db = await new Promise((resolve, reject) => {
      connection.onsuccess = () => resolve(connection.result)
      connection.onerror = () => reject(connection.error)
    })
    try {
      const transaction = db.transaction('history', 'readwrite', {durability: 'strict'})
      const store = transaction.objectStore('history')
      const request = store.get('current')
      await new Promise((resolve, reject) => {
        request.onsuccess = () => {
          const state = request.result
          const message = state.tasks.flatMap(task => task.messages).find(message => !message.user && message.text.includes(folderPath))
          if (!message?.replyWorkspace || message.workspaceOutputs?.length) {
            reject(Error('Expected saved reply with plain paths only'))
            return
          }
          delete message.replyWorkspace
          store.put(state, 'current')
        }
        transaction.oncomplete = resolve
        transaction.onabort = () => reject(transaction.error)
      })
    } finally {db.close()}
  }, folderPath)
  await app.close()
  app = await launch()
  const restored = await app.firstWindow()
  page = restored
  await restored.route('https://example.test/v1/chat/completions', mockAgent)
  const restoredLink = restored.getByRole('link', {name: '中文新稿', exact: true})
  await restored.locator('.workspaceIdentity strong').filter({hasText:'新工作区'}).waitFor()
  await restored.locator('.reply').nth(plainReplyPosition).getByRole('link', {name: papers[0], exact: true}).click()
  await expect(restored.frameLocator('iframe[title="Word 文档预览"]').getByText('论文正文 1', {exact: true})).toBeVisible()
  await restoredLink.click()
  const restoredPreview = restored.frameLocator('iframe[title="Word 文档预览"]')
  await expect(restoredPreview.getByText('追加复查时间', {exact: true})).toBeVisible()
  await expect(restored.locator('.documentReviewEntries [data-outcome="partial"]')).toContainText('部分接受')
  await restored.getByLabel('权限模式').selectOption('全部同意')
  assert.match(await run('write_document', {text: '重启后再次更新'}), /更新.*交付文档\/新建\.docx/)
  await restored.getByRole('region', {name: '待审文件改动'}).getByRole('button', {name: '保留', exact: true}).click()
  await expect(restoredPreview.getByText('重启后再次更新', {exact: true})).toBeVisible()
  assert.match(await documentXml(), /追加复查时间.*重启后再次更新/s)
  await rm(destination)
  await restoredLink.click()
  await expect(restored.getByRole('alert').filter({hasText: '文件已移动、删除或无法读取'})).toBeVisible()

  const menu=restored.getByLabel('任务操作',{exact:true})
  await menu.selectOption('memory')
  await restored.getByLabel('项目记忆内容').fill('实验温度 25 度')
  await restored.getByRole('button',{name:'保存项目记忆'}).click()
  await restored.getByRole('button', {name:'新建任务', exact:true}).click()
  await restored.getByLabel('权限模式').selectOption('全部同意')
  const grouped = '交付文档/结果复核/结论.md'
  assert.match(await run('write_document', {name:'结论.md',text:'# 分析结果',delivery_folder:'结果复核'}), /结果复核\/结论.md/)
  assert.ok(JSON.stringify(messages).includes('实验温度 25 度'))
  await assert.rejects(readFile(join(workspace,grouped)), {code:'ENOENT'})
  await expect(restored.locator('.taskDeliveries')).toHaveCount(0)
  await restored.getByRole('region', {name:'待审文件改动'}).getByRole('button', {name:'保留',exact:true}).click()
  await expect.poll(async () => readFile(join(workspace,grouped),'utf8').catch(()=>'' )).toContain('分析结果')
  await expect(restored.locator('.taskDeliveries')).toContainText(grouped)
  await menu.selectOption('branch')
  await expect(restored.locator('.chat .panehead h1')).toContainText('分支')
  await expect(restored.locator('.taskDeliveries')).toHaveCount(0)
  await expect(restored.getByLabel('权限模式')).toHaveValue('询问我')
  const createTask=restored.locator('button.new')
  const retain=restored.getByRole('region',{name:'待审文件改动'}).getByRole('button',{name:'保留',exact:true})
  const competing='交付文档/并发校验.md'
  await createTask.click()
  await restored.getByLabel('权限模式').selectOption('全部同意')
  await run('write_document',{name:'并发校验.md',text:'# first'})
  await expect(retain).toBeVisible()
  await createTask.click()
  await run('write_document',{name:'并发校验.md',text:'# second'})
  await expect(retain).toBeVisible()
  await retain.click()
  await expect.poll(async()=>readFile(join(workspace,competing),'utf8').catch(()=>'' )).toContain('second')
  await restored.locator('.tasklist > div').filter({hasText:'待审阅'}).first().locator('.taskName').click()
  await retain.click()
  await expect(restored.getByRole('alert')).toContainText('同名文件')
  assert.match(await readFile(join(workspace,competing),'utf8'),/second/)
  await expect(restored.locator('.taskDeliveries')).toHaveCount(0)
  await restored.locator('.projectSwitcher').click()
  await restored.locator('#workspace-menu [data-workspace="temporary"]').click()
  await run()
  assert.ok(!JSON.stringify(messages).includes('实验温度 25 度'))
  console.log('PASS DOCX, isolated approval, conflict, delivery, project memory, branch, legacy links')
} finally {
  await app?.close()
  await rm(data, {recursive: true, force: true})
}
