import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const v=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null,hmr:false}})
const dir=await mkdtemp(join(tmpdir(),'ei-research-'))
try{
  const {searchWorks,evaluateIdeas,checkInference,checkReferences}=await v.ssrLoadModule('/src/research.ts')
  const {runExperiment}=await import('../desktop/experiment.mjs')
  const signal=AbortSignal.timeout(10000)
  const work=(id,title='Signal processing')=>({DOI:'10.1000/'+id,title:[title]})
  const page=items=>Response.json({message:{items}})
  const search=await searchWorks('signal',signal,async url=>{
    if(url.includes('?'))return page([work('A'),work('a'),work('b'),work('c'),{DOI:'xxx'},work('d')])
    if(url.endsWith('b'))return new Response(null,{status:404})
    if(url.endsWith('c'))return Response.json({message:work('c','Other paper')})
    if(url.endsWith('d'))return Response.json({message:work('e')})
    return Response.json({message:work('a')})
  })
  assert.equal(search.verified.length,1)
  assert.equal(search.excluded.length,5)
  assert.equal(search.verified[0].doi,'10.1000/a')
  assert.equal((await searchWorks('signal',signal,async()=>page([]))).status,'empty')
  assert.equal((await searchWorks('signal',signal,async()=>{throw Error('offline')})).status,'unavailable')
  await assert.rejects(searchWorks('signal',AbortSignal.abort(),async()=>page([])))
  const idea={reference:'R1',difference:'变化',hypothesis:'假设',falsifier:'若无提升则否定'}
  assert.throws(()=>evaluateIdeas([{...idea,reference:'R9'}],search.verified))
  assert.throws(()=>evaluateIdeas([{...idea,falsifier:''}],search.verified))
  assert.equal(evaluateIdeas([idea],search.verified).length,1)
  const works=[...search.verified,{...search.verified[0],id:'R2'}]
  assert.deepEqual(evaluateIdeas([{...idea,reference:'R1; [R2]，R1'}],works)[0].comparisons.map(w=>w.id),['R1','R2'])
  assert.throws(()=>evaluateIdeas([{...idea,reference:'R1; R9'}],works),/R9/)
  const {validatedIdeas}=await v.ssrLoadModule('/src/research.ts')
  let repairs=0
  await validatedIdeas('oops',works,async()=>{repairs++;return JSON.stringify({ideas:[idea]})})
  assert.equal(repairs,1)
  await assert.rejects(validatedIdeas('{}',works,async()=>{repairs++;return '{}'}),/修正/)
  assert.equal(repairs,2)
  const {figureIssues}=await v.ssrLoadModule('/src/conferenceFigures.ts')
  const pics=['电路拓扑','二维磁场分布','速度折线图','电流散点图'].map((caption,i)=>({caption,section:1,source:'a.md',path:i+'.png',specialty:caption+'说明结构物理约束'}))
  const issues=(items,approved=[1,2,3,4])=>figureIssues(items,[{text:'图1 图2 图3 图4'}],['a.md'],pics.map(f=>f.path),approved)
  assert.deepEqual(issues(pics),[])
  assert(issues(pics,[1,1,3,4]).length)
  assert(issues(pics.slice(0,3)).length)
  assert(issues([...pics.slice(1),pics[1]]).length)
  assert(issues(pics.map((p,i)=>i? p:{...p,caption:'一般流程图'})).length)
  const {runPaper}=await v.ssrLoadModule('/src/paper.ts')
  const originalFetch=globalThis.fetch
  const workspace={desktopId:'test'}
  let mode='全部同意'
  const hooks={signal:new AbortController().signal,stage:()=>{},access:()=>({workspace,mode,allowed:[]}),
    delegate:async()=>JSON.stringify({ideas:[idea]})}
  globalThis.window={eiagentDesktop:{workspace:{agent:async()=> 'log'}}}
  globalThis.fetch=async url=>url.includes('?')?page([work('a')]):Response.json({message:work('a')})
  try{
    const action={type:'research',query:'Signal'}
    assert.match(await runPaper(action,hooks),/对照 .*R1/)
    await assert.rejects(runPaper(action,{...hooks,delegate:async()=>{mode='只读';return '{}'}}),/权限/)
    mode='全部同意'
    await assert.rejects(runPaper(action,{...hooks,access:()=>({workspace:{...workspace},mode,allowed:[]})}),/工作空间/)
  }finally{globalThis.fetch=originalFetch;delete globalThis.window}
  assert(checkReferences('测试 [R9]',search.verified).length)
  assert(checkReferences('10.1000/fake',search.verified).length)
  assert.deepEqual(checkReferences('证据 [R1]',search.verified),[])
  const rows=[['指标','结果'],['speed','15'],['baseline','10']]
  const test=(text,claims)=>checkInference([{text}],claims,rows)
  const item={row:2,column:2,value:'15'}
  assert(test('速度提升到15',[item]).length)
  assert(test('速度15，普遍适用于所有场景',[item]).length)
  assert(test('结果为115',[item]).length)
  assert(test('结果为15，显著提升',[{...item,baseline:{row:3,column:2,value:'10'}}]).length)
  assert.deepEqual(test('本次速度由10提升到15',[{...item,baseline:{row:3,column:2,value:'10'}}]),[])
  assert(test('本次速度由10下降到15',[{...item,baseline:{row:3,column:2,value:'10'}}]).length)
  assert(test('本次速度由9提升到15',[{...item,baseline:{row:3,column:2,value:'9'}}]).length)
  assert(test('本次速度由10提升到15',[{...item,baseline:{row:3,column:1,value:'10'}}]).length)
  const a=await runExperiment(dir,{seed:42},()=>{},true)
  const b=await runExperiment(dir,{seed:42},()=>{})
  assert.equal(a.attempts.length,2)
  assert.equal(a.attempts[0].success,false)
  assert.equal(a.attempts[1].success,true)
  assert.equal(b.attempts.length,1)
  assert.equal(await readFile(join(dir,a.csv),'utf8'),await readFile(join(dir,b.csv),'utf8'))
  const raw=JSON.parse(await readFile(join(dir,a.raw),'utf8'))
  const mse=key=>raw.reduce((sum,p)=>sum+(p.y-p[key])**2,0)/raw.length
  assert.equal(+mse('baseline').toFixed(6),a.baseline)
  assert.equal(+mse('prediction').toFixed(6),a.candidate)
  assert.equal(JSON.parse(await readFile(join(dir,a.log),'utf8')).attempts.length,2)
  await assert.rejects(runExperiment(dir,{seed:-1},()=>{}))
  console.log('PASS R05 R06 R10 R11 R12',JSON.stringify({baseline:a.baseline,candidate:a.candidate,attempts:a.attempts}))
}finally{await v.close();await rm(dir,{recursive:true,force:true})}
