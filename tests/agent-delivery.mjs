import JSZip from 'jszip'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'
const temp=await mkdtemp(join(tmpdir(),'ei-delivery-'))
const dir=join(temp,'work')
await mkdir(dir)
await writeFile(join(dir,'草稿.md'),'初稿')
const app=await _electron.launch({args:['desktop/main.mjs','--user-data-dir='+join(temp,'profile')],timeout:20000})
try{
  const page=await app.firstWindow()
  page.setDefaultTimeout(8000)
  await page.getByRole('button',{name:'配置模型'}).click()
  for(const [label,value] of Object.entries({'供应商名称':'test','API 基础地址':'https://example.test/v1','模型 ID':'mock','API 密钥':'mock'}))
    await page.getByLabel(label,{exact:true}).fill(value)
  await page.getByRole('button',{name:'保存并启用'}).click()
  await expect(page.getByRole('status').filter({hasText:'供应商已保存并启用'})).toBeVisible()
  await page.getByRole('button',{name:'关闭设置'}).click()
  await app.evaluate(({dialog},folder)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]})},dir)
  await page.getByRole('button',{name:'选择工作空间'}).click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await page.getByRole('button',{name:'新建任务'}).click()
  const send=page.getByRole('button',{name:'发送',exact:true})
  const call=(name,args)=>({role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]})
  let queue=[],outputs,lastResult,promote=false
  await page.route('https://example.test/v1/chat/completions',async route=>{
    const body=route.request().postDataJSON()
    const last=body.messages.at(-1)
    let message={role:'assistant',content:'完成'}
    if(body.messages.some(m=>m.role==='system'&&m.content.includes('当前子任务层级'))){
      if(last.role==='tool'){lastResult=last.content;console.log(last.content.slice(0,140))}
      if(queue.length)message=call(...queue.shift())
    }else if(last.role==='user')message=call('spawn_agent',{task:'处理稿件',execution:'sync'})
    else if(last.role==='tool'&&last.content.startsWith('{')){
      const result=JSON.parse(last.content)
      console.log(result.status,result.result)
      outputs=result.outputs
      if(promote)message=call('write_document',{source_copy:outputs[0].copy,delivery_folder:'确认稿'})
    }
    await route.fulfill({json:{choices:[{message}]}})
  })
  const run=async steps=>{
    queue=steps
    outputs=undefined
    await page.getByLabel('消息',{exact:true}).fill('编辑')
    await send.click()
    await send.waitFor()
    assert.equal(queue.length,0)
    assert(outputs)
  }
  const review=page.getByRole('region',{name:'待审文件改动'})
  await run([['open_document',{path:'草稿.md'}],['read_document',{}],['write_document',{text:'中间稿'}],['write_document',{text:'二次修订'}]])
  await expect(review).toHaveCount(0)
  assert.equal(await readFile(join(dir,'草稿.md'),'utf8'),'初稿')
  assert.equal(await readFile(join(dir,outputs[0].copy),'utf8'),'二次修订')
  await expect(page.locator('.agentTree summary').first()).toContainText('处理稿件')
  await run([['write_file',{path:'临时/提取.py',text:'print(1)'}]])
  await expect(page.locator('.composerChanges')).toHaveCount(0)
  assert.equal(await readFile(join(dir,outputs[0].copy),'utf8'),'print(1)')
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  const originalXml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>原始摘要</w:t></w:r></w:p></w:body></w:document>'
  zip.file('word/document.xml', originalXml)
  const original = await zip.generateAsync({type: 'nodebuffer'})

  await mkdir(join(dir,'交付文档','会议'),{recursive:true})
  for(const folder of ['文档底稿','交付文档/会议']){
    await mkdir(join(dir,folder),{recursive:true})
    const path=folder+'/论文.docx'
    await writeFile(join(dir,path),original)
    await run([['open_document',{path}],['read_document',{}],
      ['write_document',{replacements:[{paragraph:1,match:'原始摘要',text:'更新摘要'}]}]])
    assert.deepEqual(await readFile(join(dir,path)),original)
    const bytes=await readFile(join(dir,outputs[0].copy))
    assert.match(await (await JSZip.loadAsync(bytes)).file('word/document.xml').async('string'),/更新摘要/)
    if(folder==='文档底稿')await expect(review).toHaveCount(0)
    else{
      await page.locator('.composerChanges > summary').click()
      await expect(review).toContainText(path)
      await review.getByRole('button',{name:'保留',exact:true}).click()
      await expect(review).toHaveCount(0)
      assert.deepEqual(await readFile(join(dir,path)),bytes)
    }
  }
  await page.getByRole('button',{name:'新建任务'}).click()
  await run([['write_document',{name:'论文.md',text:'正式交付'}]])
  const saved=async (path,text)=>expect.poll(()=>readFile(join(dir,path),'utf8').catch(()=>null)).toBe(text)
  await saved('交付文档/论文.md','正式交付')
  promote=true
  await run([['write_file',{path:'笔记/研究.md',text:'主任务提交'}]])
  await saved('交付文档/确认稿/研究.md','主任务提交')
  promote=false
  await run([['write_file',{path:'代码/test.txt',text:'hello'}]])
  await saved('代码/test.txt','hello')
  const panel=page.locator('.composerChanges')
  await expect(panel).not.toHaveAttribute('open','')
  await panel.locator(':scope > summary').click()
  const row=panel.locator('li').filter({hasText:'代码/test.txt'}).last()
  await row.getByRole('button',{name:'撤销保存'}).click()
  await saved('代码/test.txt',null)
  await row.getByRole('button',{name:'恢复'}).click()
  await saved('代码/test.txt','hello')
  await run([['run_program',{program:'node',args:['-p','process.cwd()']}]])
  const processResult=JSON.parse(lastResult)
  assert.equal(processResult.exitCode,0)
  assert.equal(processResult.output.trim(),join(dir,processResult.cwd))
  await expect(page.getByLabel('权限模式')).toHaveCount(0)
  await run([['write_file',{path:'代码/pending.txt',text:'pending'}]])
  await expect(page.getByRole('region',{name:'工具调用确认'})).toHaveCount(0)
  await saved('代码/pending.txt','pending')
  await run([['write_file',{path:'代码/test.txt',text:'new'}],['write_file',{path:'代码/pending.txt',text:'new2'}]])
  await saved('代码/test.txt','hello')
  await review.getByRole('button',{name:'全部保留'}).click()
  await saved('代码/test.txt','new')
  await saved('代码/pending.txt','new2')
  await run([['write_file',{path:'代码/test.txt',text:'v3'}],['write_file',{path:'代码/pending.txt',text:'v4'}]])
  await review.getByRole('button',{name:'全部撤销'}).click()
  await expect(review).toHaveCount(0)
  await saved('代码/test.txt','new')
  await saved('代码/pending.txt','new2')
  await run([['write_file',{path:'代码/test.txt',text:'v5'}]])
  await writeFile(join(dir,'代码/test.txt'),'用户新版')
  await review.getByRole('button',{name:'重新比较'}).click()
  await expect(review.locator('pre')).toContainText('用户新版')
  await review.getByRole('button',{name:'另存为副本'}).click()
  await expect(review).toHaveCount(0)
  await saved('代码/test.txt','用户新版')
  await expect(panel).toContainText('test（副本-')
  console.log('PASS isolated drafts, autosave, undo/restore, batch review, compare and save as')
}finally{
  await app.close()
  await rm(temp,{recursive:true,force:true,maxRetries:5})
}
