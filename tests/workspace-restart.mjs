import assert from 'node:assert/strict'
import {mkdtemp, mkdir, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {_electron} from 'playwright'
import {expect} from 'playwright/test'

const data = await mkdtemp(join(tmpdir(),'eiagent-projects-'))
let app, page, selector, draft
async function start(){
  app=await _electron.launch({args:['desktop/main.mjs','--user-data-dir='+data],timeout:20000})
  page=await app.firstWindow()
  page.setDefaultTimeout(6000)
  selector=page.locator('.projectSwitcher')
  draft=page.locator('textarea[aria-label="消息"]')
  await expect(selector).toBeEnabled()
}
async function choose(id){
  const path=join(data,id,'同名')
  await mkdir(path,{recursive:true})
  await app.evaluate(({dialog},path)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})
  },path)
  await selector.selectOption('open-folder')
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await expect(selector.locator('option:checked')).toHaveText(path)
  return selector.inputValue()
}
try{
  await start()
  const a=await choose('A')
  await draft.fill('甲')
  const b=await choose('B')
  assert.notEqual(a,b)
  await expect(draft).toHaveValue('')
  await draft.fill('乙')
  await selector.selectOption(a)
  await expect(draft).toHaveValue('甲')
  await selector.selectOption(b)
  await expect(draft).toHaveValue('乙')
  await page.waitForFunction(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('eiagent.conversations',1)
      req.onsuccess=()=>resolve(req.result)
    })
    const state=await new Promise(resolve=>{
      const req=db.transaction('history').objectStore('history').get('current')
      req.onsuccess=()=>resolve(req.result)
    })
    db.close()
    return state?.tasks[state.index].draft==='乙'
  })
  await app.close()
  await start()
  await expect(draft).toHaveValue('乙')
  await expect(selector).toHaveValue(b)
  await selector.selectOption(a)
  await expect(draft).toHaveValue('甲')
  await selector.selectOption('temporary')
  await expect(page.locator('button.folder')).toHaveText('临时文件')
  await assert.rejects(page.evaluate(()=>window.eiagentDesktop.workspace.restore('unknown')))
  await page.evaluate(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('eiagent.conversations',1)
      req.onsuccess=()=>resolve(req.result)
    })
    const tx=db.transaction(['history','pdfs'],'readwrite')
    tx.objectStore('pdfs').put(new File(['pdf'],'example.pdf'),'pdf')
    tx.objectStore('history').put({tasks:[{id:'old',name:'未分类',draft:'旧草稿',messages:[
      {user:true,text:'附件',attachments:[0]}]}],index:0,attachmentIds:['pdf'],version:2},'current')
    await new Promise(resolve=>{tx.oncomplete=resolve})
    db.close()
  })
  await page.reload()
  await expect(selector).toHaveValue('temporary')
  await expect(draft).toHaveValue('旧草稿')
  await expect(page.locator('button.folder')).toHaveText('临时文件')
  await page.waitForFunction(async()=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('eiagent.conversations',1)
      req.onsuccess=()=>resolve(req.result)
    })
    const tx=db.transaction('history').objectStore('history')
    const get=key=>new Promise(resolve=>{
      const req=tx.get(key)
      req.onsuccess=()=>resolve(req.result)
    })
    const [before,file,after]=await Promise.all(['before-workspace-tasks','before-workspace-pdf:pdf','current'].map(get))
    db.close()
    return before?.tasks[0].projectId===undefined && file?.name==='example.pdf' &&
      after?.tasks[0].projectId==='temporary' && after.attachmentIds[0]==='pdf'
  })
  await page.reload()
  await expect(page.locator('.taskName')).toHaveCount(1)
  await expect(draft).toHaveValue('旧草稿')
  await page.locator('button.local').click({trial:true})
  await app.evaluate(({dialog},path)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})
  },join(data,'A','同名'))
  await page.locator('button.local').click()
  await expect(selector).toHaveValue(a)
  await selector.selectOption('temporary')
  await expect(draft).toHaveValue('旧草稿')
  await expect(page.getByText('待归属',{exact:true})).toHaveCount(0)
  await page.getByLabel('任务操作',{exact:true}).selectOption('move:'+a)
  await expect(selector).toHaveValue(a)
  await expect(draft).toHaveValue('旧草稿')
  // The migration fixture replaced the task store above; reopen B before testing isolation.
  await app.evaluate(({dialog},path)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})
  },join(data,'B','同名'))
  await selector.selectOption('open-folder')
  await expect(selector).toHaveValue(b)
  await selector.selectOption(a)
  await expect(draft).toHaveValue('旧草稿')
  await app.evaluate(({dialog},path)=>{
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[path]})
  },join(data,'A','同名'))
  const remove=async()=>{
    await selector.selectOption('remove-project')
    const dialog=page.getByRole('dialog',{name:'从列表移除工作空间'})
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('选择工作空间')).toHaveValue(a)
    return dialog
  }
  await (await remove()).getByText('取消').click()
  await expect(selector).toHaveValue(a)
  await (await remove()).getByText('确认移除').click()
  await expect(selector).toHaveValue('temporary')
  await expect(selector.locator(`option[value="${a}"]`)).toHaveCount(0)
  await page.reload()
  await expect(selector).toBeEnabled()
  await expect(selector.locator(`option[value="${a}"]`)).toHaveCount(0)
  await expect(selector.locator(`option[value="${b}"]`)).toHaveCount(1)
  await selector.selectOption('open-folder')
  await expect(selector).toHaveValue(a)
  await expect(draft).toHaveValue('旧草稿')
  console.log('PASS remove, cancel, reload and reopen with draft')
  console.log('PASS Electron: same name, switch, restart, detached, unknown ID, migration with PDF, reload, assignment')
}finally{
  await app?.close()
  await rm(data,{recursive:true,force:true,maxRetries:3})
}
