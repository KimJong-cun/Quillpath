import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const result=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client'
import {ReplyActivity} from './src/ReplyActivity'
const root=createRoot(document.body)
window.draw=total=>root.render(<ReplyActivity message={{working:true,executions:[{startedAt:1,status:'running',tools:[],stage:'测试',usage:total===undefined?undefined:{total,missing:0}}]}} fields={['total']}/>)
draw()
`},jsx:'automatic',plugins:[{name:'labels',setup(b){b.onResolve({filter:/toolAccess$/},()=>({path:'labels',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const labels={}'}))}}],bundle:true,write:false})
const browser=await chromium.launch({channel:'msedge'})
try{
 const page=await browser.newPage({reducedMotion:'no-preference'})
 page.setDefaultTimeout(3500)
 await page.addScriptTag({content:result.outputFiles[0].text})
 const header=page.locator('summary')
 await header.waitFor()
 assert.equal(await page.locator('details').evaluate(el=>el.open),false)
 await header.click()
 await page.evaluate(()=>draw(900))
 await page.waitForFunction(()=>/[1-8]\d\d tokens/.test(document.body.innerText))
 await page.waitForFunction(()=>document.body.innerText.includes('900 tokens'))
 await page.evaluate(()=>draw(225389))
 await page.waitForFunction(()=>document.body.innerText.includes('225.4k tokens'))
 assert(await page.locator('details').evaluate(el=>el.open))
 console.log('PASS intermediate count -> 900 -> 225.4k; manual expand retained')
}finally{await browser.close()}
