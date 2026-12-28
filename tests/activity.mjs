import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const component=readFileSync((process.argv[2]||'src')+'/ReplyActivity.tsx','utf8')
const src=buildSync({stdin:{contents:component+"\nexport * from './execution'",loader:'tsx',resolveDir:process.cwd()+'/src'},bundle:true,platform:'node',packages:'external',jsx:'automatic',write:false}).outputFiles[0].text
const mod={}
new Function('module','require',src)(mod,createRequire(import.meta.url))
const {ReplyActivity,recordTool,recordSummary}=mod.exports
const render=(m,fields)=>renderToStaticMarkup(createElement(ReplyActivity,{message:m,fields}))
let a={tools:[],stage:'回复完成',status:'completed',startedAt:0,finishedAt:32000}
const tool=id=>({id,name:'read_text',status:'succeeded',startedAt:100,finishedAt:200})
const old=render({executions:[a],reasoning:'旧摘要'})
console.log('legacy',old.includes('旧摘要'),'timeline',!!recordSummary)
assert.ok(old.includes('旧摘要'))
a=recordSummary(recordSummary(a,'**核'),'对**')
a=recordTool(recordTool(a,tool('1')),tool('2'))
a=recordSummary(a,'**复核****整理**')
a=recordTool(a,{...tool('3'),status:'failed',reason:'文件已移动'})
const html=render({executions:[a]})
assert.ok(html.indexOf('核对')<html.indexOf('读取 2 次')&&html.indexOf('读取 2 次')<html.indexOf('复核')&&html.indexOf('复核')<html.indexOf('文件已移动'))
assert.ok(!html.includes('**')&&html.includes('32 秒')&&!html.includes('1 项失败'))
const live={working:true,executions:[{...a,status:'running',usage:{input:225389,output:2318,total:227707,missing:0}}]}
const head=render(live,['input','output'])
console.log('expanded',head.startsWith('<details open'),head.split('</summary>')[0].replace(/<[^>]*>/g,''))
assert.ok(!head.startsWith('<details open'))
assert.ok(!render({...live,working:false,failed:true}).startsWith('<details open'))
assert.ok(render(live,['expanded']).startsWith('<details open'))
assert.match(head,/225.4k/)
assert.match(head,/2.3k/)
assert.ok(!html.startsWith('<details open'))
assert.ok(render({executions:[a,{...a,tools:[],summaries:[]}]}).includes('第 1 次'))
console.log('ordered, grouped, failed, elapsed, collapse, retry passed')
const listTools=['failed','failed','succeeded','succeeded'].map((status,i)=>({...tool(String(i)),name:'list_files',status,reason:status==='failed'?'目录不存在':undefined}))
const sample=render({working:true,executions:[{...a,tools:listTools,summaries:[{after:3,text:'**Locating supporting files**'},{after:4,text:'**Replacing paragraphs 1–16**'}]}]})
if(process.env.ACTIVITY_VIEW){
  const {chromium}=await import('playwright')
  const browser=await chromium.launch({channel:'msedge',timeout:8000})
  try{
    const page=await browser.newPage({viewport:{width:320,height:600}})
    await page.setContent('<div class="reply">'+sample+'</div>')
    await page.addStyleTag({path:'src/style.css'})
    await page.locator('.replyActivity > summary').click()
    const info=await page.evaluate(()=>[getComputedStyle(document.querySelector('.replyReasoning')).overflowY,getComputedStyle(document.querySelector('.executionHistory')).backgroundColor,document.body.scrollWidth,document.body.innerText])
    console.log(info)
    if(info[0]==='visible'){
      assert.equal(info[2],320)
      assert.doesNotMatch(info[3],/目录不存在|0\.0s/)
      assert.equal(await page.locator('.executionTools > li > .executionAccessible').first().evaluate(el=>getComputedStyle(el).clipPath),'inset(50%)')
      await page.locator('.executionTools > li > details > summary').first().click({timeout:2000})
      await page.locator('.executionTools ul details summary').first().click({timeout:2000})
      assert.match(await page.locator('body').innerText(),/目录不存在/)
    }
  }finally{await browser.close()}
}
assert.match(sample,/检索工作区文件 3 次/)
assert.match(sample,/查找相关资料/)
assert.match(sample,/替换第 1–16 段/)
assert.doesNotMatch(sample,/0\.0s/)
assert.equal((sample.match(/class="executionReason"/g)||[]).length,2)
console.log('mixed group, boundary, translations and compact duration passed')
const {toolFailureReason}=mod.exports
const graphFailure=render({executions:[{...a,tools:[{...tool('g'),name:'propose_research_graph',status:'failed',reason:toolFailureReason(Error('依赖不存在或形成循环'))}]}]})
assert.match(graphFailure,/提交科研方案/)
assert.match(graphFailure,/依赖不存在或形成循环/)
assert.equal(toolFailureReason(Error('前置依赖不能来自后续阶段：private')),'前置依赖不能来自后续阶段')
assert.equal(toolFailureReason(Error('当前网页已切换，请重新请求共享。')),'当前网页已切换，请重新请求共享。')
const mixed=render({executions:[{...a,summaries:[{after:0,text:'**Locating files and sources****Rewriting the draft**'}],tools:[{...tool('p'),name:'provider_search',status:'failed',reason:'工具未能完成调用'}]}]})
assert.match(mixed,/查找文件和资料/)
assert.match(mixed,/改写草稿/)
assert.match(mixed,/未记录具体原因/)
for(const msg of ['供应商原生搜索失败（HTTP 429）。','供应商未返回可读的搜索结果。','供应商未返回已完成的原生搜索。']){
  assert.equal(toolFailureReason(Error(msg)),msg)
  assert.equal(toolFailureReason(Error(msg+' private')),'工具未能完成调用')
}
assert.match(toolFailureReason(Error('当前供应商或模型不支持此原生搜索接口（HTTP 404）。可在「设置 → 通用」选择内置浏览器。')),/404/)
console.log('search diagnostics, redaction and summary labels passed')
for(const [input,expected] of [
  ['Analyzing experimental results','分析实验结果'],
  ['Verifying the document consistency...','核对文档一致性'],
  ['Preparing final response','准备最终回复'],
  ['**Checking references****Updating the draft**','更新草稿'],
  ['Reading files and references','读取文件和参考文献'],
  ['Reviewing the manuscript\nChecking citations','审阅论文稿件\n检查引文'],
  ['Reading report.docx','Reading report.docx'],
  ['Checking references and x.tsv','Checking references and x.tsv'],
  ['正在整理数据','正在整理数据'],
  ['Not checking references','Not checking references']
]){
  const view=render({reasoning:input})
  assert.ok(view.includes(expected),input)
}
console.log('dictionary: 10 cases passed')

const usageSample={executions:[{...a,usage:{total:12540,input:12000,output:540,missing:0}}]}
const line=fields=>render(usageSample,fields).split('</summary>')[0].replace(/<[^>]*>/g,'')
console.log(line())
assert.match(line(),/12.5k tokens/)
assert.doesNotMatch(line(),/上传|下载|项操作|项失败/)
assert.match(line(['input']),/↑ 上传 12.0k/)
assert.doesNotMatch(line(['input']),/下载|tokens|用时/)
assert.match(line(['output']),/↓ 下载 540/)
assert.match(line(['failed']),/1 项失败/)
assert.match(line(['tools']),/3 项操作/)
assert.doesNotMatch(line([]),/用时|tokens|上传|下载|项操作|项失败/)
assert.match(render({executions:[{...a,usage:{total:320,missing:1}}]}).replace(/<[^>]*>/g,''),/已知 320 tokens/)
assert.match(render({executions:[{...a,usage:{total:12,input:12,output:0,missing:0}}]},['output']),/↓ 下载 0/)
console.log('PASS independent fields')
for(const title of ['实验预审未通过','阶段复核未通过']){
  const reason='实际省数和年份尚未核验。'.repeat(60)
  const issue=title+' · '+reason
  const stage='科研主任务暂停 · '+issue
  const summary=render({executions:[{...a,status:'failed',stage}]})
  assert.ok(!summary.includes(reason),'任务过程不应挤入整段评审意见')
  assert.ok(summary.includes(title)&&summary.includes('查看未通过原因'))
  for(const value of [issue,stage])assert.deepEqual(mod.exports.reviewFailure(value),{title,reason})
}
assert.equal(mod.exports.reviewFailure('已手动暂停'),undefined)
