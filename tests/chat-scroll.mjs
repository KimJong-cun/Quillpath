import {build} from 'esbuild'
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=process.argv[2]||'src'
const src=readFileSync(root+'/main.tsx','utf8')
const component=src.match(/function MessageFeed\([\s\S]*?\n\}/)?.[0]
const code=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import React,{useState,useRef,useLayoutEffect} from 'react'
import {ChevronDown} from 'lucide-react'
import {createRoot} from 'react-dom/client'
${component||'function MessageFeed({children}){return <div className="messages">{children}</div>}'}
const root=createRoot(document.querySelector('.chat'))
window.draw=(height,id='a')=>root.render(<MessageFeed taskId={id}><div className="reply" style={{height}}>测试</div></MessageFeed>)
draw(600)
`},write:false,bundle:true})
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage()
 page.setDefaultTimeout(2200)
 await page.setContent('<section class="chat" style="height:300px;width:400px"></section>')
 await page.addStyleTag({content:readFileSync(root+'/style.css','utf8')})
 await page.addScriptTag({content:code.outputFiles[0].text})
 const list=page.locator('.messages')
 const button=page.getByRole('button',{name:'返回底部'})
 const bottom=()=>page.waitForFunction(()=>{const el=document.querySelector('.messages');return el.scrollHeight-el.clientHeight-el.scrollTop<2})
 await list.evaluate(el=>el.scrollTop=el.scrollHeight)
 await page.evaluate(()=>draw(950))
 await page.waitForTimeout(120)
 console.log('gap after growth',await list.evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop))
 await bottom()
 const pos=await list.evaluate(e=>e.scrollTop-=160)
 await button.waitFor()
 await page.evaluate(()=>draw(1200))
 await page.waitForTimeout(100)
 assert.equal(await list.evaluate(e=>e.scrollTop),pos)
 await button.click()
 await bottom()
 await button.waitFor({state:'hidden'})
 await page.evaluate(()=>document.querySelector('.reply').style.height='1550px')
 await bottom()
 await list.evaluate(e=>e.scrollTop=0)
 await button.waitFor()
 await page.evaluate(()=>draw(980,'b'))
 await bottom()
 await button.waitFor({state:'hidden'})
 console.log('PASS growth, reading position, return, late resize, switch')
}finally{await browser.close()}
