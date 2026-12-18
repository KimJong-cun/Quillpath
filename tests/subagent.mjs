import assert from 'node:assert/strict'
import {createServer} from 'vite'

const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}})
try{
  globalThis.sessionStorage={getItem:()=> 'mock'}
  const {requestReply}=await vite.ssrLoadModule('/src/Providers.tsx')
  const {Flow}=await vite.ssrLoadModule('/src/flow.ts')
  const call=(name,args)=>({id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}})
  const reply=message=>Response.json({choices:[{message}]})
  let step=0
  let release
  const gate=new Promise(resolve=>{release=resolve})
  globalThis.fetch=async(_,init)=>{
    const {tools,messages}=JSON.parse(init.body)
    const names=tools.map(t=>t.function.name)
    if(messages.some(m=>m.role==='system'&&m.content.includes('当前子任务层级'))){
      assert(names.includes('clock')&&names.includes('write_document'))
      assert(!JSON.stringify(messages).includes('parent-only'))
      if(messages.at(-1).content.includes('补充'))return reply({content:'修订完成'})
      await gate
      return reply({content:'初稿'})
    }
    const result=()=>JSON.parse(messages.at(-1).content)
    switch(step++){
      case 0:return reply({tool_calls:[call('spawn_agent',{task:'审稿'})]})
      case 1:return reply({tool_calls:[call('send_message',{target:result().id,message:'补充'}),call('list_agents',{})]})
      case 2:{
        const [agent]=result()
        assert.equal(agent.status,'running')
        release()
        return reply({tool_calls:[call('wait_agent',{target:agent.id})]})
      }
      default:
        assert.equal(result().result,'修订完成')
        return reply({content:'完成'})
    }
  }
  const result=await requestReply({id:'test',base:'https://mock.invalid',model:'test'},
    [{role:'user',content:'parent-only'}],AbortSignal.timeout(5000),()=>{},
    ()=>({allowed:['clock','write_document']}),async()=>false,()=>{},undefined,{flow:new Flow(),onUsage:()=>{}})
  assert.equal(result,'完成')
  console.log('PASS delegation, isolation, message delivery, status and wait')
  const {Subagents}=await vite.ssrLoadModule('/src/subagent.ts')
  const parent=new AbortController()
  const pool=new Subagents(parent.signal,(_,signal)=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
  }))
  for(let i=0;i<4;i++)await pool.invoke('spawn_agent',{task:String(i)})
  assert.deepEqual((await pool.invoke('list_agents',{})).map(job=>job.status),
    ['running','waiting','waiting','waiting'])
  parent.abort()
  assert.deepEqual((await pool.collect()).map(job=>job.status),Array(4).fill('cancelled'))
  assert.deepEqual(await pool.collect(),[])
  const failed=new Subagents(AbortSignal.timeout(1000),async()=>{throw Error('offline')})
  const {id}=await failed.invoke('spawn_agent',{task:'test'})
  const failure=await failed.invoke('wait_agent',{target:id})
  assert.equal(failure.status,'failed')
  assert.equal(failure.result,'offline')
  await assert.rejects(failed.invoke('send_message',{target:id,message:'late'}))
  console.log('PASS concurrency, cancellation, failure and late messages')

  let unblock
  const slow=new Promise(resolve=>{unblock=resolve})
  const started=[]
  const queue=new Subagents(AbortSignal.timeout(2000),async job=>{
    started.push(job.task)
    if(job.task==='A')await slow
    return job.task
  })
  for(const task of 'ABCD')await queue.invoke('spawn_agent',{task})
  await new Promise(resolve=>setImmediate(resolve))
  try{
    assert.deepEqual(started,['A'])
    const [,b]=await queue.invoke('list_agents',{})
    assert.equal((await queue.invoke('cancel_agent',{target:b.id})).status,'cancelled')
  }finally{unblock()}
  assert.deepEqual((await queue.collect()).map(j=>j.result),['A','C','D'])
  assert.deepEqual(started,['A','C','D'])
  queue.close()
  await assert.rejects(queue.invoke('spawn_agent',{task:'closed'}),{name:'AbortError'})
  console.log('PASS A03 single active child, FIFO, queued cancellation and close')

  const lifecycle=new Subagents(AbortSignal.timeout(2000),async(job,signal)=>{
    if(job.task==='active')await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
    return job.inbox.shift()??job.task
  })
  const old=await lifecycle.invoke('spawn_agent',{task:'old',execution:'sync'})
  const runningJob=await lifecycle.invoke('spawn_agent',{task:'active'})
  await assert.rejects(lifecycle.invoke('continue_agent',{target:old.id,message:'late'}),/待命/)
  assert.equal((await lifecycle.invoke('close_agent',{target:runningJob.id})).status,'cancelled')
  const next=await lifecycle.invoke('spawn_agent',{task:'next'})
  await assert.rejects(lifecycle.invoke('continue_agent',{target:next.id,message:'early'}),/领取/)
  assert.equal((await lifecycle.invoke('wait_agent',{target:next.id})).result,'next')
  assert.equal((await lifecycle.invoke('continue_agent',{target:next.id,message:'again'})).result,'again')
  assert.deepEqual(await lifecycle.collect(),[])
  lifecycle.close()
  console.log('PASS automatic retirement, running close and single receipt per turn')

  const profile={id:'test',base:'https://mock.invalid',model:'test',models:['other']}
  const run=(extra={})=>requestReply(profile,[{role:'user',content:'history-marker'}],
    AbortSignal.timeout(3000),()=>{},()=>({allowed:['clock','write_document']}),
    async()=>{throw Error('unexpected approval')},()=>{},undefined,
    {flow:new Flow(),summary:'summary-marker',onUsage:()=>{},...extra})
  let turn=0,workerId
  const toolReply=(name,args)=>reply({role:'assistant',tool_calls:[call(name,args)]})
  globalThis.fetch=async(_,init)=>{
    const {messages,tools}=JSON.parse(init.body)
    const last=messages.at(-1).content
    switch(turn++){
      case 0:return toolReply('spawn_agent',{task:'first',execution:'sync'})
      case 1:return toolReply('update_plan',{plan:[{step:'first',status:'completed'}]})
      case 2:return reply({role:'assistant',content:'private answer'})
      case 3:{
        const result=JSON.parse(last)
        workerId=result.id
        assert.equal(result.ready,true)
        assert(tools.some(t=>t.function.name==='continue_agent'))
        return toolReply('continue_agent',{target:workerId,message:'follow up'})
      }
      case 4:
        assert.equal(last,'follow up')
        assert.equal(messages.at(-2).content,'private answer')
        assert.equal(messages.filter(m=>m.role==='tool').length,1)
        assert.equal(messages.filter(m=>m.content==='first').length,1)
        return reply({role:'assistant',content:'revised'})
      case 5:
        assert.equal(JSON.parse(last).id,workerId)
        assert.equal(JSON.parse(last).result,'revised')
        return toolReply('close_agent',{target:workerId})
      case 6:
        assert.equal(JSON.parse(last).ready,false)
        return toolReply('continue_agent',{target:workerId,message:'late'})
      case 7:
        assert.match(last,/待命/)
        return toolReply('spawn_agent',{role:'reviewer',task:'fresh',execution:'sync'})
      case 8:
        assert.doesNotMatch(JSON.stringify(messages),/private answer|follow up/)
        return reply({role:'assistant',content:'review'})
      default:return reply({role:'assistant',content:'done'})
    }
  }
  assert.equal(await run(),'done')
  assert.equal(turn,10)
  console.log('PASS continue with paired history, close and fresh reviewer')
  const reviews=[]
  const contexts=['full','summary','summary']
  profile.prompt='provider-marker'
  profile.skills=[{name:'skill-marker',text:'private skill'}]
  let reviewStep=0
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    if(body.messages.some(m=>m.content?.includes('当前子任务层级'))){
      reviews.push(body)
      return reply({role:'assistant',content:'review result'})
    }
    if(reviewStep){
      const result=JSON.parse(body.messages.at(-1).content)
      assert.equal(result.result,'review result')
      assert.equal(result.ready,false)
    }
    if(reviewStep===contexts.length)return reply({content:'done'})
    const context=contexts[reviewStep++]
    return toolReply('spawn_agent',{task:'evidence-marker',role:'reviewer',execution:'sync',context,
      ...(reviewStep===2?{summary:'author-marker'}:{})})
  }
  try{
    assert.equal(await run({memory:{session:['session-marker'],verified:['verified-marker']}}),'done')
    assert.equal(reviews.length,3)
    for(const body of reviews){
      assert.match(JSON.stringify(body.messages),/evidence-marker/)
      assert.doesNotMatch(JSON.stringify(body.messages),/history-marker|summary-marker|author-marker|provider-marker|skill-marker|session-marker|verified-marker|review result/)
      assert(!body.tools.some(t=>['load_skill','recall_history'].includes(t.function.name)))
    }
  }finally{delete profile.prompt;delete profile.skills}
  console.log('PASS one-shot reviewers ignore full history, explicit and fallback summaries, inherited skills and memory')
  const imagePath='交付文档/图片/流程图.png'
  const drawings=[]
  const imageAccess={mode:'询问我',allowed:['generate_image'],image:{
    skill:'白底蓝线，中文标签',service:'mock',
    generate:async args=>{drawings.push(args);return [imagePath]}
  }}
  let approvals=0
  const drawingRequests=[]
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    const child=body.messages.some(m=>m.content?.includes('当前子任务层级'))
    if(child)drawingRequests.push(body)
    if(body.messages.at(-1).role==='tool')return reply({content:body.messages.at(-1).content})
    return reply({role:'assistant',tool_calls:[child?
      call('generate_image',{name:'流程图',prompt:'白底蓝线，中文标签的研究流程图'}):
      call('spawn_agent',{role:'default',task:'绘制研究流程图',execution:'sync'})]})
  }
  const imageResult=await requestReply(profile,[{role:'user',content:'绘制研究流程图'}],
    AbortSignal.timeout(3000),()=>{},()=>imageAccess,async name=>{
      assert.equal(name,'generate_image');approvals++;return true
    },()=>{},undefined,{flow:new Flow(),onUsage:()=>{}})
  assert.equal(approvals,1)
  assert.equal(drawings.length,1)
  assert.match(imageResult,/流程图.png/)
  assert.match(drawingRequests[0].tools.find(t=>t.function.name==='generate_image').function.description,/白底蓝线/)
  assert.match(JSON.stringify(drawingRequests[0].messages),/图片 Skill/)
  assert.match(JSON.stringify(drawingRequests[0].messages),/数值图/)
  const dataRequests=[]
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    if(body.messages.some(m=>m.content?.includes('当前子任务层级'))){
      dataRequests.push(body)
      return reply({content:'缺少可核验来源，未生成数值'})
    }
    return body.messages.at(-1).role==='tool'?reply({content:'done'}):
      reply({role:'assistant',tool_calls:[call('spawn_agent',{role:'data',task:'核验地区指标',execution:'sync'})]})
  }
  assert.equal(await run(),'done')
  const {revise}=await vite.ssrLoadModule('/src/researchGraph.ts')
  const graph=revise([{id:'D',title:'数据准备',kind:'研究方案',action:{type:'data',goal:'核验省级面板'}}])
  graph.status='confirmed'
  await assert.rejects(run({research:{mode:'ei',graph,execute:true,save:async()=>{}}}),/缺少可核验来源/)
  assert.equal(graph.status,'paused')
  assert.equal(dataRequests.length,2)
  for(const body of dataRequests){
    assert(body.tools.some(t=>t.function.name==='clock'))
    assert.match(JSON.stringify(body.messages),/真实地点/)
    assert.match(JSON.stringify(body.messages),/README.md/)
  }
  const {agentWorkspace}=await vite.ssrLoadModule('/src/agentWorkspace.ts')
  let directDesign=false
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    if(body.messages.some(m=>m.content?.includes('当前子任务层级'))){
      assert.match(JSON.stringify(body.messages),/替换式消融/)
      directDesign=true
      return reply({content:'设计方案'})
    }
    if(body.messages.at(-1).role==='tool'){
      assert.equal(JSON.parse(body.messages.at(-1).content).result,'设计方案')
      return reply({content:'done'})
    }
    return reply({role:'assistant',tool_calls:[call('spawn_agent',{role:'experiment_designer',task:'为算法设计公平对照'})]})
  }
  assert.equal(await run(),'done')
  assert(directDesign)
  const designRequests=[]
  const plan='P0 以固定训练预算比较基线，移除模块 A 后重复评估，报告配对差异与区间。'
  let responses=[]
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    assert.equal(body.stream,true)
    designRequests.push(body)
    return reply({content:responses.shift()})
  }
  const designGraph=()=>({...revise([{id:'design',kind:'实验与图表',title:'实验设计',action:{type:'experiment_design',goal:'检验模块 A 的贡献'}}]),status:'confirmed'})
  const designRun=graph=>run({research:{mode:'ei',graph,execute:true,save:async()=>{}}})
  const pass=JSON.stringify({decision:'PASS',reason:'控制条件明确'})
  const revisePlan=JSON.stringify({decision:'REVISE',reason:'补充置信区间'})
  responses=[plan,revisePlan,plan+' 加入置信区间',pass]
  const designed=designGraph()
  await designRun(designed)
  assert.equal(designed.status,'done')
  assert.match(designed.nodes[0].output,/加入置信区间/)
  assert.equal(designRequests.length,4)
  assert.match(JSON.stringify(designRequests[0].messages),/替换式消融/)
  assert.match(JSON.stringify(designRequests[1].messages),/独立预审/)
  assert.match(JSON.stringify(designRequests[2].messages),/补充置信区间/)
  assert.doesNotMatch(JSON.stringify(designRequests[1].messages),/history-marker/)
  for(const [reviews,reason] of [[[plan,revisePlan,plan,revisePlan],/补充置信区间/],[[plan,'随便通过'],/预审/],[[plan,JSON.stringify({decision:'BLOCKED',reason:'缺样本定义'})],/缺样本定义/]]){
    responses=reviews
    const blocked=designGraph()
    await assert.rejects(designRun(blocked),reason)
    assert.equal(blocked.status,'paused')
    assert.equal(blocked.nodes[0].output,undefined)
    assert.equal(responses.length,0)
  }
  const oldWindow=globalThis.window
  const state={role:'data',outputs:[]}
  globalThis.window={eiagentDesktop:{workspace:{agent:async(_,op,args)=>({...args,copy:'copy/'+args.path})}}}
  try{
    const workspace={desktopId:'sample'}
    const scoped=agentWorkspace({state,signal:new AbortController().signal,notify:()=>{}},()=>({workspace}))
    for(const path of ['实验数据/占位数据-地区/README.md','实验数据/占位数据-地区/panel.csv','研究记录/稿件.md']){
      await scoped.access().runCode('write_file',{path,text:'test'},new AbortController().signal,()=>{})
    }
    assert.deepEqual(state.outputs.map(item=>item.reviewOnly),[false,false,true])
  }finally{globalThis.window=oldWindow}
  const children=[]
  let round=0
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(init.body)
    if(body.messages.some(m=>m.role==='system'&&m.content.includes('当前子任务层级'))){
      children.push(body)
      await new Promise(resolve=>setTimeout(resolve,5))
      return reply({content:'child-done'})
    }
    const last=body.messages.at(-1).content
    const spawn=args=>reply({role:'assistant',tool_calls:[call('spawn_agent',{task:'check',execution:'sync',...args})]})
    switch(round++){
      case 0:return reply({role:'assistant',tool_calls:[call('clock',{})]})
      case 1:return spawn({role:'reviewer',prompt:'role-marker',model:'other',context:'none'})
      case 2:assert.equal(JSON.parse(last).result,'child-done');return spawn({context:'summary'})
      case 3:return spawn({context:'full'})
      case 4:return spawn({model:'unknown'})
      default:assert.match(last,/模型/);return reply({content:'done'})
    }
  }
  assert.equal(await run(),'done')
  assert.equal(children.length,3)
  const [isolated,summary,full]=children
  assert.equal(isolated.model,'other')
  assert.equal(summary.model,'test')
  assert(isolated.tools.some(t=>t.function.name==='write_document'))
  assert.match(JSON.stringify(isolated.messages),/role-marker/)
  assert.match(JSON.stringify(isolated.messages),/评审/)
  assert.doesNotMatch(JSON.stringify(isolated.messages),/history-marker|summary-marker/)
  assert.match(JSON.stringify(summary.messages),/summary-marker/)
  assert.doesNotMatch(JSON.stringify(summary.messages),/history-marker|role-marker/)
  assert.match(JSON.stringify(full.messages),/history-marker/)
  const ids=full.messages.flatMap(m=>m.tool_calls?.map(c=>c.id)??[])
  assert.equal(ids.length,3)
  assert.deepEqual(ids,full.messages.filter(m=>m.role==='tool').map(m=>m.tool_call_id))
  console.log('PASS A01 A02 A04 A05 role, model, sync and snapshots')

  profile.subagentModel='dedicated'
  round=0
  children.length=0
  assert.equal(await run(),'done')
  assert.deepEqual(children.map(child=>child.model),['other','dedicated','dedicated'])
  delete profile.subagentModel
  let delivered=0
  const steering={queue:[],sent:count=>{delivered+=count}}
  globalThis.fetch=async(_,init)=>{
    const {messages}=JSON.parse(init.body)
    if(!delivered){
      steering.queue.push({role:'user',content:'暂停委派，先给方案'})
      return reply({role:'assistant',tool_calls:[call('spawn_agent',{task:'obsolete'}),call('clock',{})]})
    }
    assert.equal(messages.at(-1).content,'暂停委派，先给方案')
    assert.deepEqual(messages.slice(-3,-1).map(m=>m.tool_call_id),messages.at(-4).tool_calls.map(c=>c.id))
    assert.ok(messages.slice(-3,-1).every(m=>m.content.includes('未执行')))
    return reply({content:'方案'})
  }
  assert.equal(await run({steering}),'方案')
  assert.equal(delivered,1)
  let maxActive=0,active=0,parents=0
  const snapshots=[]
  globalThis.fetch=async(_,init)=>{
    active++
    maxActive=Math.max(active,maxActive)
    const {tools,messages}=JSON.parse(init.body)
    try{
      if(messages.some(m=>m.role==='system'&&m.content.includes('当前子任务层级'))){
        snapshots.push(messages)
        await new Promise(resolve=>setTimeout(resolve,8))
        return reply({content:'reviewed'})
      }
      if(++parents===1)return reply({role:'assistant',tool_calls:[
        ...Array.from({length:4},(_,i)=>call('spawn_agent',{task:'item'+i,context:'full',execution:'async'})),
        call('spawn_agent',{task:'final',role:'research',context:'summary',summary:'selected-only'}),
      ]})
      if(parents===2){
        assert.equal(JSON.parse(messages.at(-1).content).result,'reviewed')
        return reply({content:'collect pending'})
      }
      const results=JSON.parse(messages.at(-1).content.slice(messages.at(-1).content.indexOf('[')))
      assert.equal(results.length,4)
      return reply({content:'end'})
    }finally{active--}
  }
  assert.equal(await run({limits:{concurrency:2}}),'end')
  assert.equal(maxActive,1)
  assert.equal(snapshots.length,5)
  for(const messages of snapshots){
    const body=JSON.stringify(messages)
    if(body.includes('selected-only'))assert.doesNotMatch(body,/history-marker|summary-marker/)
    else{
      assert.match(body,/history-marker/)
      assert.doesNotMatch(body,/tool_call_id|tool_calls/)
    }
  }
  assert.equal(snapshots.filter(m=>JSON.stringify(m).includes('selected-only')).length,1)
  console.log('PASS queued snapshots, research sync default, shared concurrency, single collection')

  let count=0
  globalThis.fetch=async()=>{
    count++
    return Response.json({usage:{total_tokens:6},choices:[{message:count===1
      ?{tool_calls:[call('spawn_agent',{task:'check',execution:'sync'})]}:{content:'child'}}]})
  }
  await assert.rejects(run({limits:{tokens:10,concurrency:1}}),/Token/)
  assert.equal(count,2)
  count=0
  globalThis.fetch=async()=>{
    count++
    return reply({tool_calls:[call('clock',{})]})
  }
  await assert.rejects(run({limits:{tokens:1}}),/Token/)
  assert.equal(count,1)
  globalThis.fetch=async(_,init)=>new Promise((_,reject)=>{
    init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true})
  })
  await assert.rejects(run({limits:{timeMs:40}}),/时间预算/)
  console.log('PASS A14 shared token limit and deadline')
}finally{await vite.close()}
