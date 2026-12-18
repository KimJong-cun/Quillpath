import assert from 'node:assert/strict'
import {createServer} from 'vite'

const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}})
try{
  const {compactHistory}=await vite.ssrLoadModule('/src/contextManager.ts')
  const system={role:'system',content:'规则'}
  const recent={role:'user',content:'最新要求'}
  const call={role:'assistant',tool_calls:[{id:'a'},{id:'b'}]}
  const group=[call,...['a','b'].map(id=>({role:'tool',tool_call_id:id,content:'结果'}))]
  const old={role:'user',content:'旧'.repeat(8600)}
  const history=[system,old,...group,recent]
  let count=0
  const summarize=async messages=>{
    count++
    assert.equal(messages.length,1)
    return '历史摘要'
  }
  await compactHistory(history,[],12000,summarize)
  assert.equal(count,0)
  await compactHistory(history,[],10000,summarize)
  assert.equal(count,1)
  assert.deepEqual(history.slice(2),[...group,recent])
  assert.equal(history[0],system)
  const failed=[system,old,recent]
  await assert.rejects(compactHistory(failed,[],10000,async()=>{throw Error('offline')}))
  assert.deepEqual(failed,[system,old,recent])
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
  let requests=0
  globalThis.fetch=async(_,init)=>{
    const {messages}=JSON.parse(init.body)
    if(++requests===2){
      assert.ok(messages[0].content.includes('$$x_i$$'))
      assert.match(messages[1].content,/摘要/)
      assert.deepEqual(messages.at(-1),recent)
    }
    return Response.json({choices:[{message:{content:requests===1?'摘要':'完成'}}]})
  }
  const result=await requestReply({id:'test',model:'test',base:'https://mock.invalid',
    options:{test:{contextWindow:10000}}},[old,recent],AbortSignal.timeout(5000),
    ()=>{},()=>({allowed:[]}),async()=>false,()=>{})
  assert.equal(result,'完成')
  assert.equal(requests,2)
  const {Flow}=await vite.ssrLoadModule('/src/flow.ts')
  let childRounds=0
  let parentRounds=0
  let summaries=0
  const answer=message=>Response.json({choices:[{message:{role:'assistant',...message}}]})
  const tool=(name,args)=>answer({tool_calls:[{id:crypto.randomUUID(),type:'function',
    function:{name,arguments:JSON.stringify(args)}}]})
  globalThis.fetch=async(_,init)=>{
    const {tools,messages}=JSON.parse(init.body)
    if(!tools){
      assert.equal(JSON.parse(init.body).stream,true)
      summaries++
      return answer({content:'子任务摘要'})
    }
    if(!messages.some(m=>m.role==='system'&&m.content.includes('当前子任务层级'))){
      assert(!JSON.stringify(messages).includes('长'.repeat(100)))
      if(++parentRounds===1)return tool('spawn_agent',{task:'独立核对'})
      if(parentRounds===2)return tool('wait_agent',{target:JSON.parse(messages.at(-1).content).id})
      assert.equal(JSON.parse(messages.at(-1).content).result,'子任务完成')
      return answer({content:'汇总完成'})
    }
    if(++childRounds===1)return tool('clock',{ignored:'长'.repeat(6200)})
    if(childRounds===2)return tool('clock',{ignored:'长'.repeat(800)})
    assert(messages.some(m=>m.content==='先前会话摘要\n子任务摘要'))
    assert.equal(messages.at(-1).role,'tool')
    return answer({content:'子任务完成'})
  }
  const combined=await requestReply({id:'test',model:'test',base:'https://mock.invalid',
    options:{test:{contextWindow:10000}}},[recent],AbortSignal.timeout(5000),
    ()=>{},()=>({allowed:['clock']}),async()=>false,()=>{},undefined,{flow:new Flow(),onUsage:()=>{}})
  assert.equal(combined,'汇总完成')
  assert.equal(summaries,1)
  console.log('PASS threshold, recent tool group, failure preservation and provider integration')
}finally{await vite.close()}
