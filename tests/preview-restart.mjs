import assert from 'node:assert/strict'
import {mkdtemp, mkdir, rm, copyFile, writeFile} from 'node:fs/promises'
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
  await selector.click()
  await page.locator(`#workspace-menu [data-workspace="open-folder"]`).click()
  await page.getByRole('button',{name:'保存工作空间'}).click()
  await expect(selector).toHaveAttribute('title',path)
  return selector.getAttribute('data-project')
}
try{
  const root=join(data,'A','同名')
  await mkdir(root,{recursive:true})
  await copyFile('tests/fixtures/sleep.pdf',join(root,'报告.pdf'))
  await writeFile(join(root,'笔记.txt'),'项目笔记')
  await start()
  const a=await choose('A')
  const tree=page.locator('.tree')
  for(const name of ['笔记.txt','报告.pdf']){
    await tree.getByRole('button',{name,exact:true}).click()
  }
  const current=()=>page.locator('output[aria-label$="当前页"]').first()
  await page.getByLabel('下一页',{exact:true}).click()
  await expect(current()).toHaveText('2 / 2')
  console.log('before: 2 / 2')
  await app.close()
  await start()
  await expect(selector).toHaveAttribute('data-project',a)
  await expect(page.locator('button.folder')).toBeVisible()
  const tabs=()=>page.getByRole('tablist',{name:'预览标签'}).getByRole('tab')
  await expect(tabs()).toHaveCount(2)
  await expect(current()).toHaveText('2 / 2')
  console.log('restored: 2 tabs, 2 / 2')
  await app.close()
  await rm(join(root,'报告.pdf'))
  await start()
  await expect(tabs()).toHaveCount(1)
  await expect(tabs()).toContainText('笔记.txt')
  await expect(page.getByRole('alert')).toContainText('报告.pdf')
  console.log('missing: notice, remaining tab restored')
}finally{
  await app?.close()
  await rm(data,{recursive:true,force:true,maxRetries:3})
}
