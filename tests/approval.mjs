import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage()
 await page.goto('http://127.0.0.1:5173/')
 await page.evaluate(()=>{
   localStorage.setItem('eiagent.providers.v1',JSON.stringify({active:'mock',profiles:[{id:'mock',name:'Mock',model:'test',base:'https://example.test/v1'}]}))
   sessionStorage.setItem('eiagent.providers.v1.key.mock','test')
 })
 await page.reload()
 await page.locator('input[webkitdirectory]').setInputFiles('docs')
 assert.deepEqual(await page.getByLabel('权限模式').locator('option').allTextContents(),['询问我','只读','AI 自行决定','全部同意'])
 await page.getByLabel('权限模式').selectOption('只读')
 await page.getByRole('button',{name:'文件',exact:true}).click()
 await page.getByRole('button',{name:'添加 PDF 到对话'}).waitFor()
 assert.equal(await page.getByRole('button',{name:'指定 AI 写入文件'}).count(),0)
 await page.keyboard.press('Escape')
 await page.getByLabel('权限模式').selectOption('询问我')
 await page.getByRole('button',{name:'文件',exact:true}).click()
 await page.getByRole('button',{name:'指定 AI 写入文件'}).waitFor()
 await page.keyboard.press('Escape')
 const results=[]
 await page.route('https://example.test/v1/chat/completions',async route=>{
   const tail=route.request().postDataJSON().messages.at(-1)
   if(tail.role==='tool')results.push(tail.content)
   const message=tail.role==='tool'?{content:'处理完毕'}:{role:'assistant',content:null,tool_calls:[{id:'files',type:'function',function:{name:'list_files',arguments:'{}'}}]}
   await route.fulfill({json:{choices:[{message}]}})
 })
 for(const [i,decision] of ['拒绝','允许这一次'].entries()){
   await page.getByLabel('消息',{exact:true}).fill('查看文件')
   await page.getByRole('button',{name:'发送',exact:true}).click()
   await page.getByRole('button',{name:decision,exact:true}).waitFor()
   assert.equal(results.length,i)
   await page.getByRole('button',{name:decision,exact:true}).click()
   await page.getByRole('button',{name:'发送',exact:true}).waitFor()
 }
 assert.match(results[0],/拒绝/)
 assert.match(results[1],/handoff.md/)
 console.log('Both approval decisions passed')
}finally{await browser.close()}


