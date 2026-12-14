import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'src'
const read=name=>readFileSync(root+'/'+name,'utf8')
const code=read('main.tsx')
const result=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
${code.slice(code.lastIndexOf('function FlowPanel('))}
const view={plan:[{step:'创建两步联调计划',status:'in_progress'},{step:'询问并记录用户选择的代号',status:'pending'}],request:{id:'q',questions:[{title:'请选择一个代号',options:['BLUE721','GREEN308','RED954']}]},flow:{answer:(_,a)=>window.answer=a}}
createRoot(document.querySelector('.reply')).render(<FlowPanel view={view} redraw={()=>{}}/>)
`},bundle:true,write:false})
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage({viewport:{width:600,height:500}})
 page.setDefaultTimeout(3000)
 await page.setContent('<div class="reply" style="margin:16px"></div>')
 await page.addStyleTag({content:read('style.css')})
 await page.addScriptTag({content:result.outputFiles[0].text})
 const submit=page.getByRole('button',{name:'提交回答'})
 console.log('datalist',await page.locator('datalist').count(),'disabled',await submit.isDisabled())
 assert(await submit.isDisabled())
 await page.getByText('GREEN308',{exact:true}).click()
 await page.locator('.reply').screenshot({path:'.flow1213/panel.png'})
 await submit.click()
 assert.deepEqual(await page.evaluate(()=>window.answer),['GREEN308'])
 await page.setViewportSize({width:315,height:650})
 await page.evaluate(()=>document.documentElement.dataset.theme='night')
 await page.getByRole('textbox').fill('自定义')
 await submit.click()
 assert.deepEqual(await page.evaluate(()=>window.answer),['自定义'])
 assert(await page.locator('section').evaluate(e=>e.scrollWidth<=e.clientWidth))
 await page.locator('.reply').screenshot({path:'.flow1213/night.png'})
 console.log('PASS choice custom narrow')
}finally{await browser.close()}
