import {readFileSync} from 'node:fs'
import {transformSync} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const src=readFileSync('src/main.tsx','utf8')
const settings=readFileSync('src/Providers.tsx','utf8')
const present=settings.includes('{memoryControl}')&&src.includes('memoryControl={<MemoryControl')
console.log('settings control:',present)
assert.ok(present)
const code=src.slice(src.indexOf('function clearSummaryCache('),src.indexOf('function onlyDraftChanged('))
const js=transformSync(code,{loader:'tsx',jsx:'transform'}).code
const clear=new Function(js+';return clearSummaryCache')()
const tasks=[{id:'1',projectId:'a',contextSummary:{through:1,text:'a'},messages:[{text:'原文',attachments:[1]}]},{id:'2',projectId:'b',contextSummary:{through:2,text:'b'},messages:[]},{id:'3',messages:[]}]
const result=clear(tasks)
assert.deepEqual(result,tasks.map(({contextSummary,...rest})=>rest))
assert.equal(tasks[0].contextSummary.text,'a')
assert.equal(result[2],tasks[2])
console.log('two projects cleared, history and attachment references preserved')
const {buildSync}=await import('esbuild')
const bundle=buildSync({stdin:{contents:"import React,{useState} from 'react';import {createRoot} from 'react-dom/client';"+js+";const root=createRoot(document.body);window.show=(count,busy)=>root.render(React.createElement(MemoryControl,{count,busy,clear:()=>{window.calls++},notice:''}));window.calls=0;show(2,false)",resolveDir:process.cwd()},bundle:true,write:false}).outputFiles[0].text
const browser=await chromium.launch({channel:'msedge',timeout:6000})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(2500)
 await page.addScriptTag({content:bundle})
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 await click('清理缓存')
 await click('取消')
 assert.equal(await page.evaluate(()=>window.calls),0)
 await click('清理缓存')
 await click('确认清理')
 assert.equal(await page.evaluate(()=>window.calls),1)
 for(const args of [[0,false],[2,true]]){
   await page.evaluate(args=>window.show(...args),args)
   await page.waitForSelector('button:disabled')
 }
 console.log('cancel, confirm, empty cache, busy passed')
}finally{await browser.close()}
