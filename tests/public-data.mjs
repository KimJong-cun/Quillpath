import assert from 'node:assert/strict'
import {publicData} from '../desktop/public-data.mjs'
const urls=[]
const request=async (url,opts)=>{
  assert.equal(opts.redirect,'error')
  urls.push(String(url))
  if(url.pathname.endsWith('C02-05.jpg'))return new Response(new Uint8Array([255,216,255,224,255,217]),{headers:{'content-type':'image/jpeg'}})
  if(url.hostname==='www.stats.gov.cn')return new Response(`<a href="html/C02-05.jpg">2-5 分地区年末人口数</a><a href="https://other.example">人口</a>`)
  if(url.hostname==='api.worldbank.org')return Response.json([{pages:1},[{date:'2021',value:1},{date:'2022',value:null}]])
  if(url.hostname==='huggingface.co')return Response.json([{id:'demo/set',tags:['license:cc-by-4.0']},{id:'hidden',private:true}])
  if(url.pathname==='/splits')return Response.json({splits:[{config:'main',split:'train'}]})
  return Response.json({num_rows_total:5,rows:[{row:{a:1,b:null}},{row:{a:1,b:null}}]})
}
const get=args=>publicData(args,request)
const yearbook=await get({source:'yearbook',year:2024,query:'人口'})
assert.equal(yearbook.tables.length,1)
assert.match(yearbook.tables[0].url,/stats.gov.cn\/sj\/ndsj\/2024\/html\/C02-05.jpg/)
assert.equal(yearbook.rows,undefined)
const table={source:'yearbook_image',year:2024,table:'C02-05.jpg'}
const image=await get(table)
assert.equal(image.image.byteLength,6)
assert.match(image.sha256,/^[a-f0-9]{64}$/)
await assert.rejects(get({...table,table:'../C02-05.jpg'}))
await assert.rejects(publicData(table,async()=>new Response('error page')),/图片/)
const search=await get({source:'hf_search',query:'economics'})
assert.deepEqual(search.datasets.map(d=>d.id),['demo/set'])
assert.equal(search.datasets[0].license,'cc-by-4.0')
assert.equal((await get({source:'hf_splits',dataset:'demo/set'})).splits[0].split,'train')
const hf={source:'hf_rows',dataset:'demo/set',config:'main',split:'train',offset:0,limit:2}
const sample=await get(hf)
assert.equal(sample.quality.missing.b,2)
assert.equal(sample.quality.duplicates,1)
assert.equal(sample.nextOffset,2)
const wb={source:'world_bank',country:'CHN',indicator:'SP.POP.TOTL',start:2021,end:2023}
const result=await get(wb)
assert.deepEqual(result.quality.missingYears,[2022,2023])
assert.equal(result.rows[1].value,null)
const count=urls.length
for(const bad of [{...wb,end:2000},{...hf,dataset:'../foo'},{...hf,limit:101},{source:'http://localhost'}, {...wb,indicator:'../private'}])await assert.rejects(get(bad))
assert.equal(count,urls.length)
await assert.rejects(publicData(hf,async()=>Response.json({rows:[]})),/没有/)
await assert.rejects(publicData(hf,async()=>new Response('x'.repeat(2100000))),/过大/)
const mock={source:'bootstrap',seed:42,count:25,observations:[1,2,3],basis:'样本 A'}
const simulation=await get(mock)
assert.deepEqual(simulation.rows,(await get(mock)).rows)
assert.equal(simulation.synthetic,true)
assert.equal(urls.length,count)
assert.ok(simulation.rows.every(r=>mock.observations.includes(r.value)))
console.log('PASS public catalogs, data rows, coverage, quality, invalid inputs and seeded simulation')
const {createServer}=await import('vite')
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}})
try{
  const {agentWorkspace}=await vite.ssrLoadModule('/src/agentWorkspace.ts')
  const {definitions,executeTool,requiresToolApproval}=await vite.ssrLoadModule('/src/toolAccess.ts')
  const saved=new Map()
  globalThis.window={eiagentDesktop:{workspace:{agent:async(id,op,input)=>{
    if(op==='public_data')return get(input)
    assert.equal(op,'stage');saved.set(input.path,new TextDecoder().decode(input.data));return {path:input.path,copy:'copy/'+input.path}
  }}}}
  const make=(role,writable)=>{
    const root={workspace:{desktopId:'test'},mode:writable?'全部同意':'只读',allowed:['provider_search',...writable?['write_file']:[]]}
    return agentWorkspace({state:{role,outputs:[]},notify(){},signal:new AbortController().signal},()=>root).access()
  }
  const access=make('experiment',true)
  assert.ok(definitions(access).some(t=>t.function.name==='public_data'))
  assert.ok(!make('reviewer',true).allowed.includes('public_data'))
  assert.ok(!make('experiment',false).allowed.includes('save_dataset'))
  assert.ok(requiresToolApproval('public_data',mock,'全部同意'))
  const invoke=async(name,args)=>JSON.parse(await executeTool(name,args,access,()=>{},new AbortController().signal))
  const info=await invoke('public_data',table)
  assert.equal(info.image,undefined)
  const copy=await invoke('save_dataset',{name:'人口原表'})
  assert.match(copy.target,/人口原表.jpg$/)
  assert.ok(saved.has(copy.target))
  const rows=await invoke('public_data',wb)
  assert.equal(rows.quality.count,2)
  await invoke('save_dataset',{name:'人口'})
  assert.equal(JSON.parse(saved.get('实验数据/原始数据/人口.json')).rows[0].value,1)
  await invoke('public_data',mock)
  await invoke('save_dataset',{name:'测试'})
  assert.match(saved.get('实验数据/模拟数据/测试.json'),/不是实测/)
  await invoke('public_data',{source:'yearbook',year:2024,query:'人口'})
  await assert.rejects(invoke('save_dataset',{name:'目录'}),/数据行/)
  console.log('PASS data-only tools, approvals and provenance-preserving copies')
  const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
  const {Flow}=await vite.ssrLoadModule('/src/flow.ts')
  const {revise}=await vite.ssrLoadModule('/src/researchGraph.ts')
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const rights={workspace:{desktopId:'test'},mode:'全部同意',allowed:['provider_search','write_file','clock']}
  const profile={id:'test',base:'https://mock.invalid',model:'test'}
  const execute=graph=>requestReply(profile,[],AbortSignal.timeout(4000),()=>{},()=>rights,async()=>true,()=>{},undefined,
    {flow:new Flow(),onUsage:()=>{},research:{mode:'ei',graph,execute:true,save:async()=>{}}})
  const fixture=()=>({...revise([{id:'data',kind:'研究方案',title:'公开数据',action:{type:'data',goal:'核验公开统计'}}]),status:'confirmed'})
  for(const args of [wb,mock]){
    const graph=fixture()
    const actions=[['public_data',args],['save_dataset',{name:'检验'}]]
    globalThis.fetch=async(_,init)=>{
      const body=JSON.parse(init.body)
      assert.ok(body.tools.some(t=>t.function.name==='public_data'))
      const action=actions.shift()
      const message=action?{tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name:action[0],arguments:JSON.stringify(action[1])}}]}:{content:'已获取并核验'}
      return Response.json({choices:[{message}]})
    }
    if(args===mock){
      await assert.rejects(execute(graph),/模拟或占位数据/)
      assert.equal(graph.status,'paused')
    }else{
      await execute(graph)
      assert.match(graph.nodes[0].output,/原始数据\/检验.json/)
    }
  }
  console.log('PASS graph integration: data tools run; simulated output cannot satisfy empirical gate')
  const probeGraph=revise([
    {id:'design',title:'设计',kind:'研究方案',action:{type:'experiment_design',goal:'检验收入分布'}},
    {id:'data',title:'数据',depends:['design'],kind:'实验与图表',action:{type:'data',goal:'公开收入分布样本'}}
  ])
  Object.assign(probeGraph,{status:'confirmed',group:'研究方案'})
  let probeSteps=0,checks=0
  globalThis.fetch=async(_,init)=>{
    const {tools,messages}=JSON.parse(init.body)
    const input=messages.at(-1).content
    let content='设计'
    if(tools?.some(t=>t.function.name==='public_data')){
      assert.deepEqual(tools.map(t=>t.function.name),['public_data'])
      if(!probeSteps++)return Response.json({choices:[{message:{tool_calls:[{id:'lookup',type:'function',function:{name:'public_data',arguments:JSON.stringify(hf)}}]}}]})
      assert.equal(JSON.parse(input).quality.count,2)
      content='已读取两个样本行，尚未验证完整性'
    }else if(input.includes('独立预审下列实验设计')){
      if(checks++)assert.match(input,/已读取两个样本行/)
      content=JSON.stringify({decision:checks===1?'BLOCKED':'PASS',reason:'核验样本来源'})
    }
    return Response.json({choices:[{message:{content}}]})
  }
  await execute(probeGraph)
  assert.equal(checks,2);assert.equal(probeSteps,2)
  assert.equal(probeGraph.nodes[1].output,undefined)
  console.log('PASS restricted data probe before second review')
}finally{await vite.close()}
const {yearbookScope}=await import('../src/experimentDesign.ts')
assert.deepEqual(yearbookScope('2011—2023年国家统计局、省级统计年鉴 GDP 人口 数字经济'),{source:'yearbook',year:2024,query:'地区生产总值 分地区年末人口数 互联网主要指标'})
assert.equal(yearbookScope('全球数据 2022'),undefined)
