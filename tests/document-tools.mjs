import assert from 'node:assert/strict'
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
import JSZip from 'jszip'

const data = await mkdtemp(join(tmpdir(), 'eiagent-documents-test-'))
const packagedExecutable = process.env.EIAGENT_TEST_EXECUTABLE
const launch = () => _electron.launch({
  ...(packagedExecutable ? {executablePath: resolve(packagedExecutable)} : {}),
  args: [...(packagedExecutable ? [] : ['desktop/main.mjs']), '--user-data-dir=' + data],
  timeout: 20_000,
})
let app
try {
  app = await launch()
  const page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  await page.getByRole('button', {name: '配置模型'}).click()
  for (const [label, value] of [
    ['供应商名称', 'Mock'], ['API 基础地址', 'https://example.test/v1'],
    ['模型 ID', 'test'], ['API 密钥', 'test'],
  ]) await page.getByLabel(label, {exact: true}).fill(value)
  await page.getByRole('button', {name: '保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText: '供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button', {name: '关闭设置'}).click()
  await page.getByRole('dialog', {name: '设置', exact:true}).waitFor({state: 'hidden'})

  let command
  let repairDocument
  let packed
  let toolResult
  let tools
  await page.route('https://example.test/v1/chat/completions', async route => {
    const request = route.request().postDataJSON()
    tools = request.tools.map(tool => tool.function.name)
    const last = request.messages.at(-1)
    let message = {content: '已完成本轮操作'}
    let calls=last.role==='system'&&last.content.includes('缺少原稿')?repairDocument?.(last.content):last.role==='user'?command:undefined
    if (last.role === 'tool') {
      toolResult = last.content
      if(last.content.startsWith('{"ref":')&&JSON.parse(last.content).tool==='read_result'){
        const {ref}=JSON.parse(last.content)
        packed={ref,text:''}
        calls={name:'read_result',args:{ref,length:6000}}
      }else if(packed){
        const part=JSON.parse(last.content)
        packed.text+=part.text
        if(part.nextOffset)calls={name:'read_result',args:{ref:packed.ref,length:6000,offset:part.nextOffset}}
        else{toolResult=packed.text;packed=undefined}
      }
      const state=last.content.startsWith('{"id":')?JSON.parse(last.content):undefined
      if(state?.running)calls={name:'process_status',args:{id:state.id}}
    }
    if (calls) message = {content: null, tool_calls: [calls].flat().map(({name, args}, index) => ({
      id: 'document-' + index, type: 'function', function: {name, arguments: JSON.stringify(args)},
    }))}
    await route.fulfill({json: {choices: [{message}]}})
  })
  const menu = page.getByRole('button', {name: '文件', exact: true})
  const permission = page.getByLabel('权限模式')
  const send = page.getByRole('button', {name: '发送', exact: true})
  const editor = page.getByLabel('消息', {exact: true})
  const iteration = page.getByRole('dialog', {name: '文档迭代'})
  const replies = page.locator('.messages .reply')
  const reviewButton = (scope = page) => scope.getByRole('button', {name: '审阅文档建议', exact: true})
  await permission.selectOption('全部同意')

  async function run(name, args) {
    command = {name, args}
    toolResult = undefined
    await editor.fill('处理当前工作稿')
    await send.click()
    await send.waitFor()
    return toolResult
  }
  async function importTemplate(name, buffer) {
    if(await page.getByRole('button',{name:'查看工作稿'}).count()){
      page.once('dialog', dialog => dialog.accept())
    }
    await menu.click()
    const selection = page.waitForEvent('filechooser')
    await page.getByRole('button', {name: '导入文档或模板'}).click()
    await (await selection).setFiles({name, mimeType: 'application/octet-stream', buffer})
    await page.getByRole('button', {name: '查看工作稿'}).waitFor()
  }
  async function expandChanges(){
    const panel=page.locator('.composerChanges')
    if(!await panel.evaluate(el=>el.open))await panel.locator(':scope > summary').click()
  }
  async function review(text, decision, word = false) {
    await expandChanges()
    const changes = page.getByRole('region', {name: '待审文件改动'})
    await expect(changes.getByRole('button', {name: '保留', exact: true}).first()).toBeVisible()
    await expect(changes.getByRole('button', {name: '撤销', exact: true}).first()).toBeVisible()
    await reviewButton(page.locator('.messages')).click()
    let reviewPanel = iteration
    if (word) {
      const frame = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
      await expect(frame.getByRole('region', {name: '原稿', exact: true})).toBeVisible({timeout: 45_000})
      const resize = iteration.getByRole('button', {name: '调整文档窗口大小'})
      const reviewFrame = iteration.locator('iframe[title="docx-diff Word 审阅"]')
      const originalSize = await iteration.boundingBox()
      const originalFrame = await reviewFrame.boundingBox()
      const divider = frame.getByRole('separator', {name: '调整原稿和改良稿宽度'})
      const changesDivider = frame.getByRole('separator', {name: '调整改动列表宽度'})
      const changesPanel = frame.getByRole('complementary', {name: '改动列表'})
      const changesWidth = (await changesPanel.boundingBox()).width
      const changesGrip = await changesDivider.boundingBox()
      await page.mouse.move(changesGrip.x + changesGrip.width / 2, changesGrip.y + 32)
      await page.mouse.down()
      await page.mouse.move(changesGrip.x - 70, changesGrip.y + 32, {steps: 5})
      await page.mouse.up()
      assert.ok((await changesPanel.boundingBox()).width > changesWidth)
      await changesDivider.dblclick()
      assert.equal((await changesPanel.boundingBox()).width, changesWidth)
      const originalPane = frame.getByRole('region', {name: '原稿', exact: true})
      const revisedPane = frame.getByRole('region', {name: 'AI 改良稿', exact: true})
      const leftWidth = (await originalPane.boundingBox()).width
      const rightWidth = (await revisedPane.boundingBox()).width
      const split = await divider.boundingBox()
      await page.mouse.move(split.x + split.width / 2, split.y + 32)
      await page.mouse.down()
      await page.mouse.move(split.x + split.width / 2 + 95, split.y + 32, {steps: 5})
      await page.mouse.up()
      assert.ok((await originalPane.boundingBox()).width > leftWidth)
      assert.ok((await revisedPane.boundingBox()).width < rightWidth)
      await divider.press('Home')
      await expect(divider).toHaveAttribute('aria-valuenow', '25')
      await divider.press('ArrowRight')
      await expect(divider).toHaveAttribute('aria-valuenow', '30')
      await divider.dblclick()
      await expect(divider).toHaveAttribute('aria-valuenow', '50')
      async function dragResize(dx, dy) {
        const grip = await resize.boundingBox()
        const x = grip.x + grip.width / 2
        const y = grip.y + grip.height / 2
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + dx, y + dy, {steps: 5})
        await page.mouse.up()
      }
      await dragResize(-54, -42)
      const smaller = await iteration.boundingBox()
      assert.ok(smaller.width < originalSize.width && smaller.height < originalSize.height)
      const smallerFrame = await reviewFrame.boundingBox()
      assert.ok(smallerFrame.width < originalFrame.width && smallerFrame.height < originalFrame.height)
      await dragResize(85, 54)
      const larger = await iteration.boundingBox()
      assert.ok(larger.width > smaller.width && larger.height > smaller.height)
      const viewport = await page.evaluate(() => ({width: innerWidth, height: innerHeight}))
      assert.ok(larger.x >= 0 && larger.x + larger.width <= viewport.width)
      assert.ok(larger.y >= 0 && larger.y + larger.height <= viewport.height)
      await resize.dblclick()
      assert.deepEqual(await iteration.boundingBox(), originalSize)
      await iteration.getByRole('button', {name: '最大化文档窗口'}).click()
      const maximized = await iteration.boundingBox()
      assert.equal(maximized.width, viewport.width - 24)
      assert.equal(maximized.height, viewport.height - 24)
      await iteration.getByRole('button', {name: '恢复文档窗口'}).click()
      assert.deepEqual(await iteration.boundingBox(), originalSize)
      await expect(frame.getByRole('button', {name: '全部接受', exact: true})).toBeVisible()
      await expect(frame.getByTestId('changes-totals')).toContainText('待审阅')
      await expect(frame.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText(text)
      reviewPanel = frame
    } else {
      await expect(iteration.getByRole('region', {name: '差异审阅'})).toContainText(text)
    }
    await reviewPanel.getByRole('button', {name: decision}).click()
    if (word) await expect(iteration.locator('iframe[title="docx-diff Word 审阅"]')).toHaveCount(0, {timeout: 20_000})
    await iteration.getByRole('button', {name: '关闭文档迭代'}).click()
    await expect(reviewButton()).toHaveCount(0)
  }
  async function download() {
    await page.getByRole('button', {name: '查看工作稿'}).click()
    const link = page.getByRole('link', {name: '下载文件', exact: true})
    const name = await link.getAttribute('download')
    const destination = join(data, name)
    await rm(destination, {force: true})
    await app.evaluate(({BrowserWindow}, path) => {
      BrowserWindow.getAllWindows()[0].webContents.session.once('will-download', (_, item) => item.setSavePath(path))
    }, destination)
    await link.click()
    await expect.poll(async () => (await readFile(destination).catch(()=>null))?.length).toBeGreaterThan(0)
    return {name, bytes: await readFile(destination)}
  }

  await editor.fill('保留普通聊天草稿')
  command = {name: 'write_document', args: {name: '笔记.md', text: '# 初稿\n'}}
  await permission.selectOption('询问我')
  await page.getByRole('button',{name:'文件',exact:true}).click()
  await page.getByRole('button', {name: '文档迭代', exact: true}).click()
  await expect(page.locator('dialog:modal')).toHaveAccessibleName('文档迭代')
  await expect(iteration.getByRole('textbox')).toHaveCount(0)
  await expect(iteration.getByRole('button', {name: '提交文档要求'})).toHaveCount(0)
  await iteration.getByRole('button', {name: '返回任务对话'}).click()
  await expect(iteration).toHaveCount(0)
  await expect(editor).toHaveValue('保留普通聊天草稿')
  await expect(editor).toBeFocused()
  await editor.fill('新建笔记.md')
  await send.click()
  await page.getByRole('button', {name: '允许这一次'}).click()
  await expect.poll(() => toolResult).toMatch(/待审阅/)
  const markdownReview = reviewButton(replies.last())
  await expect(markdownReview).toContainText('笔记.md')
  await expect(markdownReview).toContainText('待审阅')
  await markdownReview.press('Enter')
  await expect(iteration.getByRole('region', {name: '差异审阅'})).toContainText('初稿')
  await iteration.press('Escape')
  await expect(markdownReview).toBeFocused()
  await permission.selectOption('全部同意')
  await review('初稿', '应用建议')
  const applied = replies.last().getByRole('button', {name: '查看已应用文档'})
  await expect(applied.locator('[data-outcome="accepted"]')).toHaveText('全部接受')
  await expect(applied).toContainText('笔记.md')
  await applied.click()
  const savedVersion = page.getByRole('dialog', {name: '文档版本'})
  await expect(savedVersion.getByText('初稿', {exact: true})).toBeVisible()
  await savedVersion.press('Escape')
  assert.deepEqual(await download(), {name: '笔记.md', bytes: Buffer.from('# 初稿\n')})
  assert.match(await run('write_document', {text: '# 拟修改\n'}), /待审阅/)
  await reviewButton(replies.last()).click()
  await iteration.getByRole('button',{name:'并排预览'}).click()
  await expect(iteration.getByRole('region',{name:'原稿',exact:true})).toContainText('初稿')
  await expect(iteration.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('拟修改')
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const composerChanges = page.getByRole('region', {name: '待审文件改动'})
  await expandChanges()
  await composerChanges.getByRole('button', {name:'撤销', exact:true}).click()
  await expect(composerChanges).toHaveCount(0)
  await expect(page.getByRole('button', {name:'查看已放弃的建议稿'})).toBeVisible()
  await expect(replies.last().getByRole('button', {name: '查看已放弃的建议稿'})).toContainText('已放弃')
  await expect(replies.last().getByRole('button', {name: '查看文档前后对比'})).toContainText('笔记.md')
  assert.match(await run('read_document', {}), /初稿/)
  await expect(reviewButton()).toHaveCount(0)

  await importTemplate('结构.md', Buffer.from('# 模板标题\n\n## 摘要\n'))
  assert.match(await run('read_document', {}), /## 摘要/)
  assert.match(await run('write_document', {text: '# 模板标题\n\n## 摘要\n中文摘要\n'}), /待审阅/)
  await expandChanges()
  await composerChanges.getByRole('button', {name:'保留', exact:true}).click()
  await expect(composerChanges).toHaveCount(0)
  assert.equal((await download()).bytes.toString(), '# 模板标题\n\n## 摘要\n中文摘要\n')

  const zip = new JSZip()
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', `<w:document xmlns:w="${word}"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>原始摘要</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>表格原值</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:sectPr><w:cols w:num="2"/></w:sectPr></w:body></w:document>`)
  const workspace = join(data, '测试工作区')
  const noise = join(workspace, '0-实验环境')
  const delivery = join(workspace, '论文交付')
  await mkdir(noise, {recursive:true})
  await mkdir(delivery)
  await Promise.all(Array.from({length:501}, (_,i)=>writeFile(join(noise,`实验文件${i}.txt`),'')))
  const wordPath = join(delivery,'论文.docx')
  const original = await zip.generateAsync({type:'nodebuffer'})
  await writeFile(wordPath, original)
  const supplementPath = join(workspace, '补充.docx')
  await writeFile(supplementPath, original)
  await writeFile(join(delivery,'说明.md'), '交付说明')
  await writeFile(join(workspace,'项目说明.unknown'), '工作区内的文本')
  const external = join(data,'外部参考.docx')
  await writeFile(external, original)
  await writeFile(join(workspace,'不是文本.data'), Buffer.from([0,1,2,3]))
  const utf16 = join(data,'术语表')
  await writeFile(utf16, Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('工作区外的中文','utf16le')]))
  const longText = join(workspace,'长笔记')
  await writeFile(longText, '甲'.repeat(65_535)+'😀乙')
  const pdf = join(delivery,'报告.pdf')
  await copyFile('tests/fixtures/methods.pdf',pdf)
  await app.evaluate(({dialog}, directory) => {
    dialog.showOpenDialog = async () => ({canceled:false, filePaths:[directory]})
  },workspace)
  await page.getByRole('button',{name:'选择工作空间'}).click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await page.locator('.workspaceIdentity strong').filter({hasText:'测试工作区'}).waitFor()
  await page.locator('.taskName').first().hover()
  await page.getByRole('button',{name:'重命名任务',exact:true}).click()
  await page.getByLabel('任务名称',{exact:true}).fill('主文档测试')
  await page.getByRole('button',{name:'保存名称',exact:true}).click()
  // Switching from temporary chat must not implicitly import its working copy.
  await permission.selectOption('全部同意')
  assert.match(await run('read_document',{}),/当前任务没有已应用的工作稿/)
  await importTemplate('结构.md', Buffer.from('# 模板标题\n\n## 摘要\n中文摘要\n'))
  const script='scripts/example.py'
  await permission.selectOption('询问我')
  const codeWrite=run('write_file',{path:script,text:'print("workspace code")'})
  await page.getByRole('button',{name:'允许这一次',exact:true}).click()
  assert.equal(JSON.parse(await codeWrite).path,script)
  const codeReview={hasText:'已允许写入'}
  const fileReviews=page.getByRole('group',{name:'已审阅文件'})
  await expect(fileReviews.filter(codeReview)).toContainText(script)
  await expect(fileReviews.filter(codeReview).locator('[data-outcome="accepted"]')).toBeVisible()
  const deniedWrite=run('write_file',{path:script,text:'不应写入'})
  await page.getByRole('region',{name:'工具调用确认'}).getByRole('button',{name:'拒绝',exact:true}).click()
  assert.match(await deniedWrite,/用户拒绝/)
  await expect(fileReviews.filter({hasText:'已拒绝写入'}).locator('[data-outcome="rejected"]')).toBeVisible()
  assert.equal(await readFile(join(workspace,script),'utf8'),'print("workspace code")')
  await permission.selectOption('全部同意')
  const execution=JSON.parse(await run('run_program',{program:process.platform==='win32'?'py':'python3',args:[script]}))
  const result=execution.running?JSON.parse(await run('process_status',{id:execution.id})):execution
  assert.equal(result.exitCode,0)
  assert.match(result.output,/workspace code/)
  const firstScriptWord='scripts/程序初稿.docx'
  const generated = await JSZip.loadAsync(original)
  generated.file('word/document.xml', (await generated.file('word/document.xml').async('string')).replace('原始摘要','程序首稿正文'))
  const firstWordBytes=await generated.generateAsync({type:'base64'})
  const firstRun=JSON.parse(await run('run_program',{program:process.platform==='win32'?'py':'python3',
    args:['-c','import base64,sys,time; from pathlib import Path; time.sleep(1.5); Path(sys.argv[1]).write_bytes(base64.b64decode(sys.argv[2]))',firstScriptWord,firstWordBytes],
    new_documents:[firstScriptWord]}))
  assert.equal(firstRun.exitCode,0)
  const initialComparison=replies.last().getByRole('button',{name:'查看文档前后对比',exact:true})
  await expect(initialComparison).toContainText(firstScriptWord)
  const cardLayout=await initialComparison.evaluate(card=>{
    const grid=card.parentElement
    const copy=card.cloneNode(true)
    const previousWidth=grid.style.width
    grid.append(copy)
    try{
      grid.style.width='560px'
      const wide=card.offsetTop===copy.offsetTop&&card.offsetLeft!==copy.offsetLeft
      grid.style.width='220px'
      return {wide,narrow:card.offsetTop<copy.offsetTop&&card.offsetLeft===copy.offsetLeft}
    }finally{
      copy.remove()
      grid.style.width=previousWidth
    }
  })
  assert.deepEqual(cardLayout,{wide:true,narrow:true})
  const documentOverflow=await initialComparison.evaluate(card=>{
    const spacer=document.createElement('div')
    spacer.style.height='200vh'
    card.parentElement.before(spacer)
    try {
      const {scrollHeight,clientHeight}=document.scrollingElement
      return scrollHeight-clientHeight
    } finally {
      spacer.remove()
    }
  })
  assert.equal(documentOverflow,0)
  await initialComparison.click()
  const initialFrame=iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(initialFrame.getByRole('region',{name:'原稿',exact:true})).toBeVisible({timeout:45_000})
  await expect(initialFrame.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('程序首稿正文')
  await expect(initialFrame.getByRole('region',{name:'原稿',exact:true})).not.toContainText('程序首稿正文',{useInnerText:true})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const reviseScript='scripts/revise_document.py'
  await run('write_file',{path:reviseScript,text:[
    'import sys',
    'import time',
    'from io import BytesIO',
    'from pathlib import Path',
    'from zipfile import ZipFile',
    'source = BytesIO(Path("论文交付/论文.docx").read_bytes())',
    'if len(sys.argv) > 2: time.sleep(1.5)',
    'with ZipFile(source) as old, ZipFile(sys.argv[1], "w") as new:',
    '    for name in old.namelist():',
    '        content = old.read(name)',
    '        if name == "word/document.xml":',
    '            content = content.replace("原始摘要".encode(), "程序修改摘要".encode())',
    '        new.writestr(name, content)',
  ].join('\n')})
  const program=process.platform==='win32'?'py':'python3'
  const sourcePath='论文交付/论文.docx'
  const outputPath='scripts/程序修改版.docx'
  let editRun=JSON.parse(await run('run_program',{program,args:[reviseScript,outputPath,'background'],
    document_versions:[{before_path:sourcePath,after_path:outputPath}]}))
  while(editRun.running)editRun=JSON.parse(await run('process_status',{id:editRun.id}))
  assert.equal(editRun.exitCode,0)
  const comparison=page.getByRole('button',{name:'查看文档前后对比',exact:true}).filter({hasText:'程序修改版.docx'})
  await expect(comparison).toContainText('程序修改版.docx')
  await comparison.click()
  const comparisonFrame=iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(comparisonFrame.getByRole('region',{name:'原稿',exact:true})).toContainText('原始摘要',{timeout:45_000})
  await expect(comparisonFrame.getByRole('region',{name:'AI 改良稿',exact:true}).getByRole('insertion')).toHaveText('程序修改')
  await expect(comparisonFrame.getByRole('button',{name:'应用建议',exact:true})).toHaveCount(0)
  if(process.env.EIAGENT_ITERATION_SCREENSHOT)await iteration.screenshot({path:process.env.EIAGENT_ITERATION_SCREENSHOT})
  await comparisonFrame.getByRole('button',{name:'全部接受',exact:true}).click()
  await comparisonFrame.getByRole('dialog').getByRole('button',{name:'全部接受',exact:true}).click()
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await expect(comparison.getByText('全部接受',{exact:true})).toBeVisible()
  await comparison.click()
  await expect(comparisonFrame.getByRole('button',{name:'全部接受',exact:true})).toBeDisabled()
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  assert.deepEqual(await readFile(wordPath),original)
  await run('run_program',{program,args:[reviseScript,sourcePath]})
  const overwriteComparison=replies.last().getByRole('button',{name:'查看文档前后对比',exact:true})
  await overwriteComparison.click()
  await expect(comparisonFrame.getByRole('region',{name:'原稿',exact:true})).toContainText('原始摘要',{timeout:45_000})
  await expect(comparisonFrame.getByRole('region',{name:'AI 改良稿',exact:true}).getByRole('insertion')).toHaveText('程序修改')
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await writeFile(wordPath,original)
  const implicitPath='scripts/读取后另存.docx'
  command=[
    {name:'read_text',args:{path:sourcePath}},
    {name:'run_program',args:{program,args:[reviseScript,implicitPath]}},
  ]
  await editor.fill('先读取原稿，再另存修改')
  await send.click()
  await send.waitFor()
  await expect(replies.last().getByRole('button',{name:'查看文档前后对比'})).toContainText(implicitPath)
  const recoveredPath='scripts/补报版.docx'
  let repaired=false
  repairDocument=issue=>{
    repaired=true
    const id=issue.match(/程序 ([\w-]+)/)?.[1]
    return {name:'process_status',args:{id,document_versions:[{before_path:sourcePath,after_path:recoveredPath}]}}
  }
  await run('run_program',{program,args:[reviseScript,recoveredPath]})
  repairDocument=undefined
  assert.ok(repaired)
  await expect(replies.last().getByRole('button',{name:'查看文档前后对比'})).toContainText(recoveredPath)
  await run('run_program',{program,args:[reviseScript,'scripts/缺少配对.docx']})
  await replies.last().getByRole('button',{name:'补选迭代前文档'}).click()
  await expect(replies.last()).not.toContainText('已完成本轮操作')
  await iteration.getByLabel('迭代前文档').setInputFiles(wordPath)
  await iteration.getByRole('button',{name:'查看对比'}).click()
  await expect(comparisonFrame.getByRole('region',{name:'原稿',exact:true})).toContainText('原始摘要',{timeout:45_000})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await page.getByRole('button',{name:'文件',exact:true}).click()
  await page.getByRole('button',{name:'文档迭代',exact:true}).click()
  await iteration.getByRole('button',{name:'比较两份文档'}).click()
  await iteration.getByLabel('迭代前文档').setInputFiles(wordPath)
  await iteration.getByLabel('迭代后文档').setInputFiles(join(workspace,outputPath))
  await iteration.getByRole('button',{name:'查看对比'}).click()
  await expect(comparisonFrame.getByRole('region',{name:'AI 改良稿',exact:true}).getByRole('insertion')).toHaveText('程序修改',{timeout:45_000})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const pdfOutput='scripts/导出版.pdf'
  await run('run_program',{program,args:['-c','import shutil,sys; shutil.copyfile(sys.argv[1],sys.argv[2])','论文交付/报告.pdf',pdfOutput],
    document_versions:[{before_path:sourcePath,after_path:pdfOutput}]})
  await replies.last().getByRole('button',{name:'查看文档前后对比'}).click()
  await expect(iteration.getByRole('region',{name:'原稿',exact:true})).toContainText('论文.docx')
  await expect(iteration.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('导出版.pdf')
  await expect(iteration.getByRole('region',{name:'AI 改良稿',exact:true}).locator('canvas').first()).toBeVisible({timeout:45_000})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  assert.deepEqual(JSON.parse(await run('list_files',{contains:'.UNKNOWN'})),['项目说明.unknown'])
  assert.equal(JSON.parse(await run('read_text',{path:'项目说明.unknown'})).text,'工作区内的文本')
  assert.match(await run('read_text',{path:'不是文本.data'}),/二进制数据/)
  assert.equal(JSON.parse(await run('read_text',{path:utf16})).text,'工作区外的中文')
  const firstChunk=JSON.parse(await run('read_text',{path:'长笔记'}))
  assert.equal(firstChunk.nextOffset,65_535)
  assert.equal(JSON.parse(await run('read_text',{path:'长笔记',offset:firstChunk.nextOffset})).text,'😀乙')
  assert.match(JSON.parse(await run('read_text',{path:'论文交付/论文.docx'})).text,/原始摘要/)
  assert.match(JSON.parse(await run('read_text',{path:external})).text,/表格原值/)
  const pdfText=JSON.parse(await run('read_text',{path:'论文交付/报告.pdf',page:1}))
  assert.equal(pdfText.format,'pdf')
  assert.ok(pdfText.text.trim())
  assert.match(await run('read_document',{}),/中文摘要/)
  assert.match(await run('read_text',{path:'../术语表'}),/工作区相对路径/)
  await permission.selectOption('询问我')
  command={name:'read_text',args:{path:external}}
  await editor.fill('读取外部 Word')
  await send.click()
  const externalApproval=page.getByRole('region',{name:'工具调用确认'})
  await expect(externalApproval).toContainText(external)
  await externalApproval.getByRole('button',{name:'拒绝',exact:true}).click()
  await send.waitFor()
  assert.match(toolResult,/用户拒绝/)
  await permission.selectOption('全部同意')
  const candidates = JSON.parse(await run('list_files',{directory:'论文交付',format:'docx'}))
  assert.deepEqual(candidates,['论文交付/论文.docx'])
  assert.equal(JSON.parse(await run('list_files',{})).length,500)
  assert.match(await run('open_document',{path:'../论文.docx'}),/工作区相对路径/)
  assert.match(await run('open_document',{path:'论文交付/不存在.docx'}),/未找到/)
  assert.match(await run('read_document',{}),/中文摘要/)
  await permission.selectOption('AI 自行决定')
  command={name:'open_document',args:{path:candidates[0]}}
  await editor.fill('切换到底稿')
  await send.click()
  await page.getByRole('button',{name:'拒绝',exact:true}).click()
  await send.waitFor()
  assert.match(toolResult,/用户拒绝/)
  await permission.selectOption('全部同意')
  assert.match(await run('open_document',{path:candidates[0]}),/已切换/)
  assert.match(await run('read_document',{previous:true}),/中文摘要/)
  assert.match(await run('read_document', {}), /Heading1/)
  assert.match(await run('write_document', {replacements: [{paragraph: 1, text: '取消这轮替换'}]}), /待审阅/)
  await reviewButton(page.locator('.messages')).click()
  const rejection = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  const changeCards = rejection.getByTestId('changes-list').getByTestId('change-card')
  const rejectedChange = changeCards.filter({hasText: '取消这轮替换'})
  await expect(rejection.locator('html')).toHaveAttribute('lang', 'zh-CN', {timeout: 45_000})
  await expect(rejectedChange.locator('.change-card__kind')).toHaveText('新增')
  await rejection.getByRole('button', {name: '帮助', exact: true}).click()
  await expect(rejection.getByRole('dialog', {name: '帮助'})).toContainText('键盘快捷键')
  await rejection.getByRole('button', {name: '帮助', exact: true}).click()
  await rejection.getByRole('button', {name: '比较设置', exact: true}).click({timeout: 45_000})
  const comparisonSettings = rejection.getByRole('dialog', {name: '比较设置'})
  await expect(comparisonSettings.getByRole('checkbox', {name: /忽略空白差异/})).toBeVisible()
  await comparisonSettings.getByRole('button', {name: '关闭', exact: true}).click()
  await rejection.getByRole('button', {name: '下载…', exact: true}).click()
  const exportDialog = rejection.getByRole('dialog', {name: '下载审阅后的文档'})
  await expect(exportDialog.getByRole('radio', {name: /接受待审阅改动/})).toBeVisible()
  await exportDialog.getByRole('button', {name: '取消', exact: true}).click()
  await rejectedChange.getByRole('button', {name: '拒绝', exact: true}).click()
  await changeCards.filter({hasText: '原始摘要'}).getByRole('button', {name: '拒绝', exact: true}).click()
  await expect(rejection.getByRole('region', {name: 'AI 改良稿', exact: true}).locator('del.change-rejected').filter({hasText: '原始摘要'})).toBeVisible()
  await rejection.getByRole('button', {name: '应用建议'}).click()
  await expect(iteration.locator('iframe[title="docx-diff Word 审阅"]')).toHaveCount(0, {timeout: 20_000})
  await iteration.getByRole('button', {name: '关闭文档迭代'}).click()
  const rejectedResult = await run('read_document', {})
  assert.match(rejectedResult, /原始摘要/)
  assert.doesNotMatch(rejectedResult, /取消这轮替换/)
  assert.match(await run('write_document', {replacements: [{paragraph: 1, text: '修改摘要'}]}), /待审阅/)
  const revisionReply = replies.nth(await replies.count() - 1)
  await expect(reviewButton(revisionReply)).toContainText('论文.docx')
  assert.match(await run('open_document',{path:candidates[0]}),/先审阅/)
  await expect(reviewButton(revisionReply)).toBeVisible()
  await expect(reviewButton(replies.last())).toHaveCount(0)
  await review('修改', '应用建议', true)
  assert.match(await run('read_document',{previous:true}),/中文摘要/)
  assert.match(await run('write_document', {text: '新增正文'}), /待审阅/)
  await review('新增正文', '应用建议', true)
  const doc = await download()
  const xml = await (await JSZip.loadAsync(doc.bytes)).file('word/document.xml').async('string')
  assert.equal(doc.name, '论文.docx')
  for (const token of ['修改摘要', '新增正文', '表格原值', 'Heading1', '<w:b', 'w:num="2"']) assert.ok(xml.includes(token), token)
  assert.ok(xml.indexOf('新增正文') < xml.indexOf('<w:sectPr'))
  assert.deepEqual(await readFile(wordPath), original)
  assert.match(await run('write_document', {replacements: [{paragraph: 1, text: '保留这次摘要'}], text: '取消这次新增'}), /待审阅/)
  await reviewButton(page.locator('.messages')).click()
  const mixedReview = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await mixedReview.getByTestId('changes-list').getByTestId('change-card').filter({hasText: '取消这次新增'})
    .getByRole('button', {name: '拒绝', exact: true}).click({timeout: 45_000})
  await mixedReview.getByRole('button', {name: '应用建议'}).click()
  await expect(iteration.locator('iframe[title="docx-diff Word 审阅"]')).toHaveCount(0, {timeout: 20_000})
  await iteration.getByRole('button', {name: '关闭文档迭代'}).click()
  const mixedResult = await run('read_document', {})
  assert.match(mixedResult, /保留这次摘要/)
  assert.match(mixedResult, /表格原值/)
  assert.doesNotMatch(mixedResult, /取消这次新增/)

  command = [
    {name: 'write_document', args: {text: '论文单独的修改'}},
    {name: 'open_document', args: {path: '补充.docx'}},
    {name: 'write_document', args: {text: '补充单独的修改'}},
  ]
  await editor.fill('修改论文和补充两份 Word，完成后我再审阅')
  await send.click()
  await send.waitFor()
  const batchReply = replies.last()
  const batchA = reviewButton(batchReply).filter({hasText: '论文.docx'})
  const batchB = reviewButton(batchReply).filter({hasText: '补充.docx'})
  await expect(reviewButton(batchReply)).toHaveCount(2)
  await expandChanges()
  await expect(composerChanges.getByRole('listitem')).toHaveCount(2)
  await composerChanges.getByRole('button', {name:'补充.docx', exact:true}).click()
  const batchFrame = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(batchFrame.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText('补充单独的修改', {timeout: 45_000})
  const choice = iteration.getByLabel('选择待审阅文档')
  await choice.selectOption({label: '论文交付/论文.docx'})
  await expect(batchFrame.getByRole('region', {name: '原稿', exact: true})).toContainText('保留这次摘要', {timeout: 45_000})
  await expect(batchFrame.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText('论文单独的修改')
  await batchFrame.getByRole('button', {name: '应用建议', exact: true}).click()
  await expect(batchFrame.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText('补充单独的修改', {timeout: 45_000})
  await iteration.getByRole('button', {name: '关闭文档迭代'}).click()
  await expect(batchA).toHaveCount(0)
  await expect(batchReply.getByRole('button', {name: '查看已应用文档'})).toContainText('论文.docx')
  await expect(batchB).toBeVisible()
  await expect(composerChanges.getByRole('listitem')).toHaveCount(1)
  await review('补充单独的修改', '放弃建议', true)
  assert.doesNotMatch(await run('read_document', {}), /补充单独的修改/)
  assert.match(await run('open_document', {path: candidates[0]}), /已切换/)
  assert.match(await run('read_document', {}), /论文单独的修改/)
  assert.deepEqual(await readFile(wordPath), original)
  assert.deepEqual(await readFile(supplementPath), original)

  const appliedCard = page.getByRole('button', {name:'查看已应用文档'}).filter({hasText:'论文交付/论文.docx'}).last()
  const liveWord = savedVersion.frameLocator('iframe[title="Word 文档预览"]')
  await appliedCard.click()
  await expect(liveWord.getByText('论文单独的修改', {exact:true})).toBeVisible()
  async function externalWord(title) {
    const edited = await JSZip.loadAsync(original)
    edited.file('word/document.xml', (await edited.file('word/document.xml').async('string')).replace('原始摘要', title))
    await writeFile(wordPath, await edited.generateAsync({type:'nodebuffer'}))
  }
  await externalWord('磁盘手工修改')
  await expect(liveWord.getByText('磁盘手工修改', {exact:true})).toBeVisible()
  await savedVersion.getByRole('button', {name:'查看本轮存档'}).click()
  await expect(liveWord.getByText('论文单独的修改', {exact:true})).toBeVisible()
  await savedVersion.getByRole('button', {name:'关闭文档迭代'}).click()
  await page.getByRole('button', {name:'查看工作稿'}).click()
  await expect(page.frameLocator('iframe[title="Word 文档预览"]').getByText('磁盘手工修改', {exact:true})).toBeVisible()
  assert.match(await run('read_document', {}), /磁盘手工修改/)
  assert.match(await run('open_document', {path:candidates[0]}), /已切换/)
  assert.match(await run('write_document', {text:'外部修改后的建议'}), /待审阅/)
  await externalWord('待审期间又被修改')
  await reviewButton().click()
  const staleReview = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(staleReview.getByRole('region', {name:'原稿', exact:true})).toContainText('磁盘手工修改', {timeout:45_000})
  await staleReview.getByRole('button', {name:'应用建议', exact:true}).click()
  await expect(iteration.getByRole('alert')).toContainText('磁盘文件已修改')
  await staleReview.getByRole('button', {name:'放弃建议', exact:true}).click()
  await iteration.getByRole('button', {name:'关闭文档迭代'}).click()
  assert.match(JSON.parse(await run('read_text',{path:candidates[0]})).text, /待审期间又被修改/)
  await rm(wordPath)
  await appliedCard.click()
  await expect(savedVersion.getByRole('alert')).toContainText('已移动、删除或无法读取')
  await writeFile(wordPath, original)
  await expect(liveWord.getByText('论文单独的修改', {exact:true})).toBeVisible()
  await savedVersion.getByRole('button', {name:'关闭文档迭代'}).click()

  const notesPath = join(delivery,'说明.md')
  assert.match(await run('open_document', {path:'论文交付/说明.md'}), /已切换/)
  assert.match(await run('write_document', {text:'任务中的说明'}), /待审阅/)
  await review('任务中的说明', '应用建议')
  const notesCard = page.getByRole('button', {name:'查看已应用文档'}).filter({hasText:'说明.md'})
  await writeFile(notesPath, '手工更新的说明')
  await notesCard.click()
  await expect(savedVersion.getByText('手工更新的说明', {exact:true})).toBeVisible()
  await savedVersion.getByRole('button', {name:'关闭文档迭代'}).click()
  assert.match(await run('write_document', {text:'依赖旧说明的新稿'}), /先重新读取/)
  command = [
    {name:'read_document', args:{}},
    {name:'write_document', args:{text:'基于手工修改继续'}},
  ]
  await editor.fill('基于磁盘文件继续编辑')
  await send.click()
  await send.waitFor()
  await review('基于手工修改继续', '放弃建议')

  await importTemplate('模板.docx', original)
  assert.match(await run('read_document',{}),/原始摘要/)

  await page.getByRole('button', {name: '新建任务'}).click()
  const formatted = await JSZip.loadAsync(original)
  const formattedXml = (await formatted.file('word/document.xml').async('string')).replace('<w:sectPr>',
    '<w:p><w:r><w:t>保留前缀</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>加粗</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>旧值</w:t></w:r><w:hyperlink w:anchor="details"><w:r><w:t>保留链接</w:t></w:r></w:hyperlink></w:p><w:sectPr>')
  formatted.file('word/document.xml', formattedXml)
  await importTemplate('混合格式.docx', await formatted.generateAsync({type:'nodebuffer'}))
  const inspection = JSON.parse(await run('read_document', {})).paragraphs
  assert.equal(inspection[0].editable, true)
  assert.equal(inspection[1].tableCell, true)
  assert.equal(inspection[2].editable, false)
  assert.equal(inspection[2].exactMatch, true)
  assert.match(await run('write_document', {replacements: [{paragraph: 3, text: '整段覆盖'}]}), /精确替换/)
  assert.match(await run('write_document', {replacements: [{paragraph: 3, match: '前缀加粗', text: '越过格式'}]}), /跨越/)
  assert.match(await run('write_document', {replacements: [{paragraph: 3, match: '不存在', text: '新值'}]}), /未找到/)
  await expect(reviewButton()).toHaveCount(0)
  assert.match(await run('write_document', {replacements: [
    {paragraph: 2, match: '原值', text: '新值'},
    {paragraph: 3, match: '加粗旧值', text: '加粗新值'},
  ]}), /待审阅/)
  await review('加粗新', '应用建议', true)
  const exactXml = await (await JSZip.loadAsync((await download()).bytes)).file('word/document.xml').async('string')
  const exactText = Array.from(exactXml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g), ([, value]) => value).join('')
  assert.match(exactText, /表格新值保留前缀加粗新值保留链接/)
  assert.match(exactXml, /<w:hyperlink\b[^>]*w:anchor="details"/)
  assert.ok(Array.from(exactXml.matchAll(/<w:r(?:\s[^>]*)?>(.*?)<\/w:r>/gs), ([, run]) => run)
    .some(run => /<w:b[\s/>]/.test(run) && /<w:t\b[^>]*>[^<]*新/.test(run)))

  await page.getByRole('button', {name: '新建任务'}).click()
  const grouped = await JSZip.loadAsync(original)
  const oldParagraph = 'Alpha remains unchanged through this sentence. Bravo remains unchanged through another sentence. Charlie finishes here.'
  const newParagraph = 'Delta remains unchanged through this sentence. Echo remains unchanged through another sentence. Foxtrot finishes here.'
  grouped.file('word/document.xml', (await grouped.file('word/document.xml').async('string')).replace('原始摘要', oldParagraph))
  await importTemplate('段落审阅.docx', await grouped.generateAsync({type:'nodebuffer'}))
  assert.match(await run('write_document', {replacements:[
    {paragraph:1, text:newParagraph},
    {paragraph:2, text:'表格更新'},
  ]}), /待审阅/)
  await page.getByRole('button',{name:'设置',exact:true}).click()
  await page.getByRole('button',{name:'通用',exact:true}).click()
  await page.getByLabel('界面色调').selectOption('night')
  await page.getByRole('button',{name:'关闭设置',exact:true}).click()
  await reviewButton().click()
  const groupedReview = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(groupedReview.locator('.app-header')).toHaveCSS('backdrop-filter','none')
  await expect(groupedReview.locator('.theme-toggle')).toHaveCount(0)
  await expect(groupedReview.locator('html')).toHaveAttribute('data-theme','warm')
  await expect(groupedReview.locator('html')).toHaveAttribute('data-eiagent-night','')
  await expect(groupedReview.locator('.app-header')).toHaveCSS('background-color', 'rgb(69, 58, 53)')
  await expect(groupedReview.locator('.doc').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  const groupedCards = groupedReview.getByTestId('changes-list').getByTestId('change-card')
  await expect(groupedCards).toHaveCount(2, {timeout:45_000})
  await expect(groupedCards.locator('.change-card__added').first()).toHaveCSS('color', 'rgb(48, 37, 30)')
  const paragraphCard = groupedCards.filter({hasText:'Alpha'})
  await expect(paragraphCard).toContainText('Foxtrot')
  const editedPanel = groupedReview.getByRole('region', {name:'AI 改良稿', exact:true})
  assert.equal(await paragraphCard.locator('.change-card__removed').textContent(), 'Alpha\nBravo\nCharlie')
  assert.equal(await paragraphCard.locator('.change-card__added').textContent(), 'Delta\nEcho\nFoxtrot')
  const yellow = 'rgb(232, 219, 171)'
  await expect(paragraphCard.locator('.change-card__added')).toHaveCSS('background-color', yellow)
  const editedText = editedPanel.locator('.doc ins').filter({hasText:'Foxtrot'})
  await expect(editedText).toHaveCSS('background-color', yellow)
  await expect(editedText).toHaveCSS('text-decoration-line', 'none')
  const originalText = groupedReview.getByRole('region', {name:'原稿', exact:true}).locator('.doc del').filter({hasText:'Charlie'})
  await expect(originalText).toHaveCSS('background-color', yellow)
  await expect(editedPanel.locator('.doc p span').filter({hasText:/^\s*finishes here\.$/}).first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await paragraphCard.getByRole('button',{name:'拒绝',exact:true}).click()
  await expect(editedPanel.locator('del.change-rejected')).toHaveText(['Alpha','Bravo','Charlie'])
  await paragraphCard.getByRole('button',{name:'接受',exact:true}).click()
  await expect(editedPanel.locator('ins.change-accepted')).toHaveText(['Delta','Echo','Foxtrot'])
  await paragraphCard.getByRole('button',{name:'撤销决定',exact:true}).click()
  await expect(paragraphCard).toContainText('待审阅')
  await expect(editedPanel.locator('ins.change-accepted, del.change-rejected')).toHaveCount(0)
  await paragraphCard.getByRole('button',{name:'拒绝',exact:true}).click()
  await groupedCards.filter({hasText:'格'}).getByRole('button',{name:'接受',exact:true}).click()
  if (process.env.EIAGENT_TEST_WORD === '1') {
    await groupedReview.getByRole('button',{name:'Word 分页预览',exact:true}).click()
    await expect(iteration.getByLabel('PDF 第 1 页')).toHaveAttribute('data-ready', 'true', {timeout:40_000})
    await iteration.getByRole('button',{name:'查看原稿',exact:true}).click()
    await expect(iteration.getByLabel('PDF 第 1 页')).toHaveAttribute('data-ready', 'true', {timeout:40_000})
    await iteration.getByRole('button',{name:'返回差异审阅',exact:true}).click()
    await expect(editedPanel.locator('del.change-rejected')).toHaveText(['Alpha','Bravo','Charlie'])
    await expect(reviewButton()).toHaveCount(1)
  }
  await groupedReview.getByRole('button',{name:'应用建议',exact:true}).click()
  await expect(iteration.locator('iframe[title="docx-diff Word 审阅"]')).toHaveCount(0, {timeout:20_000})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const groupedResult = JSON.parse(await run('read_document', {})).paragraphs
  assert.equal(groupedResult[0].text, oldParagraph)
  assert.equal(groupedResult[1].text, '表格更新')

  assert.match(await run('write_document', {text:'用于选区修改的文字，保留这句'}), /待审阅/)
  const selectionReview = iteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  const selectionPanel = selectionReview.getByTestId('panel-resolved')
  async function submitSelection(){
    await reviewButton().click()
    await selectionPanel.getByText('用于选区修改的文字，保留这句', {exact:true}).evaluate(element => {
      element.scrollIntoView({block:'center'})
      const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()
      window.getSelection().setBaseAndExtent(node, 0, node, '用于选区修改的文字，'.length)
    })
    await selectionReview.getByRole('button', {name:'让 AI 修改', exact:true}).click()
    await selectionReview.getByRole('textbox', {name:'修改要求'}).fill('删除选中文字')
    const selectionDialog = selectionReview.getByRole('dialog',{name:'让 AI 修改选中文字'})
    await expect(selectionDialog).toHaveCSS('backdrop-filter','none')
    const screenshotDir = process.env.EIAGENT_TEST_SELECTION_SCREENSHOTS
    if(screenshotDir){
      await iteration.screenshot({path:screenshotDir+'/selection-warm.png',animations:'disabled'})
    }
    await selectionReview.getByRole('button', {name:'发送修改要求', exact:true}).click()
    await expect(iteration).toHaveCount(0)
  }
  await editor.fill('保留任务对话草稿')
  await permission.selectOption('询问我')
  command = {name:'write_document', args:{replacements:[{paragraph:3, match:'用于选区修改的文字，', text:''}]}}
  await submitSelection()
  const selectionApproval=page.getByRole('region',{name:'工具调用确认'}).getByRole('button',{name:'拒绝',exact:true})
  await selectionApproval.click({timeout:20_000}).catch(async error=>{
    console.error(await replies.last().ariaSnapshot())
    throw error
  })
  await send.waitFor()
  assert.match(toolResult, /用户拒绝/)
  await expect(reviewButton()).toHaveCount(1)
  await expect(editor).toHaveValue('保留任务对话草稿')
  await permission.selectOption('全部同意')
  await submitSelection()
  await send.waitFor()
  assert.match(toolResult, /待审阅/)
  await expect(reviewButton()).toHaveCount(1)
  await expect(editor).toHaveValue('保留任务对话草稿')
  await reviewButton().click()
  await expect(selectionPanel.getByText('保留这句',{exact:true})).toBeVisible()
  await expect(selectionPanel.getByText('用于选区修改的文字',{exact:false})).toHaveCount(0)
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()

  await page.getByRole('button', {name: '新建任务'}).click()
  assert.match(await run('write_document', {name: '新建.docx', text: '中文新稿\n第二段'}), /待审阅.*交付文档\/新建\.docx/)
  await review('中文新稿', '应用建议', true)
  const firstWordComparison=replies.last().getByRole('button',{name:'查看文档前后对比',exact:true})
  await expect(firstWordComparison).toContainText('新建.docx')
  await firstWordComparison.click()
  await expect(comparisonFrame.getByRole('region',{name:'原稿',exact:true})).toBeVisible({timeout:45_000})
  await expect(comparisonFrame.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('中文新稿')
  await expect(comparisonFrame.getByRole('region',{name:'原稿',exact:true})).not.toContainText('中文新稿',{useInnerText:true})
  await iteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const created = await JSZip.loadAsync((await download()).bytes)
  assert.ok(created.file('[Content_Types].xml'))
  assert.match(await created.file('word/document.xml').async('string'), /第二段/)
  const published = await JSZip.loadAsync(await readFile(join(workspace, '交付文档', '新建.docx')))
  assert.match(await published.file('word/document.xml').async('string'), /第二段/)
  await permission.selectOption('只读')
  await run('write_document', {text: '越权'})
  assert.ok(!tools.includes('write_document'))
  assert.ok(!tools.includes('open_document'))
  assert.match(toolResult, /未授权/)
  await permission.selectOption('全部同意')
  assert.match(await run('write_document', {replacements: [{paragraph: 99, text: '越界'}]}), /段落编号不存在/)
  command = [
    {name: 'write_document', args: {text: '重启前的建议'}},
    {name: 'open_document', args: {path: '补充.docx'}},
    {name: 'write_document', args: {text: '重启后仍可审阅补充'}},
  ]
  await editor.fill('保存两份待审阅的建议')
  await send.click()
  await send.waitFor()
  await expect(reviewButton(replies.last())).toHaveCount(2)
  await expect.poll(() => page.evaluate(() => new Promise((resolve, reject) => {
    const connection = indexedDB.open('eiagent.conversations', 1)
    connection.onerror = () => reject(connection.error)
    connection.onsuccess = () => {
      const database = connection.result
      const request = database.transaction('history').objectStore('history').get('current')
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const {tasks, index} = request.result
        const draft = tasks[index].document
        resolve([draft?.proposal, ...(draft?.other ?? []).map(work => work.proposal)]
          .flatMap(proposal => proposal ? [proposal.after.name] : []))
      }
      database.close()
    }
  }))).toEqual(['补充.docx', '新建.docx'])
  await page.evaluate(() => new Promise((resolve, reject) => {
    const connection = indexedDB.open('eiagent.conversations', 1)
    connection.onerror = () => reject(connection.error)
    connection.onsuccess = () => {
      const database = connection.result
      const transaction = database.transaction('history', 'readwrite')
      const store = transaction.objectStore('history')
      const request = store.get('current')
      request.onsuccess = () => {
        const record = request.result
        const cards = record.tasks.flatMap(task => task.messages.flatMap(message =>
          message.reviewedDocuments ?? (message.reviewedDocument ? [message.reviewedDocument] : [])))
        const legacyCard = cards.find(card => card.applied && card.path === '论文交付/说明.md')
        if (!legacyCard?.source) {
          transaction.abort()
          return
        }
        delete legacyCard.source
        store.put(record, 'current')
      }
      transaction.onabort = () => {database.close(); reject(new Error('无法构造旧版对话卡片'))}
      transaction.oncomplete = () => {database.close(); resolve()}
    }
  }))
  await app.close()
  const editedWhileClosed = await JSZip.loadAsync(original)
  editedWhileClosed.file('word/document.xml', (await editedWhileClosed.file('word/document.xml').async('string')).replace('原始摘要', '关闭期间手工更新'))
  await writeFile(supplementPath, await editedWhileClosed.generateAsync({type:'nodebuffer'}))
  app = await launch()
  const restored = await app.firstWindow()
  await expect(restored.getByRole('button', {name: '查看已应用文档'})).toContainText('新建.docx')
  await restored.getByRole('button',{name:'查看文档前后对比',exact:true}).filter({hasText:'新建.docx'}).click()
  const restoredIteration = restored.getByRole('dialog', {name: '文档迭代'})
  const restoredReview = restoredIteration.frameLocator('iframe[title="docx-diff Word 审阅"]')
  await expect(restoredReview.getByRole('region',{name:'原稿',exact:true})).toBeVisible({timeout:45_000})
  await expect(restoredReview.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('中文新稿')
  await restoredIteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await restored.getByRole('button', {name: '查看工作稿'}).click()
  await expect(restored.frameLocator('iframe[title="Word 文档预览"]').getByText('关闭期间手工更新', {exact: true})).toBeVisible()
  const restoredEntries = reviewButton(restored.locator('.messages .reply').last())
  await expect(restoredEntries).toHaveCount(2)
  await restoredEntries.filter({hasText: '新建.docx'}).click()
  await expect(restoredReview.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText('重启前的建议', {timeout: 45_000})
  await expect(restoredReview.getByRole('region', {name: '原稿', exact: true})).toContainText('第二段')
  await restoredIteration.getByLabel('选择待审阅文档').selectOption({label: '补充.docx'})
  await expect(restoredReview.getByRole('region', {name: 'AI 改良稿', exact: true})).toContainText('重启后仍可审阅补充', {timeout: 45_000})
  await restoredIteration.getByRole('button', {name:'关闭文档迭代'}).click()
  await restored.getByRole('button', {name:'主文档测试', exact:true}).click()
  await expect(restored.getByRole('group',{name:'已审阅文件'}).filter(codeReview)).toContainText(script)
  await restored.getByRole('button',{name:'查看文档前后对比',exact:true}).filter({hasText:firstScriptWord}).click()
  await expect(restoredReview.getByRole('region',{name:'原稿',exact:true})).toBeVisible({timeout:45_000})
  await expect(restoredReview.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('程序首稿正文')
  await restoredIteration.getByRole('button',{name:'关闭文档迭代'}).click()
  const restoredComparison=restored.getByRole('button',{name:'查看文档前后对比'}).filter({hasText:outputPath})
  await expect(restoredComparison.getByText('全部接受',{exact:true})).toBeVisible()
  await restoredComparison.click()
  await expect(restoredReview.getByRole('region',{name:'原稿',exact:true})).toContainText('原始摘要',{timeout:45_000})
  await expect(restoredReview.getByRole('region',{name:'AI 改良稿',exact:true})).toContainText('程序修改')
  await restoredIteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await restored.getByRole('button',{name:'查看文档前后对比'}).filter({hasText:'缺少配对.docx'}).click()
  await expect(restoredReview.getByRole('region',{name:'原稿',exact:true})).toContainText('原始摘要',{timeout:45_000})
  await restoredIteration.getByRole('button',{name:'关闭文档迭代'}).click()
  await restored.getByRole('button', {name:'查看已应用文档'}).filter({hasText:'说明.md'}).click()
  const legacyVersion = restored.getByRole('dialog', {name:'文档版本'})
  await expect(legacyVersion.getByText('手工更新的说明', {exact:true})).toBeVisible()
  await legacyVersion.getByRole('button', {name:'查看本轮存档'}).click()
  await expect(legacyVersion.getByText('任务中的说明', {exact:true})).toBeVisible()
  console.log('Document tool, template, review and export checks passed')
} finally {
  await app?.close()
  await rm(data, {recursive: true, force: true})
}
