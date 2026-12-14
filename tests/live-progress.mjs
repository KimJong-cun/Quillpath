import {buildSync} from 'esbuild'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import assert from 'node:assert/strict'
const dir=process.argv[2]||'src'
const main=readFileSync(dir+'/main.tsx','utf8')
const activity=readFileSync(dir+'/ReplyActivity.tsx','utf8')
const changes=main.slice(main.indexOf('  const readyForReview=')>=0?main.indexOf('  const readyForReview='):main.indexOf('  const fileChanges:'),main.indexOf('  async function reviewOffice'))
const entries=main.slice(main.indexOf('  function pendingEntries('),main.indexOf('  const replyFiles='))
const contents=activity+`
export function counts(working){
 const task={id:'t',messages:[{working:false},{working}]}
 const pendingDocuments=[0,1].map(position=>({position,proposal:{after:{name:'test'}}}))
 const textEdits=new Map(),officeEdits={},documentEntry=()=>1
 textEdits.current=textEdits
 ${changes}
 ${entries}
 return [fileChanges.length,pendingEntries(1).length,pendingEntries(0).length]
}`
const out=buildSync({stdin:{contents,resolveDir:process.cwd()+'/src',loader:'tsx'},bundle:true,platform:'node',packages:'external',jsx:'automatic',write:false})
const mod={}
new Function('module','require',out.outputFiles[0].text)(mod,createRequire(import.meta.url))
const {counts,ReplyActivity}=mod.exports
const render=(tools=[],stage='等待模型响应',working=true)=>renderToStaticMarkup(createElement(ReplyActivity,{message:{working,executions:[{startedAt:1,status:working?'running':'completed',stage,tools,summaries:[{after:0,text:'**检查资料****读取论文**'}]}]}})).match(/role="status">([^<]*)/)[1]
console.log('running',counts(true),'finished',counts(false),'status',render())
assert.deepEqual(counts(true),[1,0,1])
assert.deepEqual(counts(false),[2,1,1])
assert.equal(render(),'读取论文')
assert.match(render([{name:'list_files',status:'succeeded',id:'1',startedAt:1}]),/列出工作区文件/)
assert.equal(render([],'已暂停 · 等待必答问题'),'已暂停 · 等待必答问题')
assert.equal(render([],'回复完成',false),'回复完成')
console.log('PASS history delivery live tool pause finish')
